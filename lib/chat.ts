"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { PROFILE_CHANGED } from "@/lib/avatar";

// Shared chat helpers: who can be @mentioned, and how many messages each
// account hasn't read yet (v27). Read state lives in the database per
// account, so reading on one device clears the badge on the others.

export type Person = { id: string; name: string; avatar_path: string | null };

// Same rule the database uses for sender_name and for matching mentions.
export const personName = (p: { full_name: string | null; email: string | null }) =>
  (p.full_name ?? "").trim() || (p.email ?? "").split("@")[0];

// Every approved leader, for faces beside messages and the @ picker.
// Before v25 there's no avatar_path column: retry without it.
export function usePeople(): Person[] {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    const load = async () => {
      let res = await supabase.from("profiles").select("id, full_name, email, avatar_path").eq("status", "approved");
      if (res.error) res = await supabase.from("profiles").select("id, full_name, email").eq("status", "approved") as typeof res;
      if (!res.data) return;
      setPeople((res.data as { id: string; full_name: string | null; email: string | null; avatar_path?: string | null }[])
        .map((p) => ({ id: p.id, name: personName(p), avatar_path: p.avatar_path ?? null }))
        .filter((p) => p.name)
        .sort((a, b) => a.name.localeCompare(b.name)));
    };
    load();
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    // My own new name or photo shows straight away (see lib/avatar).
    window.addEventListener(PROFILE_CHANGED, load);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(PROFILE_CHANGED, load);
    };
  }, []);
  return people;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

// Splits a message into plain text and "@Name" pieces. Longest names first,
// so "@Ann Lee" wins over "@Ann". A name must end at a non-letter, like the
// database's rule.
export function splitMentions(body: string, people: Person[]): { text: string; person?: Person }[] {
  if (!people.length || !body.includes("@")) return [{ text: body }];
  const byName = new Map(people.map((p) => [p.name.toLowerCase(), p]));
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(escapeRe);
  const re = new RegExp(`(^|[^\\p{L}\\p{N}_])@(${names.join("|")})(?![\\p{L}\\p{N}_])`, "giu");
  const out: { text: string; person?: Person }[] = [];
  let last = 0;
  for (const m of body.matchAll(re)) {
    const at = m.index! + m[1].length;
    if (at > last) out.push({ text: body.slice(last, at) });
    out.push({ text: body.slice(at, at + 1 + m[2].length), person: byName.get(m[2].toLowerCase()) });
    last = at + 1 + m[2].length;
  }
  if (last < body.length) out.push({ text: body.slice(last) });
  return out;
}

// The "@partial name" being typed right before the cursor, if any.
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)@([^@\n]{0,40})$/.exec(text.slice(0, caret));
  if (!m) return null;
  return { start: m.index + m[1].length, query: m[2] };
}

// People whose name (or any word of it) starts with what was typed.
export function matchPeople(people: Person[], query: string, limit = 6): Person[] {
  const q = query.toLowerCase().replace(/\s+/g, " ").trimStart();
  return people.filter((p) => {
    const n = p.name.toLowerCase();
    return !q || n.startsWith(q) || n.split(/\s+/).some((w) => w.startsWith(q));
  }).slice(0, limit);
}

// ----------------------------------------------------------------- unread

export type Unread = { unread: number; mentions: number; lastReadAt: string | null };
const NONE: Unread = { unread: 0, mentions: 0, lastReadAt: null };

// Asks the database how many messages arrived since I last read. Before
// v27 runs, the function doesn't exist: no badge, nothing breaks.
export async function fetchUnread(): Promise<Unread> {
  const { data, error } = await supabase.rpc("chat_unread");
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) return NONE;
  return { unread: row.unread ?? 0, mentions: row.mentions ?? 0, lastReadAt: row.last_read_at ?? null };
}

export const CHAT_READ_EVENT = "chat-read";

// The number on the Home Screen app icon (Badging API: installed app,
// iPhone iOS 16.4+ with notifications allowed, Chrome/Edge installed apps).
// The service worker sets it too when a notification arrives (public/sw.js).
type BadgeNav = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
export function setIconBadge(n: number) {
  const nav = navigator as BadgeNav;
  if (n > 0) nav.setAppBadge?.(n).catch(() => {});
  else nav.clearAppBadge?.().catch(() => {});
}

// Chat notifications still on the lock screen are old news once it's read.
async function clearChatNotifications() {
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  const shown = await reg?.getNotifications({ tag: "chat" }).catch(() => []);
  shown?.forEach((n) => n.close());
}

// "I've read the chat up to now." Clears this device's icon badge and chat
// notifications right away and tells the tab bar to refresh its badge. My
// other devices hear about it through Realtime (v29).
export async function markChatRead() {
  setIconBadge(0);
  clearChatNotifications();
  await supabase.rpc("mark_chat_read");
  window.dispatchEvent(new Event(CHAT_READ_EVENT));
}

// Unread count for the tab bar, for the signed-in account (null = nobody,
// or not approved). Refreshed live on new messages and whenever this
// account reads the chat on ANY device (Realtime on chat_reads, v29), when
// the app comes back to the front, and when a notification arrives. Also
// puts the number on the Home Screen app icon where the phone supports it.
export function useUnread(userId: string | null): Unread {
  const [u, setU] = useState<Unread>(NONE);
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    const { data, error } = await supabase.rpc("chat_unread");
    if (mine !== seq.current || error) return; // a newer answer is coming, or offline: keep what we have
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return;
    const next = { unread: row.unread ?? 0, mentions: row.mentions ?? 0, lastReadAt: row.last_read_at ?? null };
    setU(next);
    setIconBadge(next.unread);
  }, []);
  const had = useRef(false);
  useEffect(() => {
    if (!userId) {
      seq.current++;
      setU(NONE);
      if (had.current) setIconBadge(0); // signed out: not while the app is still starting up
      return;
    }
    had.current = true;
    refresh();
    const channel = supabase
      .channel(`chat:unread-badge:${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, refresh)
      // Before v29 nobody may see chat_reads, so this just stays quiet.
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_reads", filter: `user_id=eq.${userId}` }, refresh)
      .subscribe();
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    const onWorker = (e: MessageEvent) => { if (e.data?.type === "chat-push") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    window.addEventListener(CHAT_READ_EVENT, refresh);
    navigator.serviceWorker?.addEventListener("message", onWorker);
    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
      window.removeEventListener(CHAT_READ_EVENT, refresh);
      navigator.serviceWorker?.removeEventListener("message", onWorker);
    };
  }, [userId, refresh]);
  return u;
}
