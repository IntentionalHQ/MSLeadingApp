"use client";
// "Saved for offline": is the next Sunday ready for bad church Wi-Fi?
//
// The service worker (public/sw.js) keeps a copy of every page and Supabase
// read the phone has made. So the surest way to save a Sunday is to open its
// own screens once while online: Lead, Verse Check, each game and each cue
// card deck. saveForOffline() does that in a hidden frame, one screen at a
// time; each screen makes its own reads, exactly as it will on Sunday, and the
// service worker keeps them. Opening a screen this way changes nothing: Lead's
// clock only starts on "Start group", and the games only save when played.
//
// checkSaved() looks for each screen's page in the saved copies. Reads can't
// be checked one by one (their addresses are long), so "saved" also needs the
// last save to have finished for this exact list of screens on this phone.
import { supabase } from "@/lib/supabase";
import { todayLocal } from "@/lib/dates";
import { gameRoutePath } from "@/lib/games";
import type { Itinerary, Section } from "@/lib/types";

export type OfflinePlan = { title: string; date: string; pages: { url: string; label: string }[] };
export type SavedState =
  | { kind: "unsupported" }                 // no service worker here (or not running yet)
  | { kind: "none" }                        // nothing planned
  | { kind: "saved"; at: number; plan: OfflinePlan }
  | { kind: "partial"; missing: number; plan: OfflinePlan }
  | { kind: "error" };

const MARK_KEY = "offline-saved";
const SETTLE_MS = 3500;   // time for a screen's reads after its page loads
const PAGE_LIMIT_MS = 20000;

/** The next date with a plan: every service on it, with the screens each needs. */
export async function nextSundayPlan(): Promise<OfflinePlan | null | "error"> {
  const { data: its, error } = await supabase.from("itineraries").select("*")
    .gte("scheduled_date", todayLocal()).eq("is_template", false).is("deleted_at", null)
    .order("scheduled_date").limit(12);
  if (error) return "error";
  const all = (its ?? []) as Itinerary[];
  const date = all[0]?.scheduled_date;
  if (!date) return null;
  const day = all.filter((i) => i.scheduled_date === date);
  const { data: secs, error: sErr } = await supabase.from("itinerary_sections").select("*")
    .in("itinerary_id", day.map((i) => i.id)).order("position");
  if (sErr) return "error";
  const pages: { url: string; label: string }[] = [{ url: "/", label: "Today" }];
  const add = (url: string, label: string) => { if (!pages.some((p) => p.url === url)) pages.push({ url, label }); };
  for (const it of day) {
    add(`/itineraries/${it.id}/lead`, day.length > 1 ? `Lead: ${it.title}` : "Lead");
    for (const s of ((secs ?? []) as Section[]).filter((x) => x.itinerary_id === it.id)) {
      if (s.section_type === "memory_verse_check") add(`/itineraries/${it.id}/verse`, "Verse check");
      if (s.chosen_game) add(gameRoutePath(it.id, s.chosen_game), `Game: ${s.title}`);
      if (s.cue_deck_id) add(`/cards/${s.cue_deck_id}/present`, `Cue cards: ${s.title}`);
    }
  }
  return { title: day.map((i) => i.title).join(" · "), date, pages };
}

const signature = (plan: OfflinePlan) => plan.pages.map((p) => p.url).join("|");

function readMark(): { sig: string; at: number } | null {
  try { return JSON.parse(localStorage.getItem(MARK_KEY) ?? "null"); } catch { return null; }
}

export function offlineSupported(): boolean {
  return typeof window !== "undefined" && "caches" in window && !!navigator.serviceWorker?.controller;
}

export async function checkSaved(): Promise<SavedState> {
  if (!offlineSupported()) return { kind: "unsupported" };
  const plan = await nextSundayPlan();
  if (plan === "error") return { kind: "error" };
  if (!plan) return { kind: "none" };
  let missing = 0;
  for (const p of plan.pages) {
    // ignoreSearch: Lead opens the deck as /cards/x/present?back=…
    if (!(await caches.match(p.url, { ignoreSearch: true }))) missing++;
  }
  const mark = readMark();
  if (missing === 0 && mark?.sig === signature(plan)) return { kind: "saved", at: mark.at, plan };
  return { kind: "partial", missing: missing || plan.pages.length, plan };
}

/** Open each screen once in a hidden frame so the service worker keeps it. */
export async function saveForOffline(plan: OfflinePlan, onProgress?: (done: number, total: number) => void): Promise<boolean> {
  if (!offlineSupported()) return false;
  let ok = true;
  for (let i = 0; i < plan.pages.length; i++) {
    onProgress?.(i, plan.pages.length);
    ok = (await visit(plan.pages[i].url)) && ok;
  }
  onProgress?.(plan.pages.length, plan.pages.length);
  if (ok) localStorage.setItem(MARK_KEY, JSON.stringify({ sig: signature(plan), at: Date.now() }));
  return ok;
}

function visit(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const f = document.createElement("iframe");
    f.setAttribute("aria-hidden", "true");
    f.tabIndex = -1;
    // A phone-sized frame off screen: the screen lays out and loads as usual.
    f.style.cssText = "position:fixed;left:-10000px;top:0;width:390px;height:844px;border:0;visibility:hidden";
    let settled = false;
    const finish = (ok: boolean) => { if (settled) return; settled = true; clearTimeout(limit); f.remove(); resolve(ok); };
    const limit = setTimeout(() => finish(false), PAGE_LIMIT_MS);
    f.onload = () => setTimeout(() => finish(true), SETTLE_MS);
    f.onerror = () => finish(false);
    f.src = url;
    document.body.appendChild(f);
  });
}
