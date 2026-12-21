// The Bible wall for the ChatGPT connector. PURE: no imports, so it can be
// tested on its own (scripts/test-mcp.mjs).
//
// WHY. BIBLE_RULES.md says the ESV text may never be sent to, read by, or used
// to train any AI, and the NLT may never be used to train one. The connector
// lets ChatGPT read and write lesson plans, so this file makes sure Scripture
// WORDING never travels either way:
//
//   - ChatGPT may name a passage ("John 3:16-18"), never quote it. Tools take
//     and give REFERENCES only.
//   - Plan fields that hold the verse's words (the script of a Memory Verse,
//     Memory Verse Check or Bible Reading section) are never returned to
//     ChatGPT and can't be written by it.
//   - Any other text that looks like pasted Scripture (verse numbers like [1],
//     or a copyright line from the Bible tab) is hidden on the way out and
//     refused on the way in.
//
// The other two layers are elsewhere: nothing under lib/mcp or app/api/mcp may
// import Bible code or read a Bible key (scripts/test-mcp.mjs scans for it), and
// the database guard (supabase/v29_mcp_guard.sql) refuses a connector token on
// every table except the two plan tables.

/** Sections whose `script` is where the verse's words live. */
export const VERSE_TEXT_SECTION_TYPES: readonly string[] = [
  "memory_verse",
  "memory_verse_check",
  "bible_reading",
];

export const HIDDEN_NOTE = "[Hidden from the assistant: Scripture wording stays in the app. Use a reference like John 3:16.]";

// "[1]" / "[12]" verse markers, superscript digits, or a publisher's notice.
const VERSE_MARKER = /\[\d{1,3}\]/g;
const SUPERSCRIPT = /[\u00B9\u00B2\u00B3\u2070\u2074-\u2079]/g;
const PUBLISHER_NOTICE =
  /(English Standard Version|Crossway|New Living Translation|Tyndale House|esv\.org|api\.bible|\(ESV\)|\(NLT\))/i;

// A long quoted passage in text the assistant WRITES is refused: quoting is how memorised
// Scripture would slip in. (Reading is not affected: leaders may quote anything in their own notes.)
const LONG_QUOTE = /["“][^"“”]{60,}["”]/;
export function hasLongQuote(text: string | null | undefined): boolean {
  return !!text && LONG_QUOTE.test(text);
}

/** True when the text looks like Scripture wording pasted from the Bible tab. */
export function looksLikeScriptureText(text: string | null | undefined): boolean {
  if (!text) return false;
  if (PUBLISHER_NOTICE.test(text)) return true;
  const markers = (text.match(VERSE_MARKER) ?? []).length + (text.match(SUPERSCRIPT) ?? []).length;
  return markers >= 2;
}

const MAX_REFERENCE = 80;

/**
 * A reference is a short, single-line citation: "John 3:16-18; Romans 5:8".
 * Anything long, multi-line or Scripture-looking is wording, not a reference.
 */
export function isReferenceOnly(text: string | null | undefined): boolean {
  if (!text) return true;
  const t = text.trim();
  if (t.length > MAX_REFERENCE) return false;
  if (/[\r\n]/.test(t)) return false;
  if (looksLikeScriptureText(t)) return false;
  return true;
}

/** What to show ChatGPT for a plan field that must hold a reference. */
export function referenceForAssistant(text: string | null | undefined): string | null {
  if (text == null || text === "") return null;
  return isReferenceOnly(text) ? text.trim() : HIDDEN_NOTE;
}

/** What to show ChatGPT for a free-text section field. */
export function sectionTextForAssistant(
  sectionType: string,
  field: "instructions" | "script" | "discussion_questions" | "notes",
  text: string | null | undefined
): string | null {
  if (text == null || text === "") return null;
  if (field === "script" && VERSE_TEXT_SECTION_TYPES.includes(sectionType)) return HIDDEN_NOTE;
  return looksLikeScriptureText(text) ? HIDDEN_NOTE : text;
}

/** Why a write is refused, or null when it is fine. */
export function refuseSectionWrite(
  sectionType: string,
  field: "instructions" | "script" | "discussion_questions" | "notes",
  text: string | null | undefined
): string | null {
  if (text == null || text === "") return null;
  if (field === "script" && VERSE_TEXT_SECTION_TYPES.includes(sectionType)) {
    return `The script of a ${sectionType.replace(/_/g, " ")} section holds Scripture wording, which stays out of the assistant's hands. Leave the script empty (the leader adds it in the app) and put the reference in the plan's bible_passage or memory_verse instead.`;
  }
  if (looksLikeScriptureText(text) || hasLongQuote(text)) {
    return `${field} looks like quoted Scripture. Use a reference (like John 3:16) and describe it in your own words instead of quoting.`;
  }
  return null;
}

export function refuseReferenceWrite(field: "bible_passage" | "memory_verse", text: string | null | undefined): string | null {
  if (isReferenceOnly(text)) return null;
  return `${field} must be a short reference like "John 3:16-18" (80 characters or fewer, one line), not the verse's words.`;
}

/** Plain free text (a title, a note, a question): refused if it looks like quoted Scripture. */
export function refuseScriptureLooking(field: string, text: string | null | undefined): string | null {
  if (!text || !(looksLikeScriptureText(text) || hasLongQuote(text))) return null;
  return `${field} looks like quoted Scripture. Use a reference (like John 3:16) and describe it in your own words instead of quoting.`;
}

/** Plain free text on its way out to the assistant. */
export function textForAssistant(text: string | null | undefined): string | null {
  if (text == null || text === "") return null;
  return looksLikeScriptureText(text) ? HIDDEN_NOTE : text;
}
