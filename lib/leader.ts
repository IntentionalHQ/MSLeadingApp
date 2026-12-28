// Leader tools (v29): kid care notes and prayer requests.
// Tables and their rules are in supabase/v29_leader_tools.sql.

export type StudentCare = {
  student_id: string;
  birth_month: number | null;    // 1–12; never a year
  birth_day: number | null;      // 1–31
  allergies: string;
  notes: string;
  updated_at: string;
};

export type PrayerRequest = {
  id: string;
  body: string;
  about: string;
  created_by: string | null;
  author_name: string;
  created_at: string;
  answered_at: string | null;
  answer_note: string;
};

// A missing table (v29 not run yet).
export const notSetUp = (code?: string) => code === "PGRST205" || code === "42P01";

export const SETUP_NOTE = "supabase/v29_leader_tools.sql";

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];

const DAY = 86400000;
const at = (d: string) => Date.parse(d + "T00:00:00");

export function addDays(date: string, n: number): string {
  const d = new Date(at(date));
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
}

// "2026-12-20" → "Sun, Dec 20"
export function niceDate(d: string, weekday = true): string {
  return new Date(at(d)).toLocaleDateString([], { ...(weekday ? { weekday: "short" } : {}), month: "short", day: "numeric" });
}

// "Dec 20" from a month and day.
export const birthdayLabel = (m: number, d: number) =>
  new Date(2000, m - 1, d).toLocaleDateString([], { month: "short", day: "numeric" });

// Days from `today` until the next birthday (0 = today). Feb 29 counts as
// Feb 28 in other years.
export function daysToBirthday(c: Pick<StudentCare, "birth_month" | "birth_day">, today: string): number | null {
  if (!c.birth_month || !c.birth_day) return null;
  const t = new Date(at(today));
  for (const y of [t.getFullYear(), t.getFullYear() + 1]) {
    let day = c.birth_day;
    const last = new Date(y, c.birth_month, 0).getDate();
    if (day > last) day = last;
    const b = new Date(y, c.birth_month - 1, day);
    const diff = Math.round((b.getTime() - t.getTime()) / DAY);
    if (diff >= 0) return diff;
  }
  return null;
}

// Birthdays in the coming week, Sunday to Saturday around `today`: anything
// from the most recent Sunday (inclusive) to 6 days after `today`. A
// birthday earlier this week still gets its shout-out on Sunday.
export function birthdayThisWeek(c: Pick<StudentCare, "birth_month" | "birth_day">, today: string): boolean {
  const ahead = daysToBirthday(c, today);
  if (ahead !== null && ahead <= 6) return true;
  const sinceSunday = new Date(at(today)).getDay(); // 0 on Sunday
  for (let back = 1; back <= sinceSunday; back++) if (daysToBirthday(c, addDays(today, -back)) === 0) return true;
  return false;
}

// "3 days ago", "Oct 4"
export function ago(iso: string): string {
  const days = Math.floor((Date.now() - Date.parse(iso)) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
}
