"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useCachedState } from "@/lib/cache";
import { ListSkeleton } from "@/components/Skeleton";
import { todayLocal, parseClock, formatClock } from "@/lib/dates";
import PageHeader from "@/components/PageHeader";
import StatusTag from "@/components/StatusTag";
import type { Itinerary } from "@/lib/types";

// Read-only list of Sundays. This is the whole app for someone whose account
// is requested but not yet approved: they can look, not change anything.

export default function PlansPage() {
  // Kept on the phone (lib/cache): the list shows at once while it reloads.
  const [items, setItems] = useCachedState<Itinerary[] | null>("plans:readonly", null);
  const today = todayLocal();
  const [failed, setFailed] = useState(false); // read failed: don't claim "No Sundays planned yet"

  useEffect(() => {
    supabase.from("itineraries").select("*").eq("is_template", false).is("deleted_at", null)
      .order("scheduled_date", { ascending: true })
      .then(({ data, error }) => { setFailed(!!error); setItems((prev) => (error ? prev ?? [] : (data ?? []) as Itinerary[])); });
  }, []);

  const byStart = (a: Itinerary, b: Itinerary) => (parseClock(a.start_time) ?? 9999) - (parseClock(b.start_time) ?? 9999);
  const upcoming = (items ?? []).filter((i) => i.scheduled_date && i.scheduled_date >= today)
    .sort((a, b) => a.scheduled_date!.localeCompare(b.scheduled_date!) || byStart(a, b));
  const past = (items ?? []).filter((i) => !i.scheduled_date || i.scheduled_date < today)
    .sort((a, b) => (b.scheduled_date ?? "").localeCompare(a.scheduled_date ?? "") || byStart(a, b)).slice(0, 12);

  const row = (it: Itinerary) => (
    <li key={it.id}>
      <Link href={`/plans/${it.id}`} className="card p-3 flex items-center justify-between gap-3 active:scale-[.99] transition-transform">
        <div className="min-w-0">
          <div className="font-semibold flex items-center gap-2"><span className="min-w-0 line-clamp-2 break-words">{it.title}</span><StatusTag status={it.status} className="shrink-0 whitespace-nowrap" /></div>
          <div className="text-xs text-muted break-words">
            {it.lesson_title ?? "—"} · {it.scheduled_date ?? "No date"}
            {parseClock(it.start_time) !== null && <span className="text-cream"> · {formatClock(parseClock(it.start_time)!)}</span>}
          </div>
        </div>
        <span className="text-muted" aria-hidden>›</span>
      </Link>
    </li>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="Plans" subtitle="Every Sunday's plan, read-only." />
      {!items ? (
        <ListSkeleton label="Loading plans" />
      ) : (
        <>
          {upcoming.length > 0 && (
            <div><h2 className="mb-2">Upcoming</h2><ul className="space-y-2">{upcoming.map(row)}</ul></div>
          )}
          {past.length > 0 && (
            <div><h2 className="mb-2">Past</h2><ul className="space-y-2">{past.map(row)}</ul></div>
          )}
          {items.length === 0 && <p className="text-sm text-muted">{failed ? "Couldn't load. Check your connection and try again." : "No Sundays planned yet."}</p>}
        </>
      )}
    </div>
  );
}
