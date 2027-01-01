// When each service of a Sunday runs, and where a phone is against it.
//
// Nobody starts anything: a plan has a date, one or more start times and
// minutes per section, so the clock on the wall says where the group should
// be. Every phone turns its own pages. The only shared facts are the plan and
// which services have been ended (their saved recaps, lib/recap).
//
// A service ends when somebody taps End. If nobody does, it ends by itself:
// shortly before the next one starts, or an hour after its planned end.
//
// PURE: no database, no React. Tested by scripts/test-services.mjs.
import type { Itinerary, Section } from "./types";
import { formatClock, parseClock } from "./dates";

// Local wall-clock values, shared by the new Sunday form and connector.
export const DEFAULT_SUNDAY_TIMES = { start_time: "9:00 AM", more_times: ["11:00 AM"] };

const MIN = 60_000;
const HANDOVER = 15 * MIN; // the next service takes the clock this long before it starts
const OVERRUN = 60 * MIN;  // with nothing after it, a service left running stops this long after its end

type Times = Pick<Itinerary, "start_time"> & { more_times?: string[] | null };
type Planned = Times & Pick<Itinerary, "scheduled_date" | "slot_minutes">;
type Lengths = Pick<Section, "duration_minutes">[];

/** The saved recap rows a service can be told apart by. The last two are missing before v37. */
export type RecapMark = { id: string; created_at: string; service_start?: string | null; ended_at?: string | null };

export type Service = {
  key: string;            // its start as an ISO time: how its recap is filed
  label: string;          // "9:00 AM"
  open: number;           // points from here on are this service's (ms; -Infinity for the first)
  start: number;
  end: number;            // planned end
  auto: number;           // when it ends by itself
  close: number;          // when it ended or will: `auto`, or sooner if somebody ended it
  ended: boolean;         // somebody ended it, or its recap is already in
  recapId: string | null; // its saved recap, once there is one
};

/** Start times in minutes since midnight: earliest first, no repeats. */
export function startMinutes(it: Times): number[] {
  const all = [it.start_time, ...(it.more_times ?? [])].map(parseClock).filter((m): m is number => m !== null);
  return [...new Set(all)].sort((a, b) => a - b);
}

const list = (words: string[]) => (words.length < 3 ? words.join(" and ") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/** "9:00 AM and 11:00 AM", or "" with no start time. */
export const timesLabel = (it: Times) => list(startMinutes(it).map(formatClock));

/** "9:00 AM – 9:45 AM and 11:00 AM – 11:45 AM". */
export const spansLabel = (it: Times, minutes: number) =>
  list(startMinutes(it).map((m) => (minutes ? `${formatClock(m)} – ${formatClock(m + minutes)}` : formatClock(m))));

/**
 * What a leader typed, tidied: "11, 9:00am" → 9:00 AM first, 11:00 AM after.
 * Null when one of them isn't a time.
 */
export function tidyTimes(typed: string[]): { start_time: string | null; more_times: string[] } | null {
  const filled = typed.map((t) => t.trim()).filter(Boolean);
  if (filled.some((t) => parseClock(t) === null)) return null;
  const [first, ...more] = startMinutes({ start_time: null, more_times: filled }).map(formatClock);
  return { start_time: first ?? null, more_times: more };
}

/** Midnight of a YYYY-MM-DD plus some minutes, on this phone's clock (right on clock-change days too). */
function at(date: string, minutes: number): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d, 0, minutes).getTime();
}

/**
 * The services of a plan, first to last. Empty without both a date and a time.
 * endedHere: services ended on this phone whose recap hasn't saved yet (key → ISO time).
 */
export function servicesOf(it: Planned, sections: Lengths, marks: RecapMark[] = [], endedHere: Record<string, string> = {}): Service[] {
  if (!it.scheduled_date) return [];
  const date = it.scheduled_date;
  const starts = startMinutes(it).map((m) => ({ start: at(date, m), label: formatClock(m) }));
  if (!starts.length) return [];
  const length = (sections.reduce((n, s) => n + (s.duration_minutes ?? 0), 0) || it.slot_minutes || 60) * MIN;

  // File each recap under its service. One from before services were kept
  // (or whose time has since been edited) goes by when it was saved.
  const mine = new Map<number, { mark: RecapMark; endedAt: number | null }>();
  const newestFirst = [...marks].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const loose: RecapMark[] = [];
  for (const mark of newestFirst) {
    const i = mark.service_start ? starts.findIndex((s) => s.start === Date.parse(mark.service_start!)) : -1;
    if (i === -1) loose.push(mark);
    else if (!mine.has(i)) mine.set(i, { mark, endedAt: mark.ended_at ? Date.parse(mark.ended_at) : null });
  }
  for (const mark of loose) {
    const saved = Date.parse(mark.ended_at ?? mark.created_at);
    const i = starts.filter((s) => s.start <= saved).length - 1; // the last one that had begun
    if (i === -1 || mine.has(i)) continue; // from before this Sunday, or already filed
    mine.set(i, { mark, endedAt: mark.service_start && !mark.ended_at ? null : saved });
  }

  const out: Service[] = [];
  starts.forEach(({ start, label }, i) => {
    const key = new Date(start).toISOString();
    const next = starts[i + 1]?.start;
    const end = start + length;
    // Handed over 15 minutes before the next one, but not cut short for it
    // when they're close together, and never past the next one's start.
    const auto = Math.min(end + OVERRUN, next === undefined ? Infinity : Math.min(next, Math.max(end, next - HANDOVER)));
    const saved = mine.get(i);
    const endedAt = endedHere[key] ? Date.parse(endedHere[key]) : saved?.endedAt ?? null;
    out.push({
      key, label, start, end, auto,
      open: i === 0 ? -Infinity : out[i - 1].close,
      close: endedAt === null ? auto : Math.min(auto, endedAt),
      ended: endedAt !== null,
      recapId: saved?.mark.id ?? null,
    });
  });
  return out;
}

export type Moment = {
  // none: no date or time on the plan. before: waiting for it to start.
  // over: past its planned end, not ended yet. done: the last one is finished.
  phase: "none" | "before" | "live" | "over" | "done";
  service: Service | null;
  prev: Service | null;
  next: Service | null;
};

/** Which service the clock is on right now. */
export function momentAt(services: Service[], now: number): Moment {
  if (!services.length) return { phase: "none", service: null, prev: null, next: null };
  const i = services.findIndex((s) => now < s.close);
  if (i === -1) return { phase: "done", service: services.at(-1)!, prev: services.at(-2) ?? null, next: null };
  const service = services[i];
  return {
    phase: now < service.start ? "before" : now < service.end ? "live" : "over",
    service, prev: services[i - 1] ?? null, next: services[i + 1] ?? null,
  };
}

/** When section i is planned to begin and end in this service (ms). */
export function sectionSpan(service: Pick<Service, "start">, sections: Lengths, i: number): { start: number; end: number } {
  const before = sections.slice(0, i).reduce((n, s) => n + (s.duration_minutes ?? 0), 0);
  const start = service.start + before * MIN;
  return { start, end: start + (sections[i]?.duration_minutes ?? 0) * MIN };
}

/** How the page on screen compares with the plan. ms: how much time is left, or how far off. */
export function paceAt(moment: Moment, sections: Lengths, i: number, now: number): { kind: "before" | "ahead" | "on" | "behind" | "over"; ms: number } | null {
  const { phase, service } = moment;
  if (!service || phase === "none" || phase === "done") return null;
  if (phase === "before") return { kind: "before", ms: service.start - now };
  if (phase === "over") return { kind: "over", ms: now - service.end };
  const { start, end } = sectionSpan(service, sections, i);
  if (now < start) return { kind: "ahead", ms: start - now };
  if (now < end) return { kind: "on", ms: end - now };
  return { kind: "behind", ms: now - end };
}
