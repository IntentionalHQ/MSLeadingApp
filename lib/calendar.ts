// Small local-time date helpers for the Calendar page. Dates are handled as
// "YYYY-MM-DD" strings in the phone's own time zone, never UTC.

/** Date -> "YYYY-MM-DD" in local time. */
export function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "YYYY-MM-DD" -> Date at local midnight. */
export function fromYmd(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** First day of the month `n` months away from `d`'s month. */
export function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/** The Sunday on or before `d`. */
export function startOfWeek(d: Date): Date {
  return addDays(d, -d.getDay());
}

/** The Sunday on or after `d`. */
export function nextSunday(d: Date): Date {
  return addDays(d, (7 - d.getDay()) % 7);
}

/** Whole weeks (Sunday to Saturday) that cover `d`'s month. */
export function monthWeeks(d: Date): Date[][] {
  const first = startOfMonth(d);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const weeks: Date[][] = [];
  for (let start = startOfWeek(first); start <= last; start = addDays(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  }
  return weeks;
}

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "Sun, Dec 20" */
export function niceDay(s: string): string {
  return fromYmd(s).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}
