"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useCachedState } from "@/lib/cache";
import { ListSkeleton } from "@/components/Skeleton";
import { useMe } from "@/lib/me";
import { isStaff } from "@/lib/features";
import { todayLocal } from "@/lib/dates";
import PageHeader from "@/components/PageHeader";
import { PlansTabs } from "@/components/nav/SectionTabs";
import {
  addDays, dateRange, niceDate, notSetUp, seriesWhen, sundayOnOrAfter,
  type SermonSeries, type SermonWeek,
} from "@/lib/sermons";

type Row = SermonSeries & { weeks: SermonWeek[] };
const AHEAD = 12; // Sundays shown in "Coming Sundays"

// Sermons: every series, what's on now, and the next few Sundays at a glance
// so an unplanned Sunday stands out.
export default function SermonsPage() {
  const { profile } = useMe();
  const staff = isStaff(profile);
  // Kept on the phone (lib/cache): shows the last list at once while it reloads.
  const [rows, setRows] = useCachedState<Row[] | null>("sermons:rows", null);
  const [error, setError] = useState("");
  const [showPast, setShowPast] = useState(false);
  const today = todayLocal();

  useEffect(() => {
    (async () => {
      const [s, w] = await Promise.all([
        supabase.from("sermon_series").select("*"),
        supabase.from("sermon_weeks").select("*").order("week_date"),
      ]);
      const err = s.error ?? w.error;
      if (err) { setError(notSetUp(err.code) ? "setup" : "Couldn't load sermon series."); setRows((r) => r ?? []); return; }
      const weeks = (w.data ?? []) as SermonWeek[];
      setRows(((s.data ?? []) as SermonSeries[]).map((x) => ({ ...x, weeks: weeks.filter((k) => k.series_id === x.id) })));
    })();
  }, []);

  const groups = useMemo(() => {
    const g = { now: [] as Row[], next: [] as Row[], past: [] as Row[], empty: [] as Row[] };
    for (const r of rows ?? []) g[seriesWhen(r.weeks, today)].push(r);
    const first = (r: Row) => r.weeks[0]?.week_date ?? "";
    g.now.sort((a, b) => first(a).localeCompare(first(b)));
    g.next.sort((a, b) => first(a).localeCompare(first(b)));
    g.past.sort((a, b) => first(b).localeCompare(first(a)));
    return g;
  }, [rows, today]);

  // The next 12 Sundays and what's planned on each.
  const sundays = useMemo(() => {
    const start = sundayOnOrAfter(today);
    return Array.from({ length: AHEAD }, (_, i) => {
      const date = addDays(start, i * 7);
      const on = (rows ?? []).flatMap((r) => r.weeks.filter((w) => w.week_date === date).map((w) => ({ r, w })));
      return { date, on };
    });
  }, [rows, today]);
  const open = sundays.filter((s) => s.on.length === 0).length;

  return (
    <div className="space-y-5">
      <div>
        <PlansTabs />
        <PageHeader
          title="Sermon series"
          subtitle="Plan each series week by week: dates, titles and passages."
          right={staff && !error ? <Link href="/sermons/new" className="btn btn-primary">+ New series</Link> : undefined}
        />
      </div>

      {error === "setup" ? (
        <p className="card p-4 text-sm text-muted">
          Sermon planning needs the v28 database update. Run <b className="text-cream">supabase/v28_roles_sermons.sql</b> in
          the Supabase SQL editor, then come back.
        </p>
      ) : error ? (
        <p role="alert" className="card p-4 text-sm text-red-400">{error}</p>
      ) : !rows ? (
        <ListSkeleton label="Loading sermon series" />
      ) : (
        <>
          {rows.length === 0 && (
            <div className="card p-4 space-y-2">
              <p className="text-sm text-muted">No series yet.{staff ? " Start one: pick a start date, how many weeks, and optionally a book to work through." : ""}</p>
              {staff && <Link href="/sermons/new" className="btn btn-primary w-full">📖 Plan your first series</Link>}
            </div>
          )}

          {groups.now.length > 0 && <Group title="Now" rows={groups.now} today={today} />}
          {groups.next.length > 0 && <Group title="Coming up" rows={groups.next} today={today} />}
          {groups.empty.length > 0 && <Group title="No weeks yet" rows={groups.empty} today={today} />}

          {rows.length > 0 && (
            <section>
              <h2 className="mb-1">Coming Sundays</h2>
              <p className="text-xs text-muted mb-2">
                {open === 0 ? `All of the next ${AHEAD} Sundays are planned.` : `${open} of the next ${AHEAD} Sundays ${open === 1 ? "has" : "have"} nothing planned.`}
              </p>
              <ul className="card divide-y divide-line2">
                {sundays.map(({ date, on }) => (
                  <li key={date} className="px-3 py-2.5 flex items-start gap-3">
                    <span className="w-20 shrink-0 text-sm text-muted">{niceDate(date)}</span>
                    {on.length === 0 ? (
                      <span className="text-sm text-amber-300">Open</span>
                    ) : (
                      <div className="min-w-0 space-y-1">
                        {on.map(({ r, w }) => (
                          <Link key={w.id} href={`/sermons/${r.id}`} className="block min-w-0 hover:text-cream">
                            <div className="text-sm font-semibold truncate">{w.title.trim() || <span className="text-muted font-normal">Untitled</span>}</div>
                            <div className="text-xs text-muted truncate">
                              {r.title}{w.passage.trim() ? ` · ${w.passage}` : " · no passage yet"}
                            </div>
                          </Link>
                        ))}
                        {on.length > 1 && <div className="text-xs text-amber-300">Two series on the same Sunday</div>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {groups.past.length > 0 && (
            <section>
              <button type="button" className="text-sm font-semibold text-muted underline" onClick={() => setShowPast((v) => !v)}>
                {showPast ? "Hide" : "Show"} past series ({groups.past.length})
              </button>
              {showPast && <div className="mt-2"><Group rows={groups.past} today={today} /></div>}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Group({ title, rows, today }: { title?: string; rows: Row[]; today: string }) {
  return (
    <section>
      {title && <h2 className="mb-2">{title}</h2>}
      <ul className="space-y-2">
        {rows.map((r) => {
          const missing = r.weeks.filter((w) => !w.passage.trim()).length;
          const at = r.weeks.findIndex((w) => w.week_date >= today);
          const nowWeek = seriesWhen(r.weeks, today) === "now" ? (at === -1 ? r.weeks.length : at + 1) : 0;
          return (
            <li key={r.id}>
              <Link href={`/sermons/${r.id}`} className="card p-3 block hover:border-cream transition-colors">
                <div className="font-semibold line-clamp-2 break-words">{r.title}</div>
                <div className="text-xs text-muted truncate">
                  {dateRange(r.weeks)}{nowWeek ? ` · week ${nowWeek} of ${r.weeks.length}` : ""}
                </div>
                {missing > 0 && (
                  <div className="text-xs text-amber-300 mt-1">{missing} week{missing === 1 ? " needs a passage" : "s need a passage"}</div>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
