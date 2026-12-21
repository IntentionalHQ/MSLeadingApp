// Checks and cleans what ChatGPT sends to the lesson plan tools. PURE (no
// imports) so scripts/test-mcp.mjs can test it directly. The section list and
// defaults mirror lib/types.ts; the test fails if they drift apart.

export const SECTION_TYPES = [
  "free_hangout", "rules", "memory_verse", "memory_verse_check", "bible_reading",
  "devotional", "cue_cards", "discussion", "prayer", "group_game", "score_recording", "custom",
] as const;
export type McpSectionType = (typeof SECTION_TYPES)[number];

export const SECTION_DEFAULTS: Record<McpSectionType, { title: string; duration: number }> = {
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

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

const MAX_TITLE = 120;
const MAX_TEXT = 4000;
const MAX_SECTIONS = 30;

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** "10:30 AM" style times only, the same shapes the app accepts. */
export function validClock(s: string): boolean {
  const m = s.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap]m?)?$/i);
  if (!m) return false;
  const h = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  return h <= 23 && min <= 59;
}

export function validDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

export function validUuid(s: unknown): s is string {
  return typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}

function text(raw: Record<string, unknown>, key: string, max: number): Parsed<string | null | undefined> {
  if (!(key in raw)) return { ok: true, value: undefined };
  const v = raw[key];
  if (v === null) return { ok: true, value: null };
  if (typeof v !== "string") return fail(`${key} must be text.`);
  const t = v.trim();
  if (t.length > max) return fail(`${key} is too long (max ${max} characters).`);
  return { ok: true, value: t === "" ? null : t };
}

export type PlanFields = {
  title?: string;
  lesson_title?: string | null;
  bible_passage?: string | null;
  memory_verse?: string | null;
  scheduled_date?: string | null;
  start_time?: string | null;
  slot_minutes?: number | null;
};

// `refuseRef` is the Bible wall's reference check, passed in so this file
// stays import-free.
export function parsePlanFields(
  raw: unknown,
  refuseRef: (field: "bible_passage" | "memory_verse", v: string | null | undefined) => string | null,
  opts: { titleRequired: boolean }
): Parsed<PlanFields> {
  if (!isObj(raw)) return fail("Expected an object.");
  const out: PlanFields = {};

  const title = text(raw, "title", MAX_TITLE);
  if (!title.ok) return title;
  if (title.value === null) return fail("title can't be empty.");
  if (title.value === undefined) { if (opts.titleRequired) return fail("title is required."); }
  else out.title = title.value;

  for (const key of ["lesson_title", "bible_passage", "memory_verse"] as const) {
    const t = text(raw, key, key === "lesson_title" ? MAX_TITLE : 200);
    if (!t.ok) return t;
    if (t.value === undefined) continue;
    if (key !== "lesson_title") {
      const why = refuseRef(key, t.value);
      if (why) return fail(why);
    }
    out[key] = t.value;
  }

  if ("scheduled_date" in raw) {
    const v = raw.scheduled_date;
    if (v === null || v === "") out.scheduled_date = null;
    else if (typeof v === "string" && validDate(v.trim())) out.scheduled_date = v.trim();
    else return fail("scheduled_date must be a real date like 2026-12-27.");
  }
  if ("start_time" in raw) {
    const v = raw.start_time;
    if (v === null || v === "") out.start_time = null;
    else if (typeof v === "string" && validClock(v)) out.start_time = v.trim();
    else return fail('start_time must look like "10:30 AM".');
  }
  if ("slot_minutes" in raw) {
    const v = raw.slot_minutes;
    if (v === null) out.slot_minutes = null;
    else if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 300) out.slot_minutes = v;
    else return fail("slot_minutes must be a whole number from 1 to 300.");
  }
  return { ok: true, value: out };
}

export type SectionFields = {
  title?: string;
  section_type?: McpSectionType;
  duration_minutes?: number | null;
  instructions?: string | null;
  script?: string | null;
  discussion_questions?: string | null;
  notes?: string | null;
};

const TEXT_FIELDS = ["instructions", "script", "discussion_questions", "notes"] as const;

// `refuseText` is the Bible wall's text check (see bibleGuard.refuseSectionWrite).
// `effectiveType` lets update_section apply the check to the section's real type.
export function parseSectionFields(
  raw: unknown,
  refuseText: (type: string, field: (typeof TEXT_FIELDS)[number], v: string | null | undefined) => string | null,
  opts: { creating: boolean; existingType?: McpSectionType }
): Parsed<SectionFields> {
  if (!isObj(raw)) return fail("Expected an object for the section.");
  const out: SectionFields = {};

  if ("section_type" in raw) {
    const t = raw.section_type;
    if (typeof t !== "string" || !(SECTION_TYPES as readonly string[]).includes(t))
      return fail(`section_type must be one of: ${SECTION_TYPES.join(", ")}.`);
    out.section_type = t as McpSectionType;
  }
  const type: McpSectionType = out.section_type ?? opts.existingType ?? "custom";

  const title = text(raw, "title", MAX_TITLE);
  if (!title.ok) return title;
  if (title.value === null) return fail("A section's title can't be empty.");
  if (title.value !== undefined) out.title = title.value;
  else if (opts.creating) out.title = SECTION_DEFAULTS[type].title;

  if ("duration_minutes" in raw) {
    const v = raw.duration_minutes;
    if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 240) out.duration_minutes = v;
    else return fail("duration_minutes must be a whole number from 1 to 240.");
  } else if (opts.creating) out.duration_minutes = SECTION_DEFAULTS[type].duration;

  for (const key of TEXT_FIELDS) {
    const t = text(raw, key, MAX_TEXT);
    if (!t.ok) return t;
    if (t.value === undefined) continue;
    const why = refuseText(type, key, t.value);
    if (why) return fail(why);
    out[key] = t.value;
  }
  return { ok: true, value: out };
}

export function parseSectionList(
  raw: unknown,
  refuseText: Parameters<typeof parseSectionFields>[1]
): Parsed<SectionFields[]> {
  if (!Array.isArray(raw)) return fail("sections must be a list.");
  if (raw.length > MAX_SECTIONS) return fail(`A plan can have at most ${MAX_SECTIONS} sections.`);
  const list: SectionFields[] = [];
  for (let i = 0; i < raw.length; i++) {
    const r = parseSectionFields(raw[i], refuseText, { creating: true });
    if (!r.ok) return fail(`Section ${i + 1}: ${r.error}`);
    list.push(r.value);
  }
  return { ok: true, value: list };
}

// ── Clock helpers (same rules as lib/dates.ts, kept here so this file stays import-free) ──
export function parseClockMin(s: string | null | undefined): number | null {
  if (!s) return null;
  const m = s.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap]m?)?$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  const ap = m[3]?.toLowerCase();
  if (h > 23 || min > 59) return null;
  if (ap?.startsWith("p") && h < 12) h += 12;
  if (ap?.startsWith("a") && h === 12) h = 0;
  return h * 60 + min;
}
export function formatClockMin(mins: number): string {
  const total = ((mins % 1440) + 1440) % 1440;
  const h24 = Math.floor(total / 60);
  const m = total % 60;
  return `${h24 % 12 === 0 ? 12 : h24 % 12}:${String(m).padStart(2, "0")} ${h24 >= 12 ? "PM" : "AM"}`;
}
