// Sermon series planning: the book list, tidying typed references, splitting
// a book across weeks, and the week-by-week dates.
//
// Only REFERENCES live here ("Romans 8:1-17"), never Bible text. A reference
// isn't copyrighted, so planning a whole year of passages is fine under the
// ESV and NLT terms. Showing the words is a separate job (BIBLE_RULES.md).
//
// The book names and chapter counts match lib/bible.ts on the Bible branch.

export type SermonSeries = {
  id: string;
  title: string;
  summary: string;
  created_at: string;
  updated_at: string;
};

export type SermonWeek = {
  id: string;
  series_id: string;
  week_date: string; // YYYY-MM-DD
  title: string;
  passage: string;   // a reference only
  big_idea: string;
  speaker: string;
  notes: string;
};

// [display name, chapters, other ways people type it]
const BOOKS: [string, number, string[]][] = [
  ["Genesis", 50, ["gen", "ge", "gn"]], ["Exodus", 40, ["exo", "ex", "exod"]],
  ["Leviticus", 27, ["lev", "le", "lv"]], ["Numbers", 36, ["num", "nu", "nm", "nb"]],
  ["Deuteronomy", 34, ["deut", "deu", "dt", "de"]], ["Joshua", 24, ["josh", "jos", "jsh"]],
  ["Judges", 21, ["judg", "jdg", "jg", "jdgs"]], ["Ruth", 4, ["rut", "ru", "rth"]],
  ["1 Samuel", 31, ["1 sam", "1 sa", "1sam", "1sa", "i samuel", "first samuel"]],
  ["2 Samuel", 24, ["2 sam", "2 sa", "2sam", "2sa", "ii samuel", "second samuel"]],
  ["1 Kings", 22, ["1 kgs", "1 ki", "1kgs", "1ki", "i kings", "first kings"]],
  ["2 Kings", 25, ["2 kgs", "2 ki", "2kgs", "2ki", "ii kings", "second kings"]],
  ["1 Chronicles", 29, ["1 chron", "1 chr", "1 ch", "1chr", "1ch", "i chronicles", "first chronicles"]],
  ["2 Chronicles", 36, ["2 chron", "2 chr", "2 ch", "2chr", "2ch", "ii chronicles", "second chronicles"]],
  ["Ezra", 10, ["ezr"]], ["Nehemiah", 13, ["neh", "ne"]], ["Esther", 10, ["esth", "est", "es"]],
  ["Job", 42, ["jb"]], ["Psalms", 150, ["psalm", "ps", "psa", "pss", "psm"]],
  ["Proverbs", 31, ["prov", "pro", "pr", "prv"]], ["Ecclesiastes", 12, ["eccl", "ecc", "ec", "eccles"]],
  ["Song of Songs", 8, ["song of solomon", "song", "sos", "sng", "canticles"]],
  ["Isaiah", 66, ["isa", "is"]], ["Jeremiah", 52, ["jer", "je", "jr"]], ["Lamentations", 5, ["lam", "la"]],
  ["Ezekiel", 48, ["ezek", "eze", "ezk"]], ["Daniel", 12, ["dan", "da", "dn"]], ["Hosea", 14, ["hos", "ho"]],
  ["Joel", 3, ["jl", "jol"]], ["Amos", 9, ["am", "amo"]], ["Obadiah", 1, ["obad", "ob", "oba"]],
  ["Jonah", 4, ["jon", "jnh"]], ["Micah", 7, ["mic", "mc"]], ["Nahum", 3, ["nah", "na", "nam"]],
  ["Habakkuk", 3, ["hab", "hb"]], ["Zephaniah", 3, ["zeph", "zep", "zp"]], ["Haggai", 2, ["hag", "hg"]],
  ["Zechariah", 14, ["zech", "zec", "zc"]], ["Malachi", 4, ["mal", "ml"]],
  ["Matthew", 28, ["matt", "mat", "mt"]], ["Mark", 16, ["mrk", "mar", "mk", "mr"]], ["Luke", 24, ["luk", "lk"]],
  ["John", 21, ["jhn", "jn", "joh"]], ["Acts", 28, ["act", "ac"]], ["Romans", 16, ["rom", "ro", "rm"]],
  ["1 Corinthians", 16, ["1 cor", "1 co", "1cor", "1co", "i corinthians", "first corinthians"]],
  ["2 Corinthians", 13, ["2 cor", "2 co", "2cor", "2co", "ii corinthians", "second corinthians"]],
  ["Galatians", 6, ["gal", "ga"]], ["Ephesians", 6, ["eph", "ephes"]], ["Philippians", 4, ["phil", "php", "pp"]],
  ["Colossians", 4, ["col"]],
  ["1 Thessalonians", 5, ["1 thess", "1 thes", "1 th", "1thess", "1th", "i thessalonians", "first thessalonians"]],
  ["2 Thessalonians", 3, ["2 thess", "2 thes", "2 th", "2thess", "2th", "ii thessalonians", "second thessalonians"]],
  ["1 Timothy", 6, ["1 tim", "1 ti", "1tim", "1ti", "i timothy", "first timothy"]],
  ["2 Timothy", 4, ["2 tim", "2 ti", "2tim", "2ti", "ii timothy", "second timothy"]],
  ["Titus", 3, ["tit"]], ["Philemon", 1, ["philem", "phm", "pm"]], ["Hebrews", 13, ["heb"]],
  ["James", 5, ["jas", "jm"]],
  ["1 Peter", 5, ["1 pet", "1 pe", "1 pt", "1pet", "1pe", "i peter", "first peter"]],
  ["2 Peter", 3, ["2 pet", "2 pe", "2 pt", "2pet", "2pe", "ii peter", "second peter"]],
  ["1 John", 5, ["1 jn", "1 jhn", "1 jo", "1jn", "1john", "i john", "first john"]],
  ["2 John", 1, ["2 jn", "2 jhn", "2 jo", "2jn", "2john", "ii john", "second john"]],
  ["3 John", 1, ["3 jn", "3 jhn", "3 jo", "3jn", "3john", "iii john", "third john"]],
  ["Jude", 1, ["jud", "jd"]], ["Revelation", 22, ["rev", "re", "revelations", "rv"]],
];

export const BOOK_LIST = BOOKS.map(([name, chapters]) => ({ name, chapters }));

const squash = (s: string) => s.toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
const BY_NAME = new Map<string, { name: string; chapters: number }>();
for (const [name, chapters, alts] of BOOKS)
  for (const n of [name, ...alts]) BY_NAME.set(squash(n), { name, chapters });

// "Psalm 23" for one psalm, "Psalms 1-3" for several.
const bookLabel = (name: string, single: boolean) => (name === "Psalms" && single ? "Psalm" : name);

// "rom 8:1–17; 12:1-2" → { ok, text: "Romans 8:1-17; 12:1-2" }. When it can't
// read the reference it says why and leaves the text as typed.
export function tidyReference(raw: string): { ok: true; text: string } | { ok: false; text: string; why: string } {
  const typed = raw.replace(/[‐-―−]/g, "-").replace(/\s+/g, " ").trim();
  if (!typed) return { ok: true, text: "" };
  const out: string[] = [];
  let book: { name: string; chapters: number } | null = null;
  for (const part of typed.split(/\s*;\s*/).filter(Boolean)) {
    const whole = BY_NAME.get(squash(part));
    if (whole) { // a book on its own: "Jude", "Philippians"
      book = whole;
      out.push(whole.name);
      continue;
    }
    const m = part.match(/^(.*?)\s*(\d+)(?::(\d+))?(?:\s*-\s*(\d+)(?::(\d+))?)?$/);
    if (!m) return { ok: false, text: typed, why: "Couldn't read that. Try a form like “Romans 8:1-17”." };
    const [, name, c1, v1, x, v2] = m;
    const sameBook = !name.trim();
    if (!sameBook) book = BY_NAME.get(squash(name)) ?? null;
    if (!book) return { ok: false, text: typed, why: `“${name.trim() || part}” isn't a book name we know.` };
    const ch = Number(c1);
    const lastCh = v1 && x && v2 ? Number(x) : !v1 && x ? Number(x) : ch;
    if (ch < 1 || ch > book.chapters || lastCh < ch || lastCh > book.chapters)
      return { ok: false, text: typed, why: `${book.name} has ${book.chapters} chapter${book.chapters === 1 ? "" : "s"}.` };
    if (v1 && x && !v2 && Number(x) < Number(v1))
      return { ok: false, text: typed, why: "The verse range runs backwards." };
    const single = lastCh === ch;
    const label = sameBook ? "" : bookLabel(book.name, single) + " ";
    const nums = !v1 ? (x ? `${c1}-${x}` : c1)
      : !x ? `${c1}:${v1}`
      : v2 ? `${c1}:${v1}-${x}:${v2}`
      : `${c1}:${v1}-${x}`;
    out.push(label + nums);
  }
  return { ok: true, text: out.join("; ") };
}

// Even split of a book's chapters across the weeks:
//   Romans 1-16 over 8 weeks → "Romans 1-2", "Romans 3-4", ...
//   Philippians 1-4 over 8 weeks → "Philippians 1", "Philippians 1", "Philippians 2", ...
//     (more weeks than chapters: each week gets the chapter it falls in; narrow
//      them to verses on the series page)
export function splitBook(book: string, from: number, to: number, weeks: number): string[] {
  const n = to - from + 1;
  if (n < 1 || weeks < 1) return [];
  const ref = (a: number, b: number) => `${bookLabel(book, a === b)} ${a === b ? a : `${a}-${b}`}`;
  if (weeks > n) return Array.from({ length: weeks }, (_, i) => ref(from + Math.floor((i * n) / weeks), from + Math.floor((i * n) / weeks)));
  const base = Math.floor(n / weeks), extra = n % weeks;
  const out: string[] = [];
  let ch = from;
  for (let i = 0; i < weeks; i++) {
    const size = base + (i < extra ? 1 : 0);
    out.push(ref(ch, ch + size - 1));
    ch += size;
  }
  return out;
}

// ---- dates (local, never UTC; see lib/dates.ts)

const parse = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
const fmt = (d: Date) => d.toLocaleDateString("en-CA");

export const addDays = (iso: string, days: number) => { const d = parse(iso); d.setDate(d.getDate() + days); return fmt(d); };
export const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);

// The next Sunday on or after a date.
export const sundayOnOrAfter = (iso: string) => addDays(iso, (7 - parse(iso).getDay()) % 7);

export function niceDate(iso: string, opts: { weekday?: boolean } = {}): string {
  const d = parse(iso);
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, {
    weekday: opts.weekday ? "short" : undefined, month: "short", day: "numeric", year: thisYear ? undefined : "numeric",
  });
}

export const dateRange = (weeks: Pick<SermonWeek, "week_date">[]) => {
  if (!weeks.length) return "No weeks yet";
  const first = weeks[0].week_date, last = weeks[weeks.length - 1].week_date;
  const n = `${weeks.length} week${weeks.length === 1 ? "" : "s"}`;
  return first === last ? `${niceDate(first)} · ${n}` : `${niceDate(first)} – ${niceDate(last)} · ${n}`;
};

// Where a series sits relative to today. "now" lasts through the week after
// its last sermon.
export function seriesWhen(weeks: Pick<SermonWeek, "week_date">[], today: string): "now" | "next" | "past" | "empty" {
  if (!weeks.length) return "empty";
  if (weeks[0].week_date > today) return "next";
  if (addDays(weeks[weeks.length - 1].week_date, 6) < today) return "past";
  return "now";
}

// Plain text of a whole series, for pasting into chat or an email.
// References only: no Bible text ever goes out this way.
export function seriesAsText(s: Pick<SermonSeries, "title" | "summary">, weeks: SermonWeek[]): string {
  const lines = [`${s.title} (${dateRange(weeks)})`];
  if (s.summary.trim()) lines.push(s.summary.trim());
  lines.push("");
  weeks.forEach((w, i) => {
    const bits = [`Week ${i + 1}, ${niceDate(w.week_date, { weekday: true })}`, w.title.trim(), w.passage.trim()].filter(Boolean);
    lines.push(bits.join(" · ") + (w.speaker.trim() ? ` (${w.speaker.trim()})` : ""));
    if (w.big_idea.trim()) lines.push(`   ${w.big_idea.trim()}`);
  });
  return lines.join("\n");
}

// A missing-table error before v28 has run.
export const notSetUp = (code?: string) => code === "PGRST205" || code === "42P01";
