// Excel plan template: download a workbook a person or an assistant can fill
// in, then upload it back to replace the Sunday's outline. The uploaded file
// is parsed in the browser and never stored anywhere.

import type { CueCard, Itinerary, Section, SectionType } from "./types";
import { SECTION_LABEL } from "./types";
import { GAMES } from "./games";
import * as rules from "./outlineRules";
import { startMinutes, tidyTimes } from "./services";
import { formatClock } from "./dates";
import { appendCueCardSheets, cueCardInstructionRows, cueCardReferenceRows, parseCueCardSheets, type ParsedDeck } from "./cueCardsXlsx";

export type PastOutline = { itinerary: Itinerary; sections: Section[] };

export type ParsedPlan = {
  itinerary: Partial<Pick<Itinerary, "title" | "scheduled_date" | "start_time" | "more_times" | "slot_minutes" | "lesson_title" | "bible_passage" | "memory_verse">>;
  sections: Array<Pick<Section, "title" | "section_type" | "duration_minutes" | "chosen_game" | "instructions" | "script" | "discussion_questions" | "notes">>;
  errors: string[];
  warnings: string[];
  deck: ParsedDeck | null; // cue card sheets, when the workbook has them
};

// ---------------------------------------------------------------------------
// Sheet names and column headers. The parser looks these up by name, so the
// instructions say not to rename them.
// ---------------------------------------------------------------------------
export const SHEET_README = "READ ME FIRST";
export const SHEET_PLAN = "Plan";
export const SHEET_SECTIONS = "Sections";
export const SHEET_REFERENCE = "Reference";
export const SHEET_PAST = "Past 4 Sundays";

const PLAN_KEYS = [
  ["Title", "title"],
  ["Date (YYYY-MM-DD)", "scheduled_date"],
  ["Start time (e.g. 11:00 AM)", "start_time"],
  ["Slot length (minutes)", "slot_minutes"],
  ["Lesson title", "lesson_title"],
  ["Bible passage", "bible_passage"],
  ["Memory verse (full text + reference)", "memory_verse"],
] as const;

const SECTION_HEADERS = [
  "Order", "Type", "Section title", "Minutes", "Game", "Instructions", "Script", "Discussion questions", "Notes",
] as const;

// ---------------------------------------------------------------------------
// The instructions sheet. Plain text, one idea per row, because spreadsheet
// cells don't render markdown.
// ---------------------------------------------------------------------------
function readmeRows(planDate: string): string[][] {
  const L: string[] = [
    "MIDDLE SCHOOL SUNDAY PLAN — READ ME FIRST",
    "",
    "This workbook is both the Sunday plan template and the handoff document for future planning. It holds enough instructions, recent history, and examples that the leader can upload it into a completely new chat (or hand it to a co-leader) and keep planning without explaining the normal process again. The workbook is the memory of the system, not the chat.",
    "",
    "When it is filled in, upload it back into MS Leading (Edit a Sunday, then Excel Template, then Upload completed template) and the app builds the outline from it.",
    "",
    "PURPOSE",
    ...rules.PURPOSE,
    "",
    "WHAT IS IN THIS WORKBOOK",
    "  • Plan = the header for the Sunday: title, date, start time, slot length, lesson, passage, memory verse. Fill column B.",
    "  • Sections = the outline, one row per section in the order they happen. This is the main sheet.",
    "  • Reference = the section types and games the app understands, and what each column is for.",
    "  • Cue Cards + Card Bullets = optional deck of speaking cards for a Cue Cards section (see CUE CARDS SECTION below).",
    "  • Past 4 Sundays = the last four outlines that were actually used, newest first. This is the source of continuity: where the group left off, normal timing, recurring wording, and the leader's teaching style.",
    "",
    "READ BEFORE PLANNING (for an assistant, human or AI)",
    "  1. Read the entire workbook.",
    "  2. Check the Plan sheet.",
    "  3. Check the current Sections sheet. Anything there is the current draft.",
    "  4. Review Past 4 Sundays for where the group left off in Scripture, normal timing, recurring wording, and the leader's style.",
    "  5. Preserve the existing workbook structure.",
    "Do not immediately rebuild or fill the workbook. Plan the lesson with the leader in conversation first.",
    "",
    "WHEN STARTING A NEW CHAT",
    "Open by briefly identifying: where the group left off, the likely next passage, and which sections probably need to change. Do not make the leader re-explain the weekly process unless something in the workbook is unclear. Infer the defaults from the workbook and ask only what you genuinely need.",
    "",
    "DEFAULT WEEKLY STRUCTURE",
    ...rules.WEEKLY_STRUCTURE,
    rules.MEMORY_VERSE_OPTIONAL + " If the leader will choose the game later in the app, put 'Pick during group' in the Game column.",
    "",
    "PLANNING WORKFLOW",
    rules.WORKFLOW_INTRO,
    ...rules.WORKFLOW_STEPS,
    "  7. Fill the workbook only when the leader says to.",
    "While the leader is still brainstorming, keep track of their ideas rather than repeatedly rewriting the spreadsheet.",
    "",
    ...rules.leaderIsTeacher("the workbook", "the file"),
    "",
    "BIBLE READING SECTION",
    rules.BIBLE_READING_TITLE,
    rules.BIBLE_READING_INSTRUCTIONS,
    rules.BIBLE_READING_SCRIPT,
    rules.BIBLE_READING_NO_COMMENTARY,
    "",
    "DEVOTIONAL SECTION (two layers of the same devotional)",
    ...rules.DEVOTIONAL,
    "",
    "DISCUSSION SECTION",
    ...rules.DISCUSSION,
    "",
    "STYLE",
    rules.STYLE,
    "",
    "CONTINUITY BETWEEN WEEKS",
    rules.CONTINUITY,
    "",
    "EDITING THE WORKBOOK",
    "Only after the leader has approved the lesson content. Use this same workbook, same sheet names, same columns, no new sheets, no merged cells or formatting tricks. Update the Plan sheet and the Bible Reading, Devotional, and Discussion rows. Leave recurring sections as they are unless instructed. Leave Memory verse blank if there is none. Make the section minutes add up to the slot length on the Plan sheet. Delete any example rows. Return as .xlsx.",
    "Before returning, check: 1) passage is correct  2) full passage text is in Bible Reading Script  3) Devotional Notes match the approved devotional  4) Devotional Script is plain paragraphs with inline verse markers, no speaker labels or bullets  5) Discussion instructions begin with 'What stood out to you in that?'  6) Say / Mean / Do questions are backups, not the main method  7) recurring sections preserved  8) no unapproved teaching content, and every teaching point, application, analogy, and conclusion traces to something the leader said or approved  9) timing totals correctly  10) structure and sheet names preserved. Then list what changed from the current draft and confirm each item was approved.",
    "",
    "CUE CARDS SECTION (optional)",
    "A Cue Cards section means the leader will preach from a deck of swipeable phone cards instead of (or as well as) the Devotional glance Notes. If the Sections sheet has a Cue Cards row, fill the Cue Cards and Card Bullets sheets; upload creates the deck and links it to that section. If there is no Cue Cards section, leave those two sheets alone (example rows are ignored).",
    ...cueCardInstructionRows(),
    "",
    "VALUES THE APP ACCEPTS (full lists on the Reference sheet)",
    "  • Type must be one of: " + Object.values(SECTION_LABEL).join(", ") + ".",
    "  • Game is only used when Type is 'Group Game'. Use the game name from the Reference sheet, or 'Pick during group'.",
    "  • Minutes is a whole number. Order is 1, 2, 3, ...",
    "  • Date is YYYY-MM-DD. Start time looks like 11:00 AM. If the same plan runs at more than one service, list them all: 9:00 AM, 11:00 AM.",
    "  • Do not rename the sheets, the column A labels on Plan, or the header row on Sections. The upload looks for them by name.",
    "",
    `Generated on ${planDate}. Past 4 Sundays holds the four outlines dated before this plan's date.`,
  ];
  return L.map((s) => [s]);
}

// ---------------------------------------------------------------------------
// Build the workbook bytes.
// ---------------------------------------------------------------------------
export async function buildTemplate(it: Itinerary, sections: Section[], past: PastOutline[], deckCards: CueCard[] = []): Promise<ArrayBuffer> {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();

  // READ ME
  const readme = XLSX.utils.aoa_to_sheet(readmeRows(it.scheduled_date ?? new Date().toLocaleDateString("en-CA")));
  readme["!cols"] = [{ wch: 140 }];
  XLSX.utils.book_append_sheet(wb, readme, SHEET_README);

  // Plan (key / value)
  const planRows: (string | number | null)[][] = [["Field", "Value (fill this column)"]];
  for (const [label, key] of PLAN_KEYS) {
    const v = key === "start_time" ? startMinutes(it).map(formatClock).join(", ") : (it as any)[key];
    planRows.push([label, v == null ? "" : v]);
  }
  const plan = XLSX.utils.aoa_to_sheet(planRows);
  plan["!cols"] = [{ wch: 38 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, plan, SHEET_PLAN);

  // Sections (table). Current sections if any, else two example rows.
  const secRows: (string | number | null)[][] = [[...SECTION_HEADERS]];
  const src = sections.length ? sections : exampleSections();
  src.forEach((s, i) => {
    secRows.push([
      i + 1,
      SECTION_LABEL[s.section_type] ?? s.section_type,
      s.title,
      s.duration_minutes ?? "",
      s.section_type === "group_game" ? gameNameFromId(s.chosen_game) : "",
      s.instructions ?? "",
      s.script ?? "",
      s.discussion_questions ?? "",
      s.notes ?? "",
    ]);
  });
  const secs = XLSX.utils.aoa_to_sheet(secRows);
  secs["!cols"] = [{ wch: 6 }, { wch: 18 }, { wch: 24 }, { wch: 8 }, { wch: 22 }, { wch: 50 }, { wch: 60 }, { wch: 60 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(wb, secs, SHEET_SECTIONS);

  // Cue cards: the linked deck if there is one, else example rows.
  appendCueCardSheets(XLSX, wb, deckCards);

  // Reference
  const ref: (string | null)[][] = [["SECTION TYPES (use the exact name in the Type column)", "When to use it"]];
  const typeHelp: Record<SectionType, string> = {
    free_hangout: "Arrival time. Students settle, snacks, board games. Always first.",
    rules: "Reset expectations and preview the plan. Same script every week.",
    memory_verse: "Introduce this week's verse. The verse text goes on the Plan sheet, not here.",
    memory_verse_check: "Students recite the verse for a team point. Uses the app's check-off screen.",
    bible_reading: "Students read the passage aloud. The full passage text goes in Script. No teaching here.",
    devotional: "The leader teaches. Notes = glance-down bullets with verse markers; Script = the full read-aloud version in plain paragraphs (not script format).",
    cue_cards: "The leader preaches from a deck of swipeable phone cards. Fill the Cue Cards and Card Bullets sheets; upload links the deck to this section.",
    discussion: "Open with 'What stood out to you in that?' Say / Mean / Do questions are the backup.",
    prayer: "Requests and closing prayer.",
    group_game: "A game from the list below. Set the Game column.",
    score_recording: "Announce scores and save the summary. Usually last.",
    custom: "Anything else (announcements, a video, a special activity).",
  };
  for (const [id, label] of Object.entries(SECTION_LABEL)) ref.push([label, typeHelp[id as SectionType]]);
  ref.push([""], ["GAMES (use the exact name in the Game column)", "How it plays"]);
  for (const g of GAMES.filter((g) => g.ready)) ref.push([g.label, g.description]);
  ref.push(["Pick during group", "Leave the choice to the leader on the day."]);
  ref.push([""], ["COLUMN", "What goes in it"]);
  ref.push(["Order", "1, 2, 3 ... in the order the sections happen."]);
  ref.push(["Type", "One of the section types above."]);
  ref.push(["Section title", "What the leader sees as the heading, e.g. 'Mark 3:20-30' or 'Rules and Reset'."]);
  ref.push(["Minutes", "Whole number. Planned length."]);
  ref.push(["Game", "Only for Group Game rows."]);
  ref.push(["Instructions", "What the leader does. Short imperative sentences."]);
  ref.push(["Script", "Exact words to say, in quotes. Bible Reading: the full passage text goes here too."]);
  ref.push(["Discussion questions", "Say / Mean / Do questions with expected answers in [brackets]."]);
  ref.push(["Notes", "Leader-only reminders."]);
  for (const r of cueCardReferenceRows()) ref.push(r);
  const refSheet = XLSX.utils.aoa_to_sheet(ref);
  refSheet["!cols"] = [{ wch: 44 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(wb, refSheet, SHEET_REFERENCE);

  // Past 4 Sundays: flat table, one row per section, newest Sunday first.
  const pastRows: (string | number | null)[][] = [[
    "Sunday date", "Plan title", "Lesson title", "Bible passage", "Memory verse",
    "Order", "Type", "Section title", "Minutes", "Game", "Instructions", "Script", "Discussion questions", "Notes",
  ]];
  if (past.length === 0) pastRows.push(["(no earlier Sundays found)"]);
  for (const p of past) {
    if (p.sections.length === 0) {
      pastRows.push([p.itinerary.scheduled_date ?? "", p.itinerary.title, p.itinerary.lesson_title ?? "", p.itinerary.bible_passage ?? "", p.itinerary.memory_verse ?? ""]);
    }
    p.sections.forEach((s, i) => {
      pastRows.push([
        p.itinerary.scheduled_date ?? "", p.itinerary.title, p.itinerary.lesson_title ?? "", p.itinerary.bible_passage ?? "", p.itinerary.memory_verse ?? "",
        i + 1, SECTION_LABEL[s.section_type] ?? s.section_type, s.title, s.duration_minutes ?? "",
        s.section_type === "group_game" ? gameNameFromId(s.chosen_game) : "",
        s.instructions ?? "", s.script ?? "", s.discussion_questions ?? "", s.notes ?? "",
      ]);
    });
    pastRows.push([""]);
  }
  const pastSheet = XLSX.utils.aoa_to_sheet(pastRows);
  pastSheet["!cols"] = [{ wch: 12 }, { wch: 24 }, { wch: 20 }, { wch: 16 }, { wch: 30 }, { wch: 6 }, { wch: 16 }, { wch: 22 }, { wch: 8 }, { wch: 18 }, { wch: 50 }, { wch: 60 }, { wch: 60 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(wb, pastSheet, SHEET_PAST);

  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

function exampleSections(): Section[] {
  const mk = (section_type: SectionType, title: string, duration_minutes: number, extra: Partial<Section> = {}): Section => ({
    id: "", itinerary_id: "", position: 0, title, section_type, start_time: null, duration_minutes,
    instructions: null, script: null, discussion_questions: null, notes: null, completed: false, chosen_game: null, cue_deck_id: null, completed_at: null, ...extra,
  });
  return [
    mk("free_hangout", "Free Hangout", 15, { instructions: "EXAMPLE ROW — replace. Welcome students as they arrive." }),
    mk("bible_reading", "Mark 4:1-20", 20, { instructions: "EXAMPLE ROW — replace.", script: "MARK 4:1-20\n\n1 Once again Jesus began teaching…", discussion_questions: "Say: …\n[expected answer]\n\nMean: …\n[expected answer]\n\nDo: …\n[expected answer]" }),
    mk("group_game", "Game", 10, { chosen_game: "bible_baseball", instructions: "EXAMPLE ROW — replace." }),
  ];
}

function gameNameFromId(id: string | null): string {
  if (!id || id === "pick_at_time") return "Pick during group";
  return GAMES.find((g) => g.id === id)?.label ?? id;
}

// ---------------------------------------------------------------------------
// Parse an uploaded workbook. Tolerant of case and stray whitespace; strict
// about sheet names and headers so a mangled file fails loudly.
// ---------------------------------------------------------------------------
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

function findSheet(names: string[], wanted: string): string | null {
  const n = norm(wanted);
  return names.find((x) => norm(x) === n) ?? names.find((x) => norm(x).startsWith(n.split(" ")[0])) ?? null;
}

function typeFromCell(v: unknown): SectionType | null {
  const n = norm(v).replace(/[^a-z ]/g, "");
  if (!n) return null;
  for (const [id, label] of Object.entries(SECTION_LABEL)) {
    if (norm(label).replace(/[^a-z ]/g, "") === n || id === n.replace(/ /g, "_")) return id as SectionType;
  }
  // Friendly aliases people reach for.
  const alias: Record<string, SectionType> = {
    hangout: "free_hangout", "free hang out": "free_hangout", arrival: "free_hangout",
    "rules and reset": "rules", "rules reset": "rules", rules: "rules",
    verse: "memory_verse", "memory verse intro": "memory_verse",
    "verse check": "memory_verse_check", "memory verse recite": "memory_verse_check",
    reading: "bible_reading", "bible study": "bible_reading", passage: "bible_reading",
    game: "group_game", games: "group_game",
    "cue cards": "cue_cards", "cue card": "cue_cards", cards: "cue_cards", deck: "cue_cards",
    scores: "score_recording", "score": "score_recording", summary: "score_recording",
    other: "custom", announcement: "custom", announcements: "custom",
  };
  return alias[n] ?? null;
}

function gameFromCell(v: unknown): string | null {
  const n = norm(v);
  if (!n || n.startsWith("pick") || n === "leader picks" || n === "tbd") return "pick_at_time";
  const g = GAMES.find((g) => norm(g.label) === n || g.id === n.replace(/ /g, "_"));
  if (g) return g.id;
  const loose = GAMES.find((g) => norm(g.label).includes(n) || n.includes(norm(g.label)));
  return loose ? loose.id : null;
}

function cellText(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).replace(/\r\n/g, "\n").trim();
  return s ? s : null;
}

export async function parseTemplate(buf: ArrayBuffer): Promise<ParsedPlan> {
  const XLSX = await import("xlsx");
  const errors: string[] = [];
  const warnings: string[] = [];
  const out: ParsedPlan = { itinerary: {}, sections: [], errors, warnings, deck: null };

  let wb;
  try { wb = XLSX.read(buf, { type: "array" }); }
  catch { errors.push("That file could not be read as an Excel workbook."); return out; }

  const planName = findSheet(wb.SheetNames, SHEET_PLAN);
  const secName = findSheet(wb.SheetNames, SHEET_SECTIONS);
  if (!planName) errors.push(`Missing the '${SHEET_PLAN}' sheet.`);
  if (!secName) errors.push(`Missing the '${SHEET_SECTIONS}' sheet.`);
  if (!planName || !secName) return out;

  // Plan sheet: column A label, column B value.
  const planRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[planName], { header: 1, raw: false, defval: "" });
  for (const row of planRows) {
    const label = norm(row[0]);
    const value = row[1];
    const hit = PLAN_KEYS.find(([l]) => norm(l) === label || label.startsWith(norm(l).split(" (")[0]));
    if (!hit) continue;
    const key = hit[1];
    const text = cellText(value);
    if (key === "slot_minutes") {
      const n = text ? parseInt(text, 10) : NaN;
      if (text && Number.isNaN(n)) warnings.push(`Slot length '${text}' is not a number; left unchanged.`);
      else if (text) out.itinerary.slot_minutes = n;
    } else if (key === "scheduled_date") {
      if (text) {
        const m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (m) out.itinerary.scheduled_date = `${m[1]}-${m[2]}-${m[3]}`;
        else {
          const d = new Date(text);
          if (!Number.isNaN(d.getTime())) out.itinerary.scheduled_date = d.toLocaleDateString("en-CA");
          else warnings.push(`Date '${text}' not understood; left unchanged.`);
        }
      }
    } else if (key === "start_time") {
      const times = text ? tidyTimes(text.split(/,|;|&|\band\b/i)) : null;
      if (times?.start_time) Object.assign(out.itinerary, times);
      else if (text) warnings.push(`Start time '${text}' not understood; left unchanged.`);
    } else {
      (out.itinerary as any)[key] = text;
    }
  }

  // Sections sheet: header row then data rows.
  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[secName], { header: 1, raw: false, defval: "" });
  const headerIdx = rows.findIndex((r) => norm(r[0]) === "order" && norm(r[1]) === "type");
  if (headerIdx === -1) { errors.push(`The '${SHEET_SECTIONS}' sheet is missing its header row (Order, Type, Section title, ...).`); return out; }
  const header = rows[headerIdx].map(norm);
  const col = (name: string) => header.indexOf(norm(name));
  const cOrder = col("Order"), cType = col("Type"), cTitle = col("Section title"), cMin = col("Minutes"), cGame = col("Game"),
    cIns = col("Instructions"), cScr = col("Script"), cDisc = col("Discussion questions"), cNotes = col("Notes");
  if ([cType, cTitle, cMin].some((c) => c === -1)) { errors.push("Sections header must include Type, Section title, and Minutes."); return out; }

  type Row = ParsedPlan["sections"][number] & { order: number };
  const parsed: Row[] = [];
  rows.slice(headerIdx + 1).forEach((r, i) => {
    const rowNo = headerIdx + i + 2;
    const allBlank = r.every((c) => !cellText(c));
    if (allBlank) return;
    let type = typeFromCell(r[cType]);
    const title = cellText(r[cTitle]);
    if (!type && !title) return;
    if (!type) { warnings.push(`Row ${rowNo}: Type '${r[cType]}' not recognised; imported as Custom Section.`); type = "custom"; }
    const ins = cellText(cIns >= 0 ? r[cIns] : null);
    if (ins && /^example row/i.test(ins)) { warnings.push(`Row ${rowNo} still looks like an example row; skipped.`); return; }
    const minText = cellText(r[cMin]);
    const minutes = minText ? parseInt(minText, 10) : null;
    if (minText && Number.isNaN(minutes)) warnings.push(`Row ${rowNo}: Minutes '${minText}' is not a number; left blank.`);
    let chosen_game: string | null = null;
    if (type === "group_game") {
      chosen_game = gameFromCell(cGame >= 0 ? r[cGame] : "");
      if (chosen_game === null) { warnings.push(`Row ${rowNo}: game '${r[cGame]}' not recognised; set to 'Pick during group'.`); chosen_game = "pick_at_time"; }
    }
    const orderText = cellText(cOrder >= 0 ? r[cOrder] : null);
    const order = orderText && !Number.isNaN(parseInt(orderText, 10)) ? parseInt(orderText, 10) : parsed.length + 1;
    parsed.push({
      order,
      section_type: type,
      title: title ?? SECTION_LABEL[type],
      duration_minutes: Number.isNaN(minutes as number) ? null : minutes,
      chosen_game,
      instructions: ins,
      script: cellText(cScr >= 0 ? r[cScr] : null),
      discussion_questions: cellText(cDisc >= 0 ? r[cDisc] : null),
      notes: cellText(cNotes >= 0 ? r[cNotes] : null),
    });
  });
  parsed.sort((a, b) => a.order - b.order);
  out.sections = parsed.map(({ order: _o, ...s }) => s);
  if (out.sections.length === 0 && errors.length === 0) errors.push("No sections found on the Sections sheet.");

  // Optional cue card sheets. Their errors block the import like any other.
  out.deck = parseCueCardSheets(XLSX, wb);
  if (out.deck) {
    for (const m of out.deck.errors) errors.push(`Cue cards: ${m}`);
    for (const m of out.deck.warnings) warnings.push(`Cue cards: ${m}`);
  }
  return out;
}
