"use client";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { readCache, writeCache } from "@/lib/cache";
import { useMe } from "@/lib/me";
import HouseMark from "@/components/nav/HouseMark";
import Avatar from "@/components/Avatar";
import { enablePush, pushState, type PushState } from "@/lib/push";
import { fetchUnread, markChatRead, matchPeople, mentionQuery, splitMentions, usePeople, type Person } from "@/lib/chat";

// The one group chat, "MS School Leading". Every approved leader sees it;
// the database (v22) refuses anyone else. New messages arrive live through
// Supabase Realtime. Messages with is_bot come from the CHC Lead bot (event
// reminders, v24; flagged by v26); phones with notifications on get a push
// for every new message (app/api/push/chat).
//
// @mentions (v27): type "@" to pick a leader; the database works out who a
// message mentions from the "@Name" text. Unread counts are per account
// (v27): opening the chat marks it read for you only, on every device.
//
// Phone-first: the chat fills exactly the part of the screen you can see
// (it shrinks when the keyboard opens), the newest message sits at the
// bottom, and the typing box stays pinned just above the keyboard.

type Msg = { id: string; user_id: string | null; sender_name: string; body: string; created_at: string; is_bot?: boolean; mentions?: string[] };

const PAGE = 60;
const LATEST_KEY = "chat:latest"; // lib/cache
const GROUP_MS = 5 * 60 * 1000; // messages within 5 minutes from one person share a name/time line

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric",
    ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
}

export default function ChatPage() {
  const { session } = useMe();
  // Local preview (not signed in): the database won't show chat to a visitor.
  if (!session) return (
    <div className="card p-4 text-sm text-muted">
      Local preview: chat needs a real sign-in. Tap "Sign in" in the yellow bar.
    </div>
  );
  return <Chat />;
}

function Chat() {
  const { profile } = useMe();
  // Oldest → newest. Starts with the messages from last time, so the chat
  // opens at once; `loading` is true until the newest ones have been read.
  const [msgs, setMsgs] = useState<Msg[]>(() => readCache<Msg[]>(LATEST_KEY) ?? []);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [live, setLive] = useState(false);
  const people = usePeople();
  const photos = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p.avatar_path])), [people]);
  // Show each sender's name as it is now, not as it was when they posted.
  const names = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p.name])), [people]);
  const senderName = (m: Msg) => (!m.is_bot && m.user_id && names[m.user_id]) || m.sender_name;
  const others = useMemo(() => people.filter((p) => p.id !== profile.id), [people, profile.id]);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  // Where "New messages" starts: when I last read, taken once as the chat opens.
  const [readFrom, setReadFrom] = useState<string | null | undefined>(undefined);
  useEffect(() => { fetchUnread().then((u) => setReadFrom(u.lastReadAt)); }, []);
  // Mark the chat read for my account while I'm looking at it: as it opens,
  // when new messages arrive, and when I come back to the app.
  useEffect(() => {
    if (readFrom === undefined || loading) return;
    const t = setTimeout(() => { if (document.visibilityState === "visible") markChatRead(); }, 600);
    return () => clearTimeout(t);
  }, [msgs.length, readFrom, loading]);
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") markChatRead(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // The @ picker: who matches the "@partial name" right before the cursor.
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const mq = mentionQuery(text, caret);
  const choices = mq && closedAt !== mq.start ? matchPeople(others, mq.query) : [];
  useEffect(() => { setPick(0); }, [mq?.query]);
  const trackCaret = () => setCaret(input.current?.selectionStart ?? text.length);

  function choose(p: Person) {
    if (!mq) return;
    const insert = `@${p.name} `;
    const next = text.slice(0, mq.start) + insert + text.slice(caret);
    const at = mq.start + insert.length;
    setText(next);
    setCaret(at);
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(at, at); });
  }

  const add = useCallback((incoming: Msg[]) => {
    setMsgs((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      const next = [...prev, ...incoming.filter((m) => !seen.has(m.id))];
      return next.sort((a, b) => a.created_at.localeCompare(b.created_at));
    });
  }, []);

  // Fit the chat to the visible part of the screen (the "visual viewport"),
  // which shrinks when the phone's keyboard opens. Also stop the page behind
  // it from scrolling.
  useLayoutEffect(() => {
    const el = box.current;
    const vv = window.visualViewport;
    const fit = () => {
      if (!el) return;
      el.style.top = `${vv?.offsetTop ?? 0}px`;
      // Leave room for the bottom tabs (TabBar sets --tabbar-h; 0 while typing).
      el.style.height = `calc(${vv?.height ?? window.innerHeight}px - var(--tabbar-h, 0px))`;
    };
    fit();
    vv?.addEventListener("resize", fit);
    vv?.addEventListener("scroll", fit);
    window.addEventListener("resize", fit);
    const html = document.documentElement;
    const prev = html.style.overflow;
    // Not in the Home Screen app: locking the page there can stop iOS from
    // growing it to the full screen (see "Home Screen app" in globals.css),
    // and there is no page behind Chat to scroll.
    if (!window.matchMedia("(display-mode: standalone)").matches) {
      html.style.overflow = "hidden";
      document.body.style.overflow = "hidden";
    }
    return () => {
      vv?.removeEventListener("resize", fit);
      vv?.removeEventListener("scroll", fit);
      window.removeEventListener("resize", fit);
      html.style.overflow = prev;
      document.body.style.overflow = "";
    };
  }, []);

  const loadLatest = useCallback(async () => {
    const { data, error } = await supabase
      .from("chat_messages").select("*").order("created_at", { ascending: false }).limit(PAGE);
    if (error) { setError("Couldn't load the chat. Check your connection."); return; }
    setLoading(false);
    setError("");
    setMore((data ?? []).length === PAGE);
    const latest = ((data ?? []) as Msg[]).reverse();
    writeCache(LATEST_KEY, latest);
    setMsgs((prev) => {
      if (!latest.length) return [];
      const from = latest[0].created_at, to = latest[latest.length - 1].created_at;
      // Keep what's older only if it joins up. After a long gap it doesn't,
      // and the messages in between could never be loaded.
      const joins = prev.some((m) => m.created_at === from);
      return [...(joins ? prev.filter((m) => m.created_at < from) : []), ...latest, ...prev.filter((m) => m.created_at > to)];
    });
  }, []);

  useEffect(() => {
    loadLatest();
    const channel = supabase
      .channel("chat:ms-school-leading")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" },
        (payload) => add([payload.new as Msg]))
      .subscribe((status) => {
        setLive(status === "SUBSCRIBED");
        // After a dropped connection, catch up on anything missed.
        if (status === "SUBSCRIBED") loadLatest();
      });
    const onVisible = () => { if (document.visibilityState === "visible") loadLatest(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [add, loadLatest]);

  async function loadEarlier() {
    const oldest = msgs[0]?.created_at;
    if (!oldest) return;
    const { data, error } = await supabase
      .from("chat_messages").select("*").lt("created_at", oldest)
      .order("created_at", { ascending: false }).limit(PAGE);
    // A failed read used to hide "Load earlier messages" for good.
    if (error) { setError("Couldn't load earlier messages. Check your connection."); return; }
    setMore((data ?? []).length === PAGE);
    add((data ?? []) as Msg[]);
  }

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError("");
    // The database fills in who sent it, their name and the time.
    const { data, error } = await supabase.from("chat_messages").insert({ body }).select().single();
    setSending(false);
    if (error) { setError("Didn't send. Check your connection and try again."); return; }
    setText("");
    setCaret(0);
    add([data as Msg]);
    input.current?.focus();
  }

  // Grow the typing box with its text, up to about five lines.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 132)}px`;
  }, [text]);

  // Build the rows oldest → newest, then show them in a bottom-up column.
  const rows: React.ReactNode[] = [];
  const firstNew = readFrom
    ? msgs.find((m) => m.created_at > readFrom && (m.is_bot || m.user_id !== profile.id))?.id
    : undefined;
  msgs.forEach((m, i) => {
    const prev = msgs[i - 1];
    const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
    if (newDay)
      rows.push(
        <div key={"d" + m.id} className="text-center text-xs text-muted py-2">{dayLabel(m.created_at)}</div>
      );
    if (m.id === firstNew)
      rows.push(
        <div key={"n" + m.id} className="flex items-center gap-2 pt-3 text-xs font-semibold text-red-400" role="separator">
          <span className="h-px flex-1 bg-red-400/40" />New messages<span className="h-px flex-1 bg-red-400/40" />
        </div>
      );
    const mine = !m.is_bot && m.user_id === profile.id;
    const mentionsMe = !mine && (m.mentions ?? []).includes(profile.id);
    const startsGroup = newDay || !prev || prev.user_id !== m.user_id || !!prev.is_bot !== !!m.is_bot ||
      Date.parse(m.created_at) - Date.parse(prev.created_at) > GROUP_MS;
    rows.push(
      <div key={m.id} className={`flex gap-2 ${mine ? "justify-end" : "justify-start"} ${startsGroup ? "mt-3" : "mt-0.5"}`}>
        {/* Their photo beside the first message of each run (none beside your own) */}
        {!mine && (
          <div className="w-8 shrink-0 pt-5">
            {startsGroup && (m.is_bot
              ? <span aria-hidden className="flex items-center justify-center w-8 h-8 rounded-full bg-raised2 border border-dashed border-line3 text-base">🤖</span>
              : <Avatar name={senderName(m) || "?"} path={m.user_id ? photos[m.user_id] : null} size={32} />)}
          </div>
        )}
        <div className={`flex flex-col min-w-0 max-w-[80%] ${mine ? "items-end" : "items-start"}`}>
        {startsGroup && (
          <div className="text-xs text-muted mb-1 px-1">
            {!mine && (
              <span className="font-semibold text-soft">
                {m.is_bot && "🤖 "}{senderName(m) || "Someone"}
              </span>
            )}
            {!mine && " · "}
            {time(m.created_at)}
          </div>
        )}
        <div
          className={`max-w-full whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[15px] leading-snug ${
            mine ? "bg-cream text-ink rounded-br-md"
              : m.is_bot ? "bg-raised2 border border-dashed border-line3 text-cream rounded-bl-md"
              : "bg-line2 text-cream rounded-bl-md"
          } ${mentionsMe ? "ring-2 ring-cream/70" : ""}`}
        >
          {splitMentions(m.body, people).map((part, k) =>
            !part.person ? part.text
              : part.person.id === profile.id
                ? <span key={k} className="rounded px-0.5 font-semibold bg-cream text-ink">{part.text}</span>
                : <span key={k} className={`font-semibold ${mine ? "underline decoration-1 underline-offset-2" : "text-white"}`}>{part.text}</span>
          )}
        </div>
        </div>
      </div>
    );
  });

  return (
    <div ref={box} className="fixed inset-x-0 top-0 z-50 flex flex-col bg-ink pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]" style={{ height: "calc(100dvh - var(--tabbar-h, 0px))" }}>
      <header className="shrink-0 border-b border-line2 bg-ink/95 backdrop-blur">
        <div className="max-w-3xl mx-auto flex items-center gap-3 px-3 py-2" style={{ paddingTop: "calc(0.5rem + env(safe-area-inset-top))" }}>
          <Link href="/" aria-label="CHC Lead home" className="inline-flex items-center justify-center w-11 h-11 -ml-1 text-cream">
            <HouseMark size={30} />
          </Link>
          <div className="min-w-0 flex-1">
            <div className="font-semibold truncate">MS School Leading</div>
            <div className="text-xs text-muted flex items-center gap-1.5">
              <span className={`inline-block w-2 h-2 rounded-full ${live ? "bg-green-400" : "bg-tab-off"}`} aria-hidden />
              {live ? "Live" : "Connecting…"}
            </div>
          </div>
          <NotifyButton />
        </div>
      </header>

      {/* flex-col-reverse keeps the view pinned to the newest message */}
      <div className="flex-1 overflow-y-auto overscroll-contain flex flex-col-reverse">
        <div className="max-w-3xl w-full mx-auto px-3 pb-3">
          {more && (
            <div className="text-center pt-3">
              <button type="button" className="text-sm text-muted underline" onClick={loadEarlier}>Load earlier messages</button>
            </div>
          )}
          {msgs.length > 0 || error ? null : loading ? (
            <p role="status" className="text-center text-sm text-muted py-8">Loading…</p>
          ) : (
            <p className="text-center text-sm text-muted py-8">No messages yet. Say hi 👋</p>
          )}
          {rows}
        </div>
      </div>

      <form onSubmit={send} className="shrink-0 border-t border-line2 bg-ink"
        // The tab bar below already clears the iPhone home bar; only pad for
        // it here when the tabs are hidden (while typing).
        style={{ paddingBottom: "max(0.5rem, calc(env(safe-area-inset-bottom, 0px) - var(--tabbar-h, 0px)))" }}>
        {error && <p role="alert" className="max-w-3xl mx-auto text-xs text-red-400 px-3 pt-2">{error}</p>}
        <div className="relative max-w-3xl mx-auto flex items-end gap-2 px-3 pt-2">
          {choices.length > 0 && (
            <ul id="mention-list" role="listbox" aria-label="Mention someone"
              className="absolute left-3 right-3 bottom-full mb-2 max-h-64 overflow-y-auto rounded-xl border border-line3 bg-raised2 py-1 shadow-xl">
              {choices.map((p, i) => (
                <li key={p.id} id={`mention-${p.id}`} role="option" aria-selected={i === pick}>
                  {/* onMouseDown keeps the keyboard open on phones */}
                  <button type="button" tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()} onClick={() => choose(p)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-[15px] ${i === pick ? "bg-hover" : ""}`}>
                    <Avatar name={p.name} path={p.avatar_path} size={28} />
                    <span className="truncate">{p.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label htmlFor="chat-input" className="sr-only">Message</label>
          <textarea
            id="chat-input" ref={input} rows={1} value={text} maxLength={2000}
            enterKeyHint="send" placeholder="Message  ·  @ to mention"
            role="combobox" aria-expanded={choices.length > 0} aria-controls="mention-list" aria-autocomplete="list"
            aria-activedescendant={choices[pick] ? `mention-${choices[pick].id}` : undefined}
            onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); setClosedAt(null); }}
            onSelect={trackCaret} onClick={trackCaret}
            onKeyDown={(e) => {
              if (choices.length > 0) {
                if (e.key === "ArrowDown") { e.preventDefault(); setPick((pick + 1) % choices.length); return; }
                if (e.key === "ArrowUp") { e.preventDefault(); setPick((pick - 1 + choices.length) % choices.length); return; }
                if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); choose(choices[pick]); return; }
                if (e.key === "Escape") { e.preventDefault(); setClosedAt(mq!.start); return; }
              }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
            }}
            className="resize-none rounded-2xl !min-h-[44px] text-base leading-snug py-2.5"
          />
          <button className="btn btn-primary !rounded-full !px-4 shrink-0" disabled={!text.trim() || sending} aria-label="Send">
            {sending ? "…" : "Send"}
          </button>
        </div>
      </form>
    </div>
  );
}

// Bell in the chat header: offers to turn on phone notifications until
// they're on. Settings has the full on/off switch.
function NotifyButton() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [tip, setTip] = useState("");
  useEffect(() => { pushState().then(setState); }, []);
  if (!state || state === "on" || state === "unsupported" || state === "not-set-up") return null;

  async function tap() {
    if (state === "needs-install") { setTip("On iPhone: tap Share, then Add to Home Screen, and open the app from there."); return; }
    if (state === "denied") { setTip("Notifications are blocked. Allow them for this site in your phone's settings."); return; }
    setBusy(true);
    const out = await enablePush();
    setBusy(false);
    if (typeof out === "string") setState(out);
    else setTip(out.error);
  }

  return (
    <div className="relative shrink-0">
      <button type="button" onClick={tap} disabled={busy}
        className="inline-flex items-center gap-1.5 h-10 px-3 rounded-full bg-raised2 border border-line3 text-sm active:scale-95">
        🔔 <span>{busy ? "…" : "Notify me"}</span>
      </button>
      {tip && (
        <button type="button" onClick={() => setTip("")}
          className="absolute right-0 top-12 w-64 text-left text-xs rounded-lg bg-raised2 border border-line3 p-3 shadow-lg z-10">
          {tip}
        </button>
      )}
    </div>
  );
}
