"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useCachedState } from "@/lib/cache";
import { SkeletonBlock } from "@/components/Skeleton";
import { useMe } from "@/lib/me";
import { todayLocal, parseClock, formatClock } from "@/lib/dates";
import type { Itinerary } from "@/lib/types";
import { ScoreCard } from "@/components/ScoreBar";
import TodayCalendar from "@/components/calendar/TodayCalendar";
import TodayKids from "@/components/leader/TodayKids";
import { useLeading } from "@/components/nav/LeadingStrip";

const STATUS_WORD: Record<string, string> = { draft: "Work in progress", ready: "Ready to go" };

// "2026-12-20" → "Dec 20"
function shortDate(d: string): string {
  return new Date(d + "T00:00:00").toLocaleDateString([], { month: "short", day: "numeric" });
}

function heroLabel(date: string, today: string): { text: string; cls: string } {
  if (date === today) return { text: "Today", cls: "text-green-400" };
  const diffDays = Math.round(
    (Date.parse(date + "T00:00:00") - Date.parse(today + "T00:00:00")) / 86400000
  );
  if (diffDays <= 7) return { text: "This Sunday", cls: "text-muted" };
  return { text: "Next up", cls: "text-muted" };
}

export default function Home() {
  const { can } = useMe();
  const leading = useLeading(); // a Sunday being led on this phone: its button reads Resume
  // Every service on the next upcoming date. Kept on the phone, so coming
  // back to Today shows it at once while the fresh copy loads.
  const [heroes, setHeroes, cached] = useCachedState<Itinerary[]>("today:heroes", []);
  const [loading, setLoading] = useState(!cached);
  const [failed, setFailed] = useState(false); // read failed with nothing saved: don't say "Nothing planned yet"
  const today = todayLocal();

  useEffect(() => {
    (async () => {
      // The next date with something planned: every service on it goes in the card.
      const { data: up, error } = await supabase
        .from("itineraries")
        .select("*")
        .gte("scheduled_date", today)
        .eq("is_template", false)
        .is("deleted_at", null)
        .order("scheduled_date")
        .limit(12);
      // Offline or failed: keep what we showed last time rather than "Nothing planned".
      setFailed(!!error);
      if (error) { setLoading(false); return; }
      const all = ((up ?? []) as Itinerary[]);
      const first = all[0]?.scheduled_date;
      const byStart = (a: Itinerary, b: Itinerary) => (parseClock(a.start_time) ?? 9999) - (parseClock(b.start_time) ?? 9999);
      setHeroes(all.filter((i) => i.scheduled_date === first).sort(byStart));
      setLoading(false);
    })();
  }, [today]);

  const hero = heroes[0] ?? null;
  const label = hero?.scheduled_date ? heroLabel(hero.scheduled_date, today) : null;

  return (
    <div className="space-y-5">
      {/* Next up: a compact cream card with one obvious button */}
      <section className="rounded-[24px] bg-cream text-ink px-4 py-3.5">
        {loading ? (
          <div role="status" aria-label="Loading" className="space-y-2 py-1"><SkeletonBlock className="h-3.5 w-28 !bg-ink/10" /><SkeletonBlock className="h-6 w-2/3 !bg-ink/10" /><SkeletonBlock className="h-4 w-1/2 !bg-ink/10" /></div>
        ) : hero ? (
          <div className="space-y-3">
            {heroes.map((h, i) => (
              <div key={h.id} className={i > 0 ? "pt-3 border-t border-ink/15" : ""}>
                <div className="flex items-center justify-between gap-2 text-[13px] font-medium">
                  <span className="truncate">
                    {i === 0 && label?.text}
                    {i === 0 && hero.scheduled_date ? <span className="text-muted-ink"> · {shortDate(hero.scheduled_date)}</span> : null}
                    {parseClock(h.start_time) !== null && <span className="text-muted-ink tabular-nums">{i === 0 ? " · " : ""}{formatClock(parseClock(h.start_time)!)}</span>}
                  </span>
                  {h.status && STATUS_WORD[h.status] && (
                    <span className="shrink-0 rounded-full border border-ink px-2 py-px text-[11px]">{STATUS_WORD[h.status]}</span>
                  )}
                </div>
                {/* A short name sits beside Edit and Lead; a long one gets the whole width
                    and the two buttons drop under it (flex-wrap + flex-auto). The lesson
                    line is w-0 min-w-full so only the name decides that. */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-1">
                  <div className="flex-auto min-w-0">
                    <h1 className="text-xl leading-tight font-semibold break-words [overflow-wrap:anywhere]">{h.title}</h1>
                    {(h.lesson_title || h.bible_passage) && (
                      <div className="text-sm text-muted-ink line-clamp-2 mt-0.5 w-0 min-w-full">{[h.lesson_title, h.bible_passage].filter(Boolean).join(" · ")}</div>
                    )}
                  </div>
                  <Link href={`/itineraries/${h.id}/edit`} aria-label={`Edit ${h.title}`}
                    className="shrink-0 ml-auto flex items-center justify-center h-11 px-3 text-sm font-medium underline underline-offset-4">
                    Edit
                  </Link>
                  <Link href={`/itineraries/${h.id}/lead`}
                    className="shrink-0 flex items-center justify-center gap-2 h-11 px-5 rounded-full bg-ink text-cream font-semibold active:scale-[.98] transition-transform">
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden><path d="M3 1.5v13l11-6.5z" /></svg>
                    {leading?.id === h.id ? "Resume" : "Lead"}
                  </Link>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <h1 className="text-xl leading-tight font-semibold">{failed ? "Couldn't load the next Sunday" : "Nothing planned yet"}</h1>
              {can("games") && <Link href="/games" className="text-sm text-muted-ink underline underline-offset-4">or play a game</Link>}
            </div>
            <Link href="/itineraries/new"
              className="shrink-0 flex items-center justify-center h-11 px-5 rounded-full bg-ink text-cream font-semibold active:scale-[.98] transition-transform">
              Plan a Sunday
            </Link>
          </div>
        )}
      </section>

      <TodayKids />

      <TodayCalendar />

      <ScoreCard />
    </div>
  );
}
