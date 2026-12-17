export type SectionType =
  | "free_hangout" | "rules" | "memory_verse" | "bible_reading" | "devotional"
  | "discussion" | "prayer" | "memory_verse_check" | "group_game" | "cue_cards"
  | "score_recording" | "custom";

export const SECTION_LABEL: Record<SectionType, string> = {
  free_hangout: "Free Hangout",
  rules: "Rules / Reset",
  memory_verse: "Memory Verse",
  bible_reading: "Bible Reading",
  devotional: "Devotional",
  cue_cards: "Cue Cards",
  discussion: "Discussion",
  prayer: "Prayer",
  memory_verse_check: "Memory Verse Check",
  group_game: "Group Game",
  score_recording: "Score Recording",
  custom: "Custom Section",
};

export const SECTION_ICON: Record<SectionType, string> = {
  free_hangout: "☕", rules: "📏", memory_verse: "📖", bible_reading: "📜", devotional: "🕯️", cue_cards: "🃏", discussion: "💬",
  prayer: "🙏", memory_verse_check: "✅", group_game: "🎮", score_recording: "📝", custom: "▫️",
};

/** Outline status: draft = work in progress, ready = ready to lead. */
export type PlanStatus = "draft" | "ready";

export type Itinerary = {
  id: string;
  title: string;
  lesson_title: string | null;
  bible_passage: string | null;
  memory_verse: string | null;
  scheduled_date: string | null;
  is_template: boolean;
  created_at: string;
  start_time: string | null;
  slot_minutes: number | null;
  led_at: string | null;
  status: PlanStatus | null;
  deleted_at: string | null; // in the trash when set; see lib/trash.ts
};

export type Section = {
  id: string;
  itinerary_id: string;
  position: number;
  title: string;
  section_type: SectionType;
  start_time: string | null;
  duration_minutes: number | null;
  instructions: string | null;
  script: string | null;
  discussion_questions: string | null;
  notes: string | null;
  completed: boolean;
  completed_at: string | null;
  chosen_game: string | null;
  cue_deck_id: string | null;
};

/** Defaults used when a section is inserted from the palette. */
export const SECTION_DEFAULTS: Record<SectionType, { title: string; duration: number }> = {
  free_hangout: { title: "Free Hangout", duration: 8 },
  rules: { title: "Rules / Reset", duration: 4 },
  memory_verse: { title: "Memory Verse", duration: 5 },
  memory_verse_check: { title: "Memory Verse Check", duration: 8 },
  bible_reading: { title: "Bible Reading", duration: 10 },
  devotional: { title: "Devotional", duration: 10 },
  cue_cards: { title: "Cue Cards", duration: 10 },
  discussion: { title: "Discussion", duration: 15 },
  prayer: { title: "Prayer", duration: 5 },
  group_game: { title: "Group Game", duration: 20 },
  score_recording: { title: "Score Recording", duration: 3 },
  custom: { title: "New Section", duration: 5 },
};

/** Order the palette chips are shown in (the natural flow of a Sunday). */
export const SECTION_PALETTE_ORDER: SectionType[] = [
  "free_hangout", "rules", "memory_verse", "memory_verse_check", "bible_reading",
  "devotional", "cue_cards", "discussion", "prayer", "group_game", "score_recording", "custom",
];

/** Which detail fields each type shows in the editor. */
export const SECTION_FIELDS: Record<SectionType, Array<"instructions" | "script" | "discussion_questions" | "notes">> = {
  free_hangout: ["notes"],
  rules: ["script", "notes"],
  memory_verse: ["script", "notes"],
  memory_verse_check: ["instructions", "script", "notes"],
  bible_reading: ["instructions", "script", "discussion_questions", "notes"],
  devotional: ["notes", "script"],
  cue_cards: ["notes"],
  discussion: ["instructions", "discussion_questions", "notes"],
  prayer: ["script", "notes"],
  group_game: ["instructions", "notes"],
  score_recording: ["notes"],
  custom: ["instructions", "script", "discussion_questions", "notes"],
};

export type Contest = {
  id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  weeks: number | null;
  duration_months: number | null;
  status: "active" | "archived";
  snapshot: any;
  created_at: string;
  archived_at: string | null;
};

export type Team = {
  id: string;
  name: string;
  mascot: string | null;
  icon: string | null;
  total_score: number;
};

export type Student = {
  id: string;
  name: string;
  team_id: string | null;
};

export type GamePrompt = {
  id: string;
  text: string;
  category: "person" | "place" | "object" | "story" | "theme" | "other";
  difficulty: "easy" | "medium" | "hard";
  banned_words: string[] | null;
  testament: "OT" | "NT" | null;
  hint: string | null;
  active: boolean;
};

export type PirQuestion = {
  id: string;
  question: string;
  host_answer: string | null;
  accepted_answer: string | null;
  numeric_target: number | null;
  unit: string | null;
  category: string | null;
  background: string | null;
  reference_1: string | null;
  reference_2: string | null;
  fact_type: string | null;
  source_url: string | null;
  active: boolean;
};

export type Question = {
  id: string;
  text: string;
  correct_answer: string;
  difficulty: "single" | "double" | "triple" | "home_run";
  format: "multiple_choice" | "open_answer";
  choices: string[] | null;
  active: boolean;
};

// ---------------------------------------------------------------------------
// Cue cards: a deck of stage-ready speaking cards. Decks are standalone (Cards
// tab) and a Cue Cards section links to one by id. Bullet symbols and highlight
// colours mirror the notes editor in the leader's task-os app; see lib/cueCards.ts.
// ---------------------------------------------------------------------------
export type CueSymbol = "star" | "arrow" | "search" | "hammer" | "bang" | "question" | "quote";
export type CueColor = "" | "yellow" | "green" | "blue" | "pink" | "purple" | "orange";

export type CueBullet = {
  id: string;
  text: string;
  symbols: CueSymbol[];
  color: CueColor;
};

export type CueDeck = {
  id: string;
  title: string;
  passage: string | null;
  subtitle: string | null;
  created_at: string;
  updated_at: string;
  notes: string | null;      // about the whole message; editor Notes tab only
  goal_minutes: number | null; // presenter counts down from this
  section_names: Partial<Record<CueColor, string>>; // name per section colour, e.g. { yellow: "Opening" }
  deleted_at: string | null; // in the trash when set; see lib/trash.ts
};

export type CueCard = {
  id: string;
  deck_id: string;
  position: number;
  title: string;
  scripture_ref: string | null;
  bullets: CueBullet[];
  key_line: string | null;
  transition: string | null;
  notes: string | null;      // in-depth notes for this card; editor Notes tab only, never presented
  notes_stale: boolean;      // card edited since notes were written; editor only
  color: CueColor;           // section colour ("" = none); groups cards visually
};

/** A plain event on the calendar (not a Sunday plan). v24. */
export interface CalendarEvent {
  id: string;
  title: string;
  event_date: string;        // YYYY-MM-DD
  start_time: string | null; // "18:30"
  end_time: string | null;
  location: string | null;
  notes: string | null;
  created_at: string;
}

export type ReminderRepeat = "none" | "daily" | "weekly";

/** A message the bot posts into the group chat at a set time. v24. */
export interface BotReminder {
  id: string;
  body: string;
  send_at: string;           // ISO time of the next post
  repeat: ReminderRepeat;
  tz: string;
  event_id: string | null;
  done: boolean;
  last_sent_at: string | null;
}
