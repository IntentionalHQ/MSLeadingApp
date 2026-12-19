"use client";
import { useCallback, useEffect, useState } from "react";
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

// "I've read the chat up to now." Tells the tab bar to refresh its badge.
export async function markChatRead() {
  await supabase.rpc("mark_chat_read");
  window.dispatchEvent(new Event(CHAT_READ_EVENT));
}

// Unread count for the tab bar: refreshed on new messages, when the app
// comes back to the front, and after the chat marks itself read. Also puts
// the number on the home-screen app icon where the phone supports it.
export function useUnread(enabled: boolean): Unread {
  const [u, setU] = useState<Unread>(NONE);
  const refresh = useCallback(() => { fetchUnread().then(setU); }, []);
  useEffect(() => {
    if (!enabled) { setU(NONE); return; }
    refresh();
    const channel = supabase
      .channel("chat:unread-badge")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, refresh)
      .subscribe();
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(CHAT_READ_EVENT, refresh);
    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(CHAT_READ_EVENT, refresh);
    };
  }, [enabled, refresh]);

  useEffect(() => {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (u.unread > 0) nav.setAppBadge?.(u.unread).catch(() => {});
    else nav.clearAppBadge?.().catch(() => {});
  }, [u.unread]);
  return u;
}
