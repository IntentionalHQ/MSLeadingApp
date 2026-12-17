"use client";
// Add or change a calendar event: when it is, how it repeats (forever, or
// until a date), and when the CHC Lead bot reminds everyone in Chat.
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { fromYmd } from "@/lib/calendar";
import {
  REMINDER_CHOICES, WEEKDAY_NAMES, isLastOfMonth, repeatText, weekOfMonth,
  type CalEvent, type Freq,
} from "@/lib/events";
import Confirm from "@/components/Confirm";
import PageHeader from "@/components/PageHeader";

export type EventDraft = Omit<CalEvent, "id"> & { id?: string };

export function blankEvent(date: string): EventDraft {
  return {
    title: "", notes: "", start_date: date, start_time: "11:00", duration_minutes: 60,
    freq: "none", repeat_every: 1, weekdays: [fromYmd(date).getDay()], month_mode: "day", nth: null,
    until: null, remind_minutes: [1440],
  };
}

const ORD = ["", "first", "second", "third", "fourth", "fifth"];
const UNIT: Record<Freq, string> = { none: "", daily: "day", weekly: "week", monthly: "month", yearly: "year" };

// "Monthly on" choices for the chosen start date, like a phone calendar:
// "Day 27", "The fourth Sunday", and "The last Sunday" when it is the last.
function monthChoices(date: string): { key: string; label: string; mode: "day" | "nth"; nth: number | null }[] {
  const d = fromYmd(date);
  const wd = WEEKDAY_NAMES[d.getDay()];
  const out: { key: string; label: string; mode: "day" | "nth"; nth: number | null }[] = [
    { key: "day", label: `Day ${d.getDate()} of the month`, mode: "day", nth: null },
  ];
  if (weekOfMonth(d) <= 4) out.push({ key: `nth${weekOfMonth(d)}`, label: `The ${ORD[weekOfMonth(d)]} ${wd}`, mode: "nth", nth: weekOfMonth(d) });
  if (isLastOfMonth(d)) out.push({ key: "last", label: `The last ${wd}`, mode: "nth", nth: -1 });
  return out;
}

export default function EventForm({ initial }: { initial: EventDraft }) {
  const router = useRouter();
  const [e, setE] = useState<EventDraft>(initial);
  const [allDay, setAllDay] = useState(initial.start_time === null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (patch: Partial<EventDraft>) => setE((x) => ({ ...x, ...patch }));

  const months = useMemo(() => monthChoices(e.start_date), [e.start_date]);
  const monthKey = e.month_mode === "day" ? "day" : e.nth === -1 ? "last" : `nth${e.nth}`;
  // If the date changes and the old monthly choice no longer fits, fall back to "Day N".
  const monthOk = months.some((m) => m.key === monthKey);

  const draft: CalEvent = {
    ...e, id: e.id ?? "draft",
    start_time: allDay ? null : e.start_time,
    month_mode: monthOk ? e.month_mode : "day",
    nth: monthOk ? e.nth : null,
  };

  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    if (!e.title.trim()) { setError("Give it a name."); return; }
    if (e.freq === "weekly" && e.weekdays.length === 0) { setError("Pick at least one day of the week."); return; }
    if (e.until && e.until < e.start_date) { setError("The end date is before the first date."); return; }
    setBusy(true);
    setError("");
    const row = {
      title: e.title.trim(), notes: e.notes.trim(), start_date: e.start_date,
      start_time: allDay ? null : (e.start_time || "11:00").slice(0, 5),
      duration_minutes: allDay ? null : e.duration_minutes,
      freq: e.freq, repeat_every: Math.min(99, Math.max(1, e.repeat_every || 1)),
      weekdays: e.freq === "weekly" ? e.weekdays : [],
      month_mode: draft.month_mode, nth: draft.month_mode === "nth" ? draft.nth : null,
      until: e.freq === "none" ? null : e.until,
      remind_minutes: e.remind_minutes,
      updated_at: new Date().toISOString(),
    };
    const { error } = e.id
      ? await supabase.from("events").update(row).eq("id", e.id)
      : await supabase.from("events").insert(row);
    setBusy(false);
    if (error) { setError("Couldn't save. Check your connection and try again."); return; }
    router.push("/");
  }

  async function remove() {
    if (!e.id) return;
    const { error } = await supabase.from("events").delete().eq("id", e.id);
    if (error) { setError("Couldn't delete. Check your connection and try again."); return; }
    router.push("/");
  }

  const chip = (on: boolean) =>
    "min-h-[44px] px-3.5 rounded-full border text-sm font-medium transition-colors " +
    (on ? "bg-cream text-ink border-cream" : "bg-raised2 text-cream border-line3");

  return (
    <form onSubmit={save} className="space-y-5">
      <PageHeader title={e.id ? "Edit event" : "New event"} backHref="/" backLabel="Today" />

      <div className="card p-4 space-y-4">
        <div>
          <label htmlFor="ev-title">Name</label>
          <input id="ev-title" value={e.title} maxLength={120} autoFocus={!e.id}
            onChange={(x) => set({ title: x.target.value })} placeholder="Leaders meeting, Game night…" />
        </div>
        <div>
          <label htmlFor="ev-date">{e.freq === "none" ? "Date" : "First date"}</label>
          <input id="ev-date" type="date" value={e.start_date} required
            onChange={(x) => x.target.value && set({ start_date: x.target.value, weekdays: e.freq === "weekly" ? e.weekdays : [fromYmd(x.target.value).getDay()] })} />
        </div>
        <label className="flex items-center justify-between gap-3 min-h-[44px] !text-cream !text-base !mb-0">
          All day
          <input type="checkbox" checked={allDay} onChange={(x) => setAllDay(x.target.checked)} className="!w-6 !min-h-0 h-6 accent-[#F6F4EE]" />
        </label>
        {!allDay && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ev-time">Starts</label>
              <input id="ev-time" type="time" value={(e.start_time ?? "11:00").slice(0, 5)} onChange={(x) => set({ start_time: x.target.value })} />
            </div>
            <div>
              <label htmlFor="ev-dur">Length (min)</label>
              <input id="ev-dur" type="number" inputMode="numeric" min={1} max={1440} value={e.duration_minutes ?? ""}
                onChange={(x) => set({ duration_minutes: x.target.value ? Math.min(1440, Math.max(1, Number(x.target.value))) : null })} />
            </div>
          </div>
        )}
      </div>

      <div className="card p-4 space-y-4">
        <div>
          <label htmlFor="ev-repeat">Repeats</label>
          <select id="ev-repeat" value={e.freq} onChange={(x) => set({ freq: x.target.value as Freq })}>
            <option value="none">Doesn&apos;t repeat</option>
            <option value="daily">Every day</option>
            <option value="weekly">Every week</option>
            <option value="monthly">Every month</option>
            <option value="yearly">Every year</option>
          </select>
        </div>

        {e.freq !== "none" && (
          <>
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted">Every</span>
              <input type="number" inputMode="numeric" min={1} max={99} value={e.repeat_every} aria-label="Repeat every"
                onChange={(x) => set({ repeat_every: Math.min(99, Math.max(1, Number(x.target.value) || 1)) })} className="!w-20 text-center" />
              <span className="text-sm text-muted">{UNIT[e.freq]}{e.repeat_every === 1 ? "" : "s"}</span>
            </div>

            {e.freq === "weekly" && (
              <div>
                <span className="block text-[13px] text-muted mb-1.5">On</span>
                <div className="grid grid-cols-7 gap-1">
                  {WEEKDAY_NAMES.map((name, i) => {
                    const on = e.weekdays.includes(i);
                    return (
                      <button key={name} type="button" aria-pressed={on} aria-label={name}
                        onClick={() => set({ weekdays: on ? e.weekdays.filter((d) => d !== i) : [...e.weekdays, i].sort() })}
                        className={chip(on) + " !px-0"}>
                        {name[0]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {e.freq === "monthly" && (
              <div className="space-y-2">
                <span className="block text-[13px] text-muted">On</span>
                {months.map((m) => (
                  <button key={m.key} type="button" aria-pressed={(monthOk ? monthKey : "day") === m.key}
                    onClick={() => set({ month_mode: m.mode, nth: m.nth })}
                    className={chip((monthOk ? monthKey : "day") === m.key) + " w-full text-left"}>
                    {m.label}
                  </button>
                ))}
                <p className="text-xs text-muted">For a different week, like the last Sunday, set the first date to that day.</p>
              </div>
            )}

            <div>
              <span className="block text-[13px] text-muted mb-1.5">Ends</span>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={chip(!e.until)} onClick={() => set({ until: null })}>Never</button>
                <button type="button" className={chip(!!e.until)} onClick={() => set({ until: e.until ?? e.start_date })}>On a date</button>
              </div>
              {e.until && (
                <input type="date" className="mt-2" value={e.until} aria-label="Ends on" onChange={(x) => set({ until: x.target.value || null })} />
              )}
            </div>
          </>
        )}
        <p className="text-sm text-cream">{repeatText(draft)}</p>
      </div>

      <div className="card p-4 space-y-3">
        <div>
          <div className="font-medium">Remind everyone in Chat</div>
          <p className="text-sm text-muted">The CHC Lead bot posts a reminder in the group chat.{allDay ? " All-day events count from 8:00 AM." : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {REMINDER_CHOICES.map((c) => {
            const on = e.remind_minutes.includes(c.minutes);
            return (
              <button key={c.minutes} type="button" aria-pressed={on} className={chip(on)}
                onClick={() => set({ remind_minutes: on ? e.remind_minutes.filter((m) => m !== c.minutes) : [...e.remind_minutes, c.minutes].sort((a, b) => a - b) })}>
                {c.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="card p-4">
        <label htmlFor="ev-notes">Notes (go in the reminder too)</label>
        <textarea id="ev-notes" rows={3} maxLength={1000} value={e.notes} onChange={(x) => set({ notes: x.target.value })} placeholder="Where, what to bring…" />
      </div>

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary flex-1" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        <Link href="/" className="btn btn-ghost">Cancel</Link>
        {e.id && <Confirm label="Delete" confirmLabel="Delete every time" onConfirm={remove} />}
      </div>
    </form>
  );
}
