"use client";
// "Leading: Discussion · 4:10 left ›": while a Sunday is being led, a slim
// strip above the bottom tabs on every screen, so a leader who pops into Chat
// or Check-in mid-lesson is one tap from getting back.
//
// What's being led is kept on this phone only (no database reads): the Lead
// page writes it with setLeading() as sections change and clears it when the
// Sunday is finished. It also lapses on its own after 6 hours.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

const KEY = "msl-leading";
const EVENT = "msl-leading-changed";
const MAX_AGE = 6 * 60 * 60 * 1000;

export type Leading = {
  id: string;             // the Sunday (itinerary) being led
  title: string;          // its title
  section: string;        // the section on screen
  endsAt: number | null;  // when that section's planned time runs out (ms), if it has one
  ledAt?: number | null;  // when the group started (ms): the strip lapses 6 hours after it
  at: number;             // when this was written (ms)
};

export function readLeading(): Leading | null {
  if (typeof window === "undefined") return null;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Leading | null;
    if (!v || typeof v.id !== "string") return null;
    // 6 hours after the group started (not after the last write, which kept
    // an old Sunday alive), or after the last write for older saved entries.
    if (Date.now() - (v.ledAt ?? v.at) > MAX_AGE) { localStorage.removeItem(KEY); return null; }
    return v;
  } catch { return null; }
}

// A shared church phone: the next leader to sign in mustn't get the last one's
// strip. Listened for once, here, so it works whatever screen is showing.
if (typeof window !== "undefined") {
  supabase.auth.onAuthStateChange((event) => { if (event === "SIGNED_OUT") setLeading(null); });
}

/** The Lead page reports what's being led; null when the Sunday is finished. */
export function setLeading(v: Omit<Leading, "at"> | null) {
  try {
    const before = localStorage.getItem(KEY);
    if (v) localStorage.setItem(KEY, JSON.stringify({ ...v, at: Date.now() }));
    else localStorage.removeItem(KEY);
    if (before !== localStorage.getItem(KEY)) window.dispatchEvent(new Event(EVENT));
  } catch { /* storage blocked: no strip, nothing else breaks */ }
}

/** The Sunday being led right now on this phone, kept current (for Today's Resume button). */
export function useLeading(): Leading | null {
  const [v, setV] = useState<Leading | null>(null);
  useEffect(() => {
    const update = () => setV(readLeading());
    update();
    window.addEventListener(EVENT, update);
    window.addEventListener("storage", update); // another tab
    const t = setInterval(update, 60_000);      // lapses after 6 hours
    return () => { window.removeEventListener(EVENT, update); window.removeEventListener("storage", update); clearInterval(t); };
  }, []);
  return v;
}

export default function LeadingStrip() {
  const pathname = usePathname() || "/";
  const leading = useLeading();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!leading?.endsAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [leading?.endsAt]);

  if (!leading) return null;
  const href = `/itineraries/${leading.id}/lead`;
  if (pathname === href) return null;

  let time = "";
  if (leading.endsAt) {
    const left = Math.round((leading.endsAt - now) / 1000);
    const m = Math.floor(Math.abs(left) / 60), s = Math.abs(left) % 60;
    time = `${m}:${String(s).padStart(2, "0")} ${left < 0 ? "over" : "left"}`;
  }
  return (
    <div className="px-3 pt-2">
      <Link href={href} aria-label={`Back to leading ${leading.title}: ${leading.section}${time ? ", " + time : ""}`}
        className="flex items-center gap-2 max-w-xl mx-auto px-4 min-h-[40px] rounded-full bg-cream text-ink text-sm font-semibold active:scale-[.99]">
        <span aria-hidden className="w-2 h-2 rounded-full bg-green-600 shrink-0" />
        <span className="flex-1 min-w-0 truncate">Leading: {leading.section}{time && ` · ${time}`}</span>
        <span aria-hidden>›</span>
      </Link>
    </div>
  );
}
