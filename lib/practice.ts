// Practice Sunday: a pretend Sunday a new leader can run end to end (Lead,
// a game, verse check) without anything reaching the database.
//
// It lives at /itineraries/practice/… and is never stored: the Lead page
// builds it from PRACTICE_SUNDAY below. Practice is decided by the address,
// not a switch someone has to remember to turn off: every page under
// /itineraries/practice/ is practice, and no other page is, so leaving
// practice can never make real points or check-ins quietly go unsaved.
//
// The shared write helpers (safeAddPoints, safeInsert, safeUpdate, safeUpsert,
// safeDelete in lib/supabase.ts) do nothing while inPractice(), and so does
// saveGame (lib/gameSave.ts). A page that writes with supabase.from(...)
// directly must check isPracticeId(id) / inPractice() itself.
import type { Itinerary, Section } from "@/lib/types";

export const PRACTICE_ID = "practice";
export const PRACTICE_PATH = `/itineraries/${PRACTICE_ID}`;

/** The Sunday id in the address is the practice one. */
export const isPracticeId = (id: string | null | undefined) => id === PRACTICE_ID;

/** On a practice page right now (anything under /itineraries/practice). */
export function inPractice(): boolean {
  if (typeof window === "undefined") return false;
  const p = window.location.pathname;
  return p === PRACTICE_PATH || p.startsWith(PRACTICE_PATH + "/");
}

/** Where "Try a practice Sunday" goes. */
export const PRACTICE_START = `${PRACTICE_PATH}/lead`;

export const PRACTICE_BANNER = "Practice. Nothing is saved.";

const at = new Date(0).toISOString();

export const PRACTICE_SUNDAY: Itinerary = {
  id: PRACTICE_ID,
  title: "Practice Sunday",
  lesson_title: "The Lost Sheep",
  bible_passage: "Luke 15:1-7",
  memory_verse: "\"Rejoice with me; I have found my lost sheep.\" Luke 15:6",
  scheduled_date: null,
  is_template: false,
  created_at: at,
  start_time: null,
  slot_minutes: 45,
  led_at: null,
  status: "ready",
  deleted_at: null,
};

const section = (i: number, s: Partial<Section> & Pick<Section, "title" | "section_type" | "duration_minutes">): Section => ({
  id: `practice-${i}`, itinerary_id: PRACTICE_ID, position: i, start_time: null,
  instructions: null, script: null, discussion_questions: null, notes: null,
  completed: false, completed_at: null, chosen_game: null, cue_deck_id: null,
  ...s,
});

export const PRACTICE_SECTIONS: Section[] = [
  section(0, { title: "Welcome and hangout", section_type: "free_hangout", duration_minutes: 5,
    instructions: "Say hi to every kid by name. Swipe up to look ahead. Tap Complete section when everyone's sitting down." }),
  section(1, { title: "Memory verse", section_type: "memory_verse", duration_minutes: 4,
    script: "Let's say this week's verse together, twice. Then try it with your eyes closed." }),
  section(2, { title: "Bible reading", section_type: "bible_reading", duration_minutes: 8,
    discussion_questions: "Why would a shepherd leave 99 sheep for one?\nWho is the one sheep in the story?" }),
  section(3, { title: "Four Corners", section_type: "group_game", duration_minutes: 12, chosen_game: "four_corners",
    instructions: "Tap Play to open the game. Points in practice don't count." }),
  section(4, { title: "Memory verse check", section_type: "memory_verse_check", duration_minutes: 5,
    instructions: "Tap Open verse check to see how kids say the verse for team points." }),
  section(5, { title: "Prayer", section_type: "prayer", duration_minutes: 4,
    script: "Ask for one prayer request, then pray to close." }),
];
