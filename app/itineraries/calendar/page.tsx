"use client";
// Calendar of Sundays, laid out like the field calendar's Month view:
// a month grid you swipe (or arrow) through, each service a coloured bar on
// its day, tap a day for its details. "List" shows the next 12 Sundays so an
// unplanned one stands out. Read-only: every change happens on the pages the
// buttons open (Edit, Lead, New Sunday).
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { todayLocal, parseClock, formatClock } from "@/lib/dates";
import {
  MONTH_NAMES, addDays, addMonths, fromYmd, monthWeeks, nextSunday, niceDay, startOfMonth, ymd,
} from "@/lib/calendar";
import type { Itinerary } from "@/lib/types";
import PageHeader from "@/components/PageHeader";
import StatusTag from "@/components/StatusTag";

type View = "month" | "list";
const VIEW_KEY = "msl.calendar.view";
const LIST_SUNDAYS = 12;

const byStart = (a: Itinerary, b: Itinerary) =>
  (parseClock(a.start_time) ?? 9999) - (parseClock(b.start_time) ?? 9999);

/** Bar colours: past is grey; upcoming follows the outline's status. */
function barClass(it: Itinerary, today: string): string {
  if ((it.scheduled_date ?? "") < today) return "bg-[#1f2a44] text-[#9fb0d3]";
  if (it.status === "ready") return "bg-green-700 text-white";
  if (it.status === "draft") return "bg-amber-600 text-white";
  return "bg-blue-600 text-white";
}

/** "11a" / "9:30a" for the narrow month squares. */
function shortClock(s: string | null): string {
  const m = parseClock(s);
  if (m === null) return "";
  return formatClock(m).replace(":00", "").replace(" AM", "a").replace(" PM", "p");
}

function label(it: Itinerary): string {
  return it.lesson_title?.trim() || it.title;
}

export default function CalendarPage() {
  const today = todayLocal();
  const [view, setView] = useState<View>("month");
  const [month, setMonth] = useState<Date>(() => startOfMonth(fromYmd(todayLocal())));
  const [items, setItems] = useState<Itinerary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [openDay, setOpenDay] = useState<string | null>(null);

  // Remember Month vs List on this phone.
  useEffect(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v === "month" || v === "list") setView(v);
    } catch {}
  }, []);
  const pickView = (v: View) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch {}
  };

  const weeks = useMemo(() => monthWeeks(month), [month]);
  const listSundays = useMemo(() => {
    const first = nextSunday(fromYmd(today));
    return Array.from({ length: LIST_SUNDAYS }, (_, i) => ymd(addDays(first, i * 7)));
  }, [today]);

  // One fetch covers what's on screen: the month grid, or the next 12 Sundays.
  const range = view === "month"
    ? { from: ymd(weeks[0][0]), to: ymd(weeks[weeks.length - 1][6]) }
    : { from: today, to: listSundays[listSundays.length - 1] };

  useEffect(() => {
    let live = true;
    (async () => {
      const { data, error } = await supabase
        .from("itineraries")
        .select("*")
        .eq("is_template", false)
        .is("deleted_at", null)
        .gte("scheduled_date", range.from)
        .lte("scheduled_date", range.to)
        .order("scheduled_date");
      if (!live) return;
      if (error) { setError(true); return; }
      setError(false);
      setItems((data ?? []) as Itinerary[]);
      setLoaded(true);
    })();
    return () => { live = false; };
  }, [range.from, range.to]);

  const byDay = useMemo(() => {
    const m = new Map<string, Itinerary[]>();
    for (const it of items) {
      if (!it.scheduled_date) continue;
      const list = m.get(it.scheduled_date) ?? [];
      list.push(it);
      m.set(it.scheduled_date, list);
    }
    for (const list of m.values()) list.sort(byStart);
    return m;
  }, [items]);

  // Swipe left/right on the grid to change month.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touch.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.current.x;
    const dy = t.clientY - touch.current.y;
    touch.current = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 2) setMonth((m) => addMonths(m, dx < 0 ? 1 : -1));
  };

  useEffect(() => {
    if (!openDay) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpenDay(null); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openDay]);

  // "December: 4 Sundays · 3 planned · 1 ready"
  const monthSundays = weeks.map((w) => ymd(w[0])).filter((d) => fromYmd(d).getMonth() === month.getMonth());
  const planned = monthSundays.filter((d) => byDay.has(d)).length;
  // Upcoming Sundays whose outline isn't marked ready yet.
  const notReady = monthSundays.filter((d) => d >= today && (byDay.get(d) ?? []).some((it) => it.status !== "ready")).length;
  const isThisMonth = ymd(month) === ymd(startOfMonth(fromYmd(today)));

  const seg = (v: View, text: string) => (
    <button
      type="button"
      onClick={() => pickView(v)}
      aria-pressed={view === v}
      className={"px-4 min-h-[40px] rounded-lg text-sm font-semibold " + (view === v ? "bg-[#3b82f6] text-white" : "text-[#9fb0d3]")}
    >
      {text}
    </button>
  );

  return (
    <div className="space-y-3">
      <PageHeader title="Calendar" backHref="/itineraries" backLabel="Sundays" />

      {/* Row 1: Today + view switch. Row 2: ‹ Month › */}
      <div className="flex items-center justify-between gap-2">
        {view === "month" ? (
          <button
            type="button"
            onClick={() => setMonth(startOfMonth(fromYmd(today)))}
            className={"btn btn-ghost " + (isThisMonth ? "opacity-60" : "")}
          >
            Today
          </button>
        ) : <span />}
        <div className="flex p-1 rounded-xl bg-[#121a2b] border border-[#1f2a44]">
          {seg("month", "Month")}
          {seg("list", "List")}
        </div>
      </div>

      {view === "month" ? (
        <>
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setMonth((m) => addMonths(m, -1))} className="btn btn-ghost !px-4" aria-label="Previous month">‹</button>
            <div className="text-center">
              <div className="text-xl font-bold">{MONTH_NAMES[month.getMonth()]} {month.getFullYear()}</div>
              <div className="text-xs text-[#9fb0d3]">
                {planned} of {monthSundays.length} Sundays planned{notReady > 0 ? ` · ${notReady} not ready yet` : ""}
              </div>
            </div>
            <button type="button" onClick={() => setMonth((m) => addMonths(m, 1))} className="btn btn-ghost !px-4" aria-label="Next month">›</button>
          </div>

          <div className="card overflow-hidden select-none touch-pan-y" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
            <div className="grid grid-cols-[minmax(0,2fr)_repeat(6,minmax(0,1fr))] border-b border-[#1f2a44] text-[11px] text-[#9fb0d3] text-center">
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                <div key={i} className={"py-1.5 " + (i === 0 ? "text-blue-300 font-semibold" : "")}>{d}</div>
              ))}
            </div>
            {weeks.map((week) => (
              <div key={ymd(week[0])} className="grid grid-cols-[minmax(0,2fr)_repeat(6,minmax(0,1fr))] border-b border-[#1f2a44]/60 last:border-b-0">
                {week.map((d, col) => {
                  const key = ymd(d);
                  const inMonth = d.getMonth() === month.getMonth();
                  const list = byDay.get(key) ?? [];
                  const isToday = key === today;
                  const gap = col === 0 && inMonth && key >= today && list.length === 0 && loaded;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setOpenDay(key)}
                      aria-label={`${niceDay(key)}${list.length ? `, ${list.length} planned` : ""}`}
                      className={
                        "relative min-h-[80px] sm:min-h-[96px] p-0.5 flex flex-col items-stretch text-left border-r border-[#1f2a44]/60 last:border-r-0 " +
                        (col === 0 ? "bg-[#0f1830] " : "") +
                        (inMonth ? "" : "opacity-40")
                      }
                    >
                      <span
                        className={
                          "self-center mt-0.5 mb-0.5 text-xs w-6 h-6 flex items-center justify-center rounded-full " +
                          (isToday ? "bg-[#3b82f6] text-white font-semibold" : "")
                        }
                      >
                        {d.getDate()}
                      </span>
                      {list.slice(0, 2).map((it) => (
                        <span
                          key={it.id}
                          className={"line-clamp-2 break-words rounded px-1 py-0.5 mb-0.5 text-[10px] sm:text-xs leading-[13px] font-medium " + barClass(it, today)}
                        >
                          <span className="hidden sm:inline opacity-80 mr-0.5">{shortClock(it.start_time)}</span>
                          {label(it)}
                        </span>
                      ))}
                      {list.length > 2 && <span className="text-[10px] text-[#9fb0d3] px-1">+{list.length - 2} more</span>}
                      {gap && (
                        <span className="block rounded border border-dashed border-amber-500/70 text-amber-300 text-[10px] text-center leading-[16px] mx-0.5">
                          Plan
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#9fb0d3]">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-green-700" />Ready</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-amber-600" />In progress</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-[#1f2a44]" />Past</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm border border-dashed border-amber-500" />Not planned</span>
          </div>
        </>
      ) : (
        <div className="space-y-2">
          <div className="text-xs text-[#9fb0d3]">
            Next {LIST_SUNDAYS} Sundays · {listSundays.filter((d) => byDay.has(d)).length} planned
          </div>
          {listSundays.map((d) => {
            const list = byDay.get(d) ?? [];
            const date = fromYmd(d);
            return (
              <div key={d} className={"card p-3 flex gap-3 " + (list.length === 0 && loaded ? "border-dashed !border-amber-600/60" : "")}>
                <div className="w-12 shrink-0 text-center">
                  <div className="text-[11px] text-[#9fb0d3]">{MONTH_NAMES[date.getMonth()].slice(0, 3)}</div>
                  <div className="text-2xl font-bold leading-tight">{date.getDate()}</div>
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  {list.length === 0 ? (
                    <div className="flex items-center justify-between gap-2 min-h-[44px]">
                      <span className="text-sm text-amber-300">{loaded ? "Not planned yet" : "…"}</span>
                      {loaded && <Link href={`/itineraries/new?date=${d}`} className="btn btn-primary">Plan it</Link>}
                    </div>
                  ) : list.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => setOpenDay(d)}
                      className="w-full text-left flex items-start gap-2 min-h-[44px]"
                    >
                      <span className={"mt-1 w-1.5 self-stretch rounded-full " + barClass(it, today)} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold truncate">
                            {parseClock(it.start_time) !== null && <span className="text-blue-300 font-mono tabular-nums mr-1.5">{formatClock(parseClock(it.start_time)!)}</span>}
                            {label(it)}
                          </span>
                          <StatusTag status={it.status} />
                        </span>
                        {it.bible_passage && <span className="block text-xs text-[#9fb0d3] truncate">{it.bible_passage}</span>}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <div className="card p-3 text-sm text-red-300">Couldn&apos;t load the calendar. Check your connection and reopen this page.</div>
      )}

      {openDay && (
        <DaySheet
          day={openDay}
          today={today}
          list={byDay.get(openDay) ?? []}
          onClose={() => setOpenDay(null)}
        />
      )}
    </div>
  );
}

/** Bottom sheet for one day: each service with its buttons, plus "Plan". */
function DaySheet({ day, today, list, onClose }: { day: string; today: string; list: Itinerary[]; onClose: () => void }) {
  const past = day < today;
  const isSunday = fromYmd(day).getDay() === 0;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={niceDay(day)}>
      <button type="button" className="absolute inset-0 bg-black/60" onClick={onClose} aria-label="Close" />
      <div className="relative w-full max-w-lg card rounded-b-none sm:rounded-b-xl p-4 pb-[max(16px,env(safe-area-inset-bottom))] space-y-3 max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{niceDay(day)}{day === today && <span className="ml-2 text-xs text-green-400 uppercase">Today</span>}</h2>
          <button type="button" onClick={onClose} className="btn btn-ghost !min-h-[40px] !px-3" aria-label="Close">✕</button>
        </div>

        {list.length === 0 && (
          <p className="text-sm text-[#9fb0d3]">{past ? "Nothing was planned this day." : isSunday ? "Nothing planned for this Sunday yet." : "Nothing planned this day."}</p>
        )}

        {list.map((it) => (
          <div key={it.id} className="rounded-lg bg-[#0b1220] border border-[#1f2a44] p-3 space-y-2">
            <div>
              <div className="font-semibold flex items-center gap-2 flex-wrap">
                {parseClock(it.start_time) !== null && <span className="text-blue-300 font-mono tabular-nums">{formatClock(parseClock(it.start_time)!)}</span>}
                <span>{it.title}</span>
                <StatusTag status={it.status} />
              </div>
              {(it.lesson_title || it.bible_passage) && (
                <div className="text-sm text-[#9fb0d3]">{[it.lesson_title, it.bible_passage].filter(Boolean).join(" · ")}</div>
              )}
              {it.slot_minutes ? <div className="text-xs text-[#9fb0d3]">{it.slot_minutes} min slot</div> : null}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Link href={`/itineraries/${it.id}/edit`} className="btn btn-ghost">Edit</Link>
              {past ? (
                <Link href={`/itineraries/${it.id}/summary`} className="btn btn-ghost col-span-2">Summary</Link>
              ) : (
                <Link href={`/itineraries/${it.id}/lead`} className="btn btn-primary col-span-2">▶ Lead</Link>
              )}
            </div>
          </div>
        ))}

        {!past && (
          <Link href={`/itineraries/new?date=${day}`} className={"btn w-full " + (list.length ? "btn-ghost" : "btn-primary")}>
            {list.length ? "+ Add another service this day" : isSunday ? "+ Plan this Sunday" : "+ Plan a group this day"}
          </Link>
        )}
      </div>
    </div>
  );
}
