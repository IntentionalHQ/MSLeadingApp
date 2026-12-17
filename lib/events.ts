// Calendar events that can repeat forever. The repeat rules here must match
// event_on() in supabase/v24_events_reminders.sql, which the reminder bot uses.
import { addDays, fromYmd, ymd } from "@/lib/calendar";
import { formatClock, parseClock } from "@/lib/dates";

export type Freq = "none" | "daily" | "weekly" | "monthly" | "yearly";

export type CalEvent = {
  id: string;
  title: string;
  notes: string;
  start_date: string;          // YYYY-MM-DD, the first time it happens
  start_time: string | null;   // "HH:MM:SS" from the database; null = all day
  duration_minutes: number | null;
  freq: Freq;
  repeat_every: number;        // every N days / weeks / months / years
  weekdays: number[];          // weekly: 0 = Sunday ... 6 = Saturday
  month_mode: "day" | "nth";   // monthly: same date, or the nth weekday
  nth: number | null;          // 1-5, or -1 = last
  until: string | null;        // null = forever
  remind_minutes: number[];    // minutes before the start; 0 = at the start
};

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ORDINAL: Record<number, string> = { 1: "first", 2: "second", 3: "third", 4: "fourth", 5: "fifth", [-1]: "last" };

/** Which week of the month a date falls in: 1-5. */
export const weekOfMonth = (d: Date) => Math.floor((d.getDate() - 1) / 7) + 1;
/** True when no later same weekday exists in the month ("last Sunday"). */
export const isLastOfMonth = (d: Date) => addDays(d, 7).getMonth() !== d.getMonth();

const dayIndex = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Does the event happen on this day (YYYY-MM-DD)? */
export function occursOn(e: CalEvent, day: string): boolean {
  if (day < e.start_date || (e.until && day > e.until)) return false;
  const d = fromYmd(day);
  const s = fromYmd(e.start_date);
  const every = Math.max(1, e.repeat_every || 1);
  switch (e.freq) {
    case "none":
      return day === e.start_date;
    case "daily":
      return mod(dayIndex(d) - dayIndex(s), every) === 0;
    case "weekly": {
      const days = e.weekdays.length ? e.weekdays : [s.getDay()];
      if (!days.includes(d.getDay())) return false;
      const weeks = (dayIndex(d) - d.getDay() - (dayIndex(s) - s.getDay())) / 7;
      return mod(weeks, every) === 0;
    }
    case "monthly": {
      const months = (d.getFullYear() - s.getFullYear()) * 12 + d.getMonth() - s.getMonth();
      if (mod(months, every) !== 0) return false;
      if (e.month_mode === "day") return d.getDate() === s.getDate();
      if (d.getDay() !== s.getDay()) return false;
      if (e.nth === -1) return isLastOfMonth(d);
      return weekOfMonth(d) === (e.nth ?? weekOfMonth(s));
    }
    case "yearly":
      return d.getMonth() === s.getMonth() && d.getDate() === s.getDate() && mod(d.getFullYear() - s.getFullYear(), every) === 0;
  }
  return false;
}

/** Every day from `from` to `to` (inclusive) the event happens on. */
export function occurrences(e: CalEvent, from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = fromYmd(from < e.start_date ? e.start_date : from); ymd(d) <= to; d = addDays(d, 1)) {
    const key = ymd(d);
    if (e.until && key > e.until) break;
    if (occursOn(e, key)) out.push(key);
  }
  return out;
}

/** "HH:MM:SS" → minutes since midnight, or null for all day. */
export const eventStart = (e: Pick<CalEvent, "start_time">) => (e.start_time ? parseClock(e.start_time.slice(0, 5)) : null);

/** "11:00 AM – 12:00 PM", "11:00 AM" or "All day". */
export function timeText(e: CalEvent): string {
  const s = eventStart(e);
  if (s === null) return "All day";
  return e.duration_minutes ? `${formatClock(s)} – ${formatClock(s + e.duration_minutes)}` : formatClock(s);
}

const plural = (n: number, word: string) => (n === 1 ? word : `${n} ${word}s`);

/** "Last Sunday of every month", "Every 3 weeks on Sunday", "Once". */
export function repeatText(e: CalEvent): string {
  const s = fromYmd(e.start_date);
  const every = Math.max(1, e.repeat_every || 1);
  let text: string;
  switch (e.freq) {
    case "none": return "Doesn't repeat";
    case "daily": text = every === 1 ? "Every day" : `Every ${every} days`; break;
    case "weekly": {
      const days = (e.weekdays.length ? e.weekdays : [s.getDay()]).slice().sort();
      const names = days.length === 7 ? "every day" : days.map((d) => WEEKDAY_NAMES[d]).join(", ");
      text = every === 1 ? `Every week on ${names}` : `Every ${every} weeks on ${names}`;
      break;
    }
    case "monthly": {
      const which = e.month_mode === "day"
        ? `Day ${s.getDate()}`
        : `The ${ORDINAL[e.nth ?? weekOfMonth(s)]} ${WEEKDAY_NAMES[s.getDay()]}`;
      text = `${which} of every ${every === 1 ? "month" : plural(every, "month")}`;
      break;
    }
    case "yearly": {
      const date = s.toLocaleDateString([], { month: "long", day: "numeric" });
      text = every === 1 ? `Every year on ${date}` : `Every ${every} years on ${date}`;
      break;
    }
  }
  return e.until ? `${text}, until ${fromYmd(e.until).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}` : text;
}

export const REMINDER_CHOICES: { minutes: number; label: string }[] = [
  { minutes: 0, label: "At the start" },
  { minutes: 15, label: "15 min before" },
  { minutes: 60, label: "1 hour before" },
  { minutes: 1440, label: "1 day before" },
  { minutes: 10080, label: "1 week before" },
];

/** "Chat reminder 1 day before" etc. */
export function reminderText(e: CalEvent): string {
  if (!e.remind_minutes.length) return "";
  const labels = REMINDER_CHOICES.filter((c) => e.remind_minutes.includes(c.minutes)).map((c) => c.label.toLowerCase());
  return `Chat reminder ${labels.join(", ")}`;
}
