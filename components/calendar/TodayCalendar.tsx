"use client";
// The calendar on the Today tab, laid out like a phone's Calendar app.
//  Day view   – one day's plan as tiles at their times (each section of the
//               Sunday is a tile). Opens by default when today has something.
//  Month view – a month grid with a dot under every day that has a plan.
//               Tap a day with a plan to open its day view.
// Swipe left/right to move a day (Day) or a month (Month). Sunday plans change
// on the pages the buttons open (Edit, Lead, Plan); plain events and bot
// reminders (v24) are added and edited right here (DayExtras).
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { todayLocal, parseClock, formatClock } from "@/lib/dates";
import { MONTH_NAMES, addDays, addMonths, fromYmd, monthWeeks, startOfMonth, ymd } from "@/lib/calendar";
import { buildTimeline } from "@/lib/schedule";
import type { BotReminder, CalendarEvent, Itinerary, Section } from "@/lib/types";
import DayExtras, { EVENT_DOT, REMINDER_DOT, reminderDay } from "./DayExtras";

type View = "day" | "month";

const byStart = (a: Itinerary, b: Itinerary) =>
  (parseClock(a.start_time) ?? 9999) - (parseClock(b.start_time) ?? 9999);

/** Dot / accent colour: past is grey; upcoming follows the outline's status. */
function tone(it: Itinerary, today: string): string {
  if ((it.scheduled_date ?? "") < today) return "bg-tab-off";
  if (it.status === "ready") return "bg-green-500";
  if (it.status === "draft") return "bg-amber-500";
  return "bg-cream";
}

const longDay = (d: string) => fromYmd(d).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });

export default function TodayCalendar() {
  const today = todayLocal();
  const [view, setView] = useState<View | null>(null); // null until we know whether today has a plan
  const [day, setDay] = useState(today);
  const [month, setMonth] = useState<Date>(() => startOfMonth(fromYmd(today)));
  const [items, setItems] = useState<Itinerary[]>([]);
  const [loadedRange, setLoadedRange] = useState("");
  const [error, setError] = useState(false);
  const [sections, setSections] = useState<Record<string, Section[]>>({});
  const [picked, setPicked] = useState(false); // has the leader tapped a day yet?
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [reminders, setReminders] = useState<BotReminder[]>([]);
  const [reload, setReload] = useState(0);

  const weeks = useMemo(() => monthWeeks(month), [month]);
  const from = ymd(weeks[0][0]);
  const to = ymd(weeks[weeks.length - 1][6]);

  // One fetch covers the whole month grid (day view keeps the month in step).
  useEffect(() => {
    let live = true;
    (async () => {
      const { data, error } = await supabase
        .from("itineraries").select("*")
        .eq("is_template", false).is("deleted_at", null)
        .gte("scheduled_date", from).lte("scheduled_date", to)
        .order("scheduled_date");
      if (!live) return;
      if (error) { setError(true); return; }
      setError(false);
      setItems((data ?? []) as Itinerary[]);
      setLoadedRange(from + to);
    })();
    return () => { live = false; };
  }, [from, to]);

  // Events and bot reminders (v24). Before that migration runs these tables
  // don't exist: the calendar still shows the plans, just without them.
  useEffect(() => {
    let live = true;
    Promise.all([
      supabase.from("calendar_events").select("*").gte("event_date", from).lte("event_date", to),
      supabase.from("bot_reminders").select("*").eq("done", false)
        .gte("send_at", fromYmd(from).toISOString()).lt("send_at", addDays(fromYmd(to), 1).toISOString())
        .order("send_at"),
    ]).then(([ev, rm]) => {
      if (!live) return;
      setEvents((ev.data ?? []) as CalendarEvent[]);
      setReminders((rm.data ?? []) as BotReminder[]);
    });
    return () => { live = false; };
  }, [from, to, reload]);

  const eventsByDay = useMemo(() => {
    const m = new Map<string, CalendarEvent[]>();
    for (const ev of events) m.set(ev.event_date, [...(m.get(ev.event_date) ?? []), ev]);
    for (const list of m.values()) list.sort((a, b) => (parseClock(a.start_time) ?? -1) - (parseClock(b.start_time) ?? -1));
    return m;
  }, [events]);
  const remindersByDay = useMemo(() => {
    const m = new Map<string, BotReminder[]>();
    for (const r of reminders) m.set(reminderDay(r), [...(m.get(reminderDay(r)) ?? []), r]);
    return m;
  }, [reminders]);
  const hasAnything = (d: string) => byDay.has(d) || eventsByDay.has(d) || remindersByDay.has(d);
  const loaded = loadedRange === from + to;

  const byDay = useMemo(() => {
    const m = new Map<string, Itinerary[]>();
    for (const it of items) {
      if (!it.scheduled_date) continue;
      m.set(it.scheduled_date, [...(m.get(it.scheduled_date) ?? []), it]);
    }
    for (const list of m.values()) list.sort(byStart);
    return m;
  }, [items]);

  // First load: Day view if today has a plan, otherwise Month.
  useEffect(() => {
    if (view === null && loaded) setView(hasAnything(today) ? "day" : "month");
  }, [view, loaded, byDay, today]);

  const dayList = byDay.get(day) ?? [];

  // Sections for the day on screen, so the day view can draw its tiles.
  const dayIds = dayList.map((it) => it.id).join(",");
  useEffect(() => {
    if (view !== "day" || !dayIds) return;
    const ids = dayIds.split(",").filter((id) => !sections[id]);
    if (ids.length === 0) return;
    let live = true;
    supabase.from("itinerary_sections").select("*").in("itinerary_id", ids).order("position")
      .then(({ data }) => {
        if (!live || !data) return;
        const next: Record<string, Section[]> = {};
        for (const id of ids) next[id] = [];
        for (const s of data as Section[]) next[s.itinerary_id].push(s);
        setSections((m) => ({ ...m, ...next }));
      });
    return () => { live = false; };
  }, [view, dayIds, sections]);

  const goDay = (d: string) => {
    setDay(d);
    const m = startOfMonth(fromYmd(d));
    if (ymd(m) !== ymd(month)) setMonth(m);
  };
  const openDay = (d: string) => {
    goDay(d);
    setPicked(true);
    if (hasAnything(d)) setView("day");
  };
  const goToday = () => { goDay(today); setMonth(startOfMonth(fromYmd(today))); };
  const step = (n: number) => (view === "day" ? goDay(ymd(addDays(fromYmd(day), n))) : setMonth((m) => addMonths(m, n)));

  // Swipe left/right to move a day or a month.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touch.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.current.x, dy = t.clientY - touch.current.y;
    touch.current = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 2) step(dx < 0 ? 1 : -1);
  };

  const shown = view ?? "month";
  const onToday = shown === "day" ? day === today : ymd(month) === ymd(startOfMonth(fromYmd(today)));
  const round = "flex items-center justify-center w-11 h-11 rounded-full bg-raised2 border border-line3 text-cream active:scale-95";

  return (
    <section aria-label="Calendar" className="space-y-3">
      {/* Title row: month or day, arrows, Today, Day/Month switch */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold truncate">
          {shown === "day" ? longDay(day) : `${MONTH_NAMES[month.getMonth()]} ${month.getFullYear()}`}
        </h2>
        <div className="flex p-1 rounded-full bg-raised border border-line2 shrink-0">
          {(["day", "month"] as View[]).map((v) => (
            <button key={v} type="button" onClick={() => setView(v)} aria-pressed={shown === v}
              className={"px-4 min-h-[36px] rounded-full text-sm " + (shown === v ? "bg-cream text-ink font-semibold" : "text-muted font-medium")}>
              {v === "day" ? "Day" : "Month"}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => step(-1)} className={round} aria-label={shown === "day" ? "Previous day" : "Previous month"}>
          <Chevron left />
        </button>
        <button type="button" onClick={() => step(1)} className={round} aria-label={shown === "day" ? "Next day" : "Next month"}>
          <Chevron />
        </button>
        <button type="button" onClick={goToday} disabled={onToday} className="btn btn-ghost !min-h-[44px] text-sm ml-auto disabled:!opacity-40">
          Today
        </button>
      </div>

      <div className="select-none touch-pan-y" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {shown === "month" ? (
          <MonthGrid weeks={weeks} month={month} today={today} selected={day} byDay={byDay}
            eventsByDay={eventsByDay} remindersByDay={remindersByDay} onPick={openDay} />
        ) : (
          <DayView day={day} today={today} list={dayList} sections={sections} loaded={loaded} />
        )}
      </div>

      {/* Under the month: the tapped day, or today if it's a Sunday with nothing planned */}
      {shown === "month" && !hasAnything(day) && loaded && (picked || fromYmd(day).getDay() === 0) && (
        <EmptyDay day={day} today={today} />
      )}

      {/* The day's events and bot reminders, and the buttons to add them */}
      {(shown === "day" || picked) && loaded && (
        <DayExtras day={day} today={today}
          events={eventsByDay.get(day) ?? []} reminders={remindersByDay.get(day) ?? []}
          onChanged={() => setReload((n) => n + 1)} />
      )}

      {error && <p className="text-sm text-red-300">Couldn&apos;t load the calendar. Check your connection.</p>}
    </section>
  );
}

function Chevron({ left }: { left?: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={left ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
    </svg>
  );
}

function MonthGrid({ weeks, month, today, selected, byDay, eventsByDay, remindersByDay, onPick }: {
  weeks: Date[][]; month: Date; today: string; selected: string;
  byDay: Map<string, Itinerary[]>; eventsByDay: Map<string, CalendarEvent[]>; remindersByDay: Map<string, BotReminder[]>;
  onPick: (d: string) => void;
}) {
  return (
    <div>
      <div className="grid grid-cols-7 text-center text-xs text-muted pb-1">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <div key={i} className="py-1">{d}</div>)}
      </div>
      {weeks.map((week) => (
        <div key={ymd(week[0])} className="grid grid-cols-7 border-t border-line">
          {week.map((d) => {
            const key = ymd(d);
            const inMonth = d.getMonth() === month.getMonth();
            const list = byDay.get(key) ?? [];
            const past = key < today;
            const dots = [
              ...list.map((it) => ({ id: it.id, cls: tone(it, today) })),
              ...(eventsByDay.get(key) ?? []).map((ev) => ({ id: ev.id, cls: past ? "bg-tab-off" : EVENT_DOT })),
              ...(remindersByDay.get(key) ?? []).map((r) => ({ id: r.id, cls: REMINDER_DOT })),
            ];
            const isToday = key === today;
            const isSel = key === selected;
            return (
              <button key={key} type="button" onClick={() => onPick(key)}
                aria-label={`${longDay(key)}${dots.length ? `, ${dots.length} on the calendar` : ""}${isToday ? ", today" : ""}`}
                aria-pressed={isSel}
                className={"flex flex-col items-center gap-1 pt-1.5 pb-2 min-h-[56px] " + (inMonth ? "" : "opacity-35")}>
                <span className={"flex items-center justify-center w-8 h-8 rounded-full text-[15px] tabular-nums " +
                  (isSel ? "bg-cream text-ink font-semibold" : isToday ? "text-cream font-semibold ring-1 ring-cream" : "text-cream")}>
                  {d.getDate()}
                </span>
                <span className="flex gap-0.5 h-1.5">
                  {dots.slice(0, 3).map((d) => <span key={d.id} className={"w-1.5 h-1.5 rounded-full " + d.cls} />)}
                </span>
              </button>
            );
          })}
        </div>
      ))}
      <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-green-500" />Ready</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-500" />In progress</span>
        <span className="flex items-center gap-1.5"><span className={"w-2 h-2 rounded-full " + EVENT_DOT} />Event</span>
        <span className="flex items-center gap-1.5"><span className={"w-2 h-2 rounded-full " + REMINDER_DOT} />Bot reminder</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-tab-off" />Past</span>
      </div>
    </div>
  );
}

function EmptyDay({ day, today }: { day: string; today: string }) {
  const past = day < today;
  const isSunday = fromYmd(day).getDay() === 0;
  return (
    <div className="flex items-center justify-between gap-3 rounded-[20px] border border-line2 bg-raised px-4 py-3">
      <div className="min-w-0">
        <div className="font-medium">{longDay(day)}</div>
        <div className="text-sm text-muted">{past ? "Nothing was planned." : "Nothing planned yet."}</div>
      </div>
      {!past && (
        <Link href={`/itineraries/new?date=${day}`} className="btn btn-primary shrink-0">
          {isSunday ? "Plan it" : "Plan a group"}
        </Link>
      )}
    </div>
  );
}

const PX_PER_MIN = 3; // tile height per minute in the day view

function DayView({ day, today, list, sections, loaded }: {
  day: string; today: string; list: Itinerary[]; sections: Record<string, Section[]>; loaded: boolean;
}) {
  if (!loaded) return <p className="text-sm text-muted py-6 text-center">Loading…</p>;
  if (list.length === 0) return <EmptyDay day={day} today={today} />;
  const past = day < today;
  return (
    <div className="space-y-6">
      {list.map((it) => {
        const secs = sections[it.id];
        const rows = secs ? buildTimeline(it.start_time, secs) : [];
        const start = parseClock(it.start_time);
        const total = (secs ?? []).reduce((a, s) => a + (s.duration_minutes ?? 0), 0);
        return (
          <div key={it.id} className="space-y-3">
            <div className="flex items-start gap-3">
              <span className={"mt-1.5 w-1 self-stretch rounded-full " + tone(it, today)} aria-hidden />
              <div className="flex-1 min-w-0">
                <div className="text-lg font-semibold leading-snug">{it.title}</div>
                <div className="text-sm text-muted">
                  {start !== null && <>{formatClock(start)}{total ? ` – ${formatClock(start + total)}` : ""} · </>}
                  {[it.lesson_title, it.bible_passage].filter(Boolean).join(" · ") || (it.status === "ready" ? "Ready to go" : "Work in progress")}
                </div>
              </div>
            </div>

            {secs === undefined ? (
              <p className="text-sm text-muted pl-4">Loading the plan…</p>
            ) : rows.length === 0 ? (
              <p className="text-sm text-muted pl-4">No sections in this plan yet.</p>
            ) : (
              <ol className="space-y-1.5">
                {rows.map(({ section, startMin }) => {
                  const dur = section.duration_minutes ?? 0;
                  return (
                    <li key={section.id} className="flex gap-3">
                      <span className="w-14 shrink-0 pt-2 text-right text-xs text-muted tabular-nums">
                        {startMin !== null ? formatClock(startMin).replace(" AM", "").replace(" PM", "") : ""}
                      </span>
                      <div className={"flex-1 min-w-0 flex justify-between gap-2 rounded-xl border px-3 py-2 " +
                        (section.completed ? "border-line bg-raised text-muted" : "border-line2 bg-raised2")}
                        style={{ minHeight: Math.max(40, dur * PX_PER_MIN) }}>
                        <span className="font-medium truncate">{section.title}</span>
                        <span className="shrink-0 text-xs text-muted pt-0.5">{dur ? `${dur} min` : ""}</span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}

            <div className="grid grid-cols-2 gap-2">
              <Link href={`/itineraries/${it.id}/edit`} className="btn btn-ghost">Edit</Link>
              {past ? (
                <Link href={`/itineraries/${it.id}/summary`} className="btn btn-ghost">Summary</Link>
              ) : (
                <Link href={`/itineraries/${it.id}/lead`} className="btn btn-primary">Lead</Link>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
