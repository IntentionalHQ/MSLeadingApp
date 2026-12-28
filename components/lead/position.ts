// Where the group is in a Sunday, and when each section began.
//
// There is one position: the first section not marked completed. Everything
// before it is completed, and it and everything after are not, so moving is
// just re-marking sections. A section's completed_at is the moment the group
// left it, which is also when the next one began.
//
// Moving back clears completed_at, so the times a section was on screen are
// remembered here for this run (in this tab only). That is how a look back or
// a look ahead leaves the running section's timer alone.
import type { Section } from "@/lib/types";

/** The last time a section was on screen: when it began, when it was left (ms). */
export type Stay = { start: number; left: number };
export type Stays = Record<string, Stay>;

/** Shorter than this on screen, a section was being passed over, not led. */
const GLANCE_MS = 15_000;

/** The section being led; sections.length once they're all done. */
export function positionOf(sections: Section[]): number {
  const i = sections.findIndex((s) => !s.completed);
  return i === -1 ? sections.length : i;
}

/** When section i began: when the one before it was left, never before the group started. */
export function startOf(sections: Section[], i: number, ledMs: number): number {
  const prev = i > 0 ? sections[i - 1]?.completed_at : null;
  return prev ? Math.max(ledMs, Date.parse(prev)) : ledMs;
}

// Going on to a section seen before carries its timer on only if we were gone
// for less time than we'd spent there: then we only looked back. Otherwise the
// earlier visit was a look ahead, and it starts now. Going back to a section
// carries its timer on unless it was only passed over.
function beginsAt(stay: Stay | undefined, forward: boolean, now: number): number {
  if (!stay) return now;
  const there = stay.left - stay.start;
  const carryOn = now - stay.left < there || (!forward && there >= GLANCE_MS);
  return carryOn ? stay.start : now;
}

/**
 * Moves the group to section `to` (sections.length = finished). Returns the
 * new sections, the remembered times, and the sections that need saving.
 */
export function moveTo(sections: Section[], to: number, stays: Stays, ledMs: number, now: number) {
  const from = positionOf(sections);
  const next: Stays = { ...stays };
  const here = sections[from];
  if (here) next[here.id] = { start: Math.min(startOf(sections, from, ledMs), now), left: now };
  const iso = (ms: number) => new Date(ms).toISOString();

  const moved = sections.map((s, i): Section => {
    if (i >= to) return s.completed || s.completed_at ? { ...s, completed: false, completed_at: null } : s;
    const after = sections[i + 1];
    // Newly left sections, going forward: the one after begins now, or carries on.
    if (i >= from) {
      if (after && i + 1 < to && !next[after.id]) next[after.id] = { start: now, left: now }; // jumped over
      return { ...s, completed: true, completed_at: iso(after ? beginsAt(stays[after.id], true, now) : now) };
    }
    // Going back: the section we land on carries on, unless it was never led.
    // With nothing remembered (another phone) the saved time stands.
    if (to < from && i === to - 1 && stays[after.id]) {
      const start = beginsAt(stays[after.id], false, now);
      if (start !== stays[after.id].start) return { ...s, completed_at: iso(start) };
    }
    return s;
  });
  return { sections: moved, stays: next, changed: moved.filter((s, i) => s !== sections[i]) };
}

// ---------------------------------------------------------------------------
// This run, kept for this browser tab only (sessionStorage). Practice Sunday
// lives entirely here. For a real Sunday it holds the remembered times, and
// stands in for the database while this phone's own moves are still waiting
// to be sent (`unsent`), so coming back from a game on bad Wi-Fi doesn't put
// the group back a few sections.
// ---------------------------------------------------------------------------
export type Run = { ledAt: string | null; done: Record<string, string>; stays: Stays; unsent?: boolean };

const runKey = (id: string) => `msl-lead-run:${id}`;

export function readRun(id: string): Run | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(runKey(id)) ?? "null");
    return r && typeof r === "object" ? { ledAt: r.ledAt ?? null, done: r.done ?? {}, stays: r.stays ?? {}, unsent: !!r.unsent } : null;
  } catch { return null; }
}

export function writeRun(id: string, sections: Section[], ledAt: string | null, stays: Stays, unsent: boolean) {
  const done: Record<string, string> = {};
  for (const s of sections) if (s.completed) done[s.id] = s.completed_at ?? "";
  try { sessionStorage.setItem(runKey(id), JSON.stringify({ ledAt, done, stays, unsent } satisfies Run)); } catch { /* storage blocked: fine */ }
}

/** The sections marked the way the run left them. */
export function applyRun(sections: Section[], run: Run): Section[] {
  return sections.map((s) => (s.id in run.done
    ? { ...s, completed: true, completed_at: run.done[s.id] || null }
    : { ...s, completed: false, completed_at: null }));
}
