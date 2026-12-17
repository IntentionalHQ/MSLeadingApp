"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { todayLocal, parseClock, formatClock } from "@/lib/dates";
import type { Itinerary } from "@/lib/types";
import StatusTag from "@/components/StatusTag";
import { ScoreCard } from "@/components/ScoreBar";

const STATUS_WORD: Record<string, string> = { draft: "Work in progress", ready: "Ready to go" };

// "2026-12-20" → "Sunday, Dec 20"
function longDate(d: string): string {
  return new Date(d + "T00:00:00").toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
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
  const [heroes, setHeroes] = useState<Itinerary[]>([]); // every service on the next upcoming date
  const [upcoming, setUpcoming] = useState<Itinerary[]>([]); // future Sundays after the hero date
  const [past, setPast] = useState<Itinerary[]>([]);         // most recent Sundays already gone
  const [loading, setLoading] = useState(true);
  const today = todayLocal();

  useEffect(() => {
    (async () => {
      const [{ data: up }, { data: rec }] = await Promise.all([
        supabase
          .from("itineraries")
          .select("*")
          .gte("scheduled_date", today)
          .eq("is_template", false)
          .is("deleted_at", null)
          .order("scheduled_date")
          .limit(12),
        supabase
          .from("itineraries")
          .select("*")
          .eq("is_template", false)
          .is("deleted_at", null)
          .lt("scheduled_date", today)
          .order("scheduled_date", { ascending: false })
          .limit(5),
      ]);
      const all = ((up ?? []) as Itinerary[]);
      const first = all[0]?.scheduled_date;
      const byStart = (a: Itinerary, b: Itinerary) => (parseClock(a.start_time) ?? 9999) - (parseClock(b.start_time) ?? 9999);
      const sameDay = all.filter((i) => i.scheduled_date === first).sort(byStart);
      const later = all.filter((i) => i.scheduled_date !== first).sort((a, b) => a.scheduled_date!.localeCompare(b.scheduled_date!) || byStart(a, b));
      setHeroes(sameDay);
      setUpcoming(later);
      setPast((rec ?? []) as Itinerary[]);
      setLoading(false);
    })();
  }, [today]);

  const hero = heroes[0] ?? null;
  const label = hero?.scheduled_date ? heroLabel(hero.scheduled_date, today) : null;

  const row = (it: Itinerary) => (
    <li key={it.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
      <div className="min-w-0">
        <div className="font-semibold truncate flex items-center gap-2"><span className="truncate">{it.title}</span><StatusTag status={it.status} /></div>
        {it.lesson_title && <div className="text-xs text-muted truncate">{it.lesson_title}</div>}
        <div className="text-xs text-muted">
          {it.scheduled_date ?? new Date(it.created_at).toLocaleDateString()}
          {parseClock(it.start_time) !== null && <span className="text-cream"> · {formatClock(parseClock(it.start_time)!)}</span>}
        </div>
      </div>
      <div className="flex gap-2 shrink-0">
        <Link href={`/itineraries/${it.id}/edit`} className="btn btn-ghost flex-1 sm:flex-none">Edit</Link>
        <Link href={`/itineraries/${it.id}/lead`} className="btn btn-primary flex-1 sm:flex-none">Lead</Link>
      </div>
    </li>
  );

  return (
    <div className="space-y-5">
      {/* This Sunday: the cream card, one obvious button */}
      <section className="rounded-[28px] bg-cream text-ink p-5 sm:p-6 space-y-4">
        {loading ? (
          <p className="text-muted-ink">Loading…</p>
        ) : hero ? (
          <>
            <div className="flex items-center justify-between gap-2 text-sm font-medium">
              <span>
                {label?.text}
                {hero.scheduled_date ? <span className="text-muted-ink"> · {longDate(hero.scheduled_date)}</span> : null}
              </span>
              {heroes.length > 1 && <span className="text-muted-ink">{heroes.length} services</span>}
            </div>
            <div className="space-y-5">
              {heroes.map((h) => (
                <div key={h.id} className={heroes.length > 1 ? "pt-4 border-t border-ink/15 first:pt-0 first:border-0" : ""}>
                  <div className="flex items-start justify-between gap-3">
                    <h1 className="text-[34px] sm:text-[42px] leading-[1.05] font-semibold tracking-tight">{h.title}</h1>
                    {h.status && STATUS_WORD[h.status] && (
                      <span className="mt-2 shrink-0 rounded-full border border-ink px-2.5 py-0.5 text-xs font-medium">{STATUS_WORD[h.status]}</span>
                    )}
                  </div>
                  <div className="mt-1.5 text-lg text-muted-ink">
                    {parseClock(h.start_time) !== null && <span className="tabular-nums">{formatClock(parseClock(h.start_time)!)}</span>}
                    {parseClock(h.start_time) !== null && (h.lesson_title || h.bible_passage) ? " · " : ""}
                    {[h.lesson_title, h.bible_passage].filter(Boolean).join(" · ")}
                  </div>
                  <Link href={`/itineraries/${h.id}/lead`}
                    className="mt-4 flex items-center justify-center gap-2.5 h-[60px] rounded-full bg-ink text-cream text-[19px] font-semibold active:scale-[.98] transition-transform">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden><path d="M3 1.5v13l11-6.5z" /></svg>
                    Lead
                  </Link>
                  <Link href={`/itineraries/${h.id}/edit`}
                    className="mt-1 flex items-center justify-center h-11 text-base font-medium underline underline-offset-4">
                    Edit the plan
                  </Link>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div>
              <h1 className="text-[34px] leading-[1.05] font-semibold tracking-tight">Ready to lead?</h1>
              <p className="mt-1.5 text-lg text-muted-ink">Nothing is planned yet.</p>
            </div>
            <Link href="/itineraries/new"
              className="flex items-center justify-center h-[60px] rounded-full bg-ink text-cream text-[19px] font-semibold active:scale-[.98] transition-transform">
              Plan this Sunday
            </Link>
            <Link href="/games" className="flex items-center justify-center h-11 text-base font-medium underline underline-offset-4">
              Play a game
            </Link>
          </>
        )}
      </section>

      <ScoreCard />

      <section>
        <h2 className="px-1 mb-1 text-[15px] font-medium text-muted">Upcoming Sundays</h2>
        {loading ? (
          <p className="text-sm text-muted px-1 py-2">Loading…</p>
        ) : upcoming.length === 0 ? (
          <div className="px-1">
            <p className="text-sm text-muted py-2">{hero ? "Nothing planned after the next one yet." : "Nothing planned yet."}</p>
            <Link href="/itineraries/new" className="btn btn-ghost w-full mt-1">+ Plan a Sunday</Link>
          </div>
        ) : (
          <ul className="divide-y divide-line">{upcoming.map((it) => row(it))}</ul>
        )}
      </section>

      <section>
        <h2 className="px-1 mb-1 text-[15px] font-medium text-muted">Recent Sundays</h2>
        {loading ? (
          <p className="text-sm text-muted px-1 py-2">Loading…</p>
        ) : past.length === 0 ? (
          <p className="text-sm text-muted px-1 py-2">No past Sundays yet.</p>
        ) : (
          <ul className="divide-y divide-line">{past.map((it) => row(it))}</ul>
        )}
        <Link href="/itineraries" className="btn btn-ghost w-full mt-3">View all Sundays</Link>
      </section>
    </div>
  );
}
