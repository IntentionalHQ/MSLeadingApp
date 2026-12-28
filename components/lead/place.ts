// The page this phone is on in Lead, so popping into a game or the cue cards
// and back lands where you were. This phone only: it moves nobody else.
//
// Kept per service, and apart for looking ahead before it starts, so opening
// the plan fresh for the next service begins on page one.
const HOUR = 60 * 60_000;
const placeKey = (id: string) => `msl-lead-page:${id}`;

export function readPlace(id: string, during: string): number {
  try {
    const p = JSON.parse(localStorage.getItem(placeKey(id)) ?? "null") as { during: string; page: number; until: number } | null;
    return p && p.during === during && Date.now() < p.until ? p.page : 0;
  } catch { return 0; }
}
export function savePlace(id: string, during: string, page: number, forMs = 6 * HOUR) {
  try { localStorage.setItem(placeKey(id), JSON.stringify({ during, page, until: Date.now() + forMs })); } catch { /* storage blocked: fine */ }
}

// Practice Sunday has no real times: its clock starts when it's opened.
const PRACTICE = "msl-practice-run";
export type PracticeRun = { start: number; ended: number | null };
export function practiceRun(fresh = false): PracticeRun {
  try {
    const p = JSON.parse(sessionStorage.getItem(PRACTICE) ?? "null") as PracticeRun | null;
    if (!fresh && p && Date.now() - p.start < 2 * HOUR) return p;
  } catch { /* start a new one */ }
  return savePractice({ start: Date.now(), ended: null });
}
export function savePractice(run: PracticeRun): PracticeRun {
  try { sessionStorage.setItem(PRACTICE, JSON.stringify(run)); } catch { /* storage blocked: fine */ }
  return run;
}
