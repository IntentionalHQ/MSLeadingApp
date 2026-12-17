"use client";
// Plain events and bot reminders (v24) for one day of the Today calendar,
// plus the "+ Event" / "+ Bot reminder" buttons and the forms they open.
import { useState } from "react";
import type { BotReminder, CalendarEvent } from "@/lib/types";
import { addDays, fromYmd, niceDay, ymd } from "@/lib/calendar";
import { formatClock, parseClock } from "@/lib/dates";
import EventSheet from "./EventSheet";
import ReminderSheet, { repeatLabel, type ReminderPreset } from "./ReminderSheet";

export const EVENT_DOT = "bg-violet-400";
export const REMINDER_DOT = "bg-teal-400";

export const reminderDay = (r: BotReminder) => ymd(new Date(r.send_at));
const reminderClock = (r: BotReminder) => {
  const d = new Date(r.send_at);
  return formatClock(d.getHours() * 60 + d.getMinutes());
};

/** "6:30 PM – 8:00 PM", "6:30 PM", or "All day" */
function eventTimes(ev: CalendarEvent): string {
  const s = parseClock(ev.start_time);
  const e = parseClock(ev.end_time);
  if (s === null) return "All day";
  return e === null ? formatClock(s) : `${formatClock(s)} – ${formatClock(e)}`;
}

/** A new reminder for a day: 9 AM, or the next whole hour if that's today. */
function blankReminder(day: string, today: string): ReminderPreset {
  if (day > today) return { body: "", day, time: "09:00", eventId: null };
  const soon = new Date(Date.now() + 60 * 60 * 1000);
  return { body: "", day: ymd(soon), time: `${String(soon.getHours()).padStart(2, "0")}:00`, eventId: null };
}

/** A reminder for an event: the day before at 9 AM (or soon, if that's passed). */
function eventReminder(ev: CalendarEvent, today: string): ReminderPreset {
  const s = parseClock(ev.start_time);
  const body = `Reminder: ${ev.title}, ${niceDay(ev.event_date)}${s !== null ? ` at ${formatClock(s)}` : ""}${ev.location ? ` at ${ev.location}` : ""}.`;
  const dayBefore = ymd(addDays(fromYmd(ev.event_date), -1));
  const base = dayBefore > today ? { body: "", day: dayBefore, time: "09:00", eventId: null } : blankReminder(ev.event_date, today);
  return { ...base, body, eventId: ev.id };
}

type Editor =
  | { kind: "event"; event?: CalendarEvent }
  | { kind: "reminder"; preset: ReminderPreset; reminder?: BotReminder };

export default function DayExtras({ day, today, events, reminders, onChanged }: {
  day: string; today: string; events: CalendarEvent[]; reminders: BotReminder[]; onChanged: () => void;
}) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const past = day < today;
  const saved = () => { setEditor(null); onChanged(); };

  return (
    <div className="space-y-3">
      {events.map((ev) => (
        <div key={ev.id} className="rounded-[20px] border border-line2 bg-raised p-4 space-y-3">
          <div className="flex items-start gap-3">
            <span className={"mt-1.5 w-1 self-stretch rounded-full " + (past ? "bg-tab-off" : EVENT_DOT)} aria-hidden />
            <div className="flex-1 min-w-0">
              <div className="text-lg font-semibold leading-snug">{ev.title}</div>
              <div className="text-sm text-muted">{eventTimes(ev)}{ev.location ? ` · ${ev.location}` : ""}</div>
              {ev.notes && <div className="text-sm text-soft whitespace-pre-wrap mt-1">{ev.notes}</div>}
            </div>
          </div>
          <div className={"grid gap-2 " + (past ? "grid-cols-1" : "grid-cols-2")}>
            <button type="button" className="btn btn-ghost" onClick={() => setEditor({ kind: "event", event: ev })}>Edit</button>
            {!past && (
              <button type="button" className="btn btn-ghost" onClick={() => setEditor({ kind: "reminder", preset: eventReminder(ev, today) })}>
                Remind chat
              </button>
            )}
          </div>
        </div>
      ))}

      {reminders.map((r) => (
        <button key={r.id} type="button"
          onClick={() => setEditor({ kind: "reminder", reminder: r, preset: blankReminder(day, today) })}
          className="w-full text-left rounded-[20px] border border-dashed border-line3 bg-raised p-4 space-y-1">
          <div className="text-sm text-muted flex items-center gap-2">
            <span className={"w-2 h-2 rounded-full " + REMINDER_DOT} aria-hidden />
            🤖 Bot reminder · {reminderClock(r)} · {repeatLabel(r.repeat)}
          </div>
          <div className="whitespace-pre-wrap break-words">{r.body}</div>
        </button>
      ))}

      {!past && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => setEditor({ kind: "event" })}>+ Event</button>
          <button type="button" className="btn btn-ghost" onClick={() => setEditor({ kind: "reminder", preset: blankReminder(day, today) })}>
            + Bot reminder
          </button>
        </div>
      )}

      {editor?.kind === "event" && (
        <EventSheet event={editor.event} day={day} onClose={() => setEditor(null)} onSaved={saved} />
      )}
      {editor?.kind === "reminder" && (
        <ReminderSheet reminder={editor.reminder} preset={editor.preset} onClose={() => setEditor(null)} onSaved={saved} />
      )}
    </div>
  );
}
