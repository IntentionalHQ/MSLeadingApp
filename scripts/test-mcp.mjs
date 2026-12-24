// Tests for the ChatGPT connector. Run: npm run test:mcp
// Pure rules only (no network, no database): the Bible wall, input checks,
// sign-in decisions, and "nothing under lib/mcp can reach the Bible APIs".
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const bg = await import("../lib/mcp/bibleGuard.ts");
const pi = await import("../lib/mcp/planInput.ts");
const consent = await import("../lib/mcp/oauth-consent.ts");
const oauth = await import("../lib/mcp/oauth.ts");
const types = await import("../lib/types.ts");
const rules = await import("../lib/outlineRules.ts");

const NO_REF = () => null;
const NO_TEXT = () => null;

// ── Bible wall ───────────────────────────────────────────────────────────
test("references pass, wording and long text fail", () => {
  assert.equal(bg.isReferenceOnly("John 3:16-18"), true);
  assert.equal(bg.isReferenceOnly("Romans 5:8; Luke 15:11-32"), true);
  assert.equal(bg.isReferenceOnly("For God so loved the world that he gave his only Son, that whoever believes in him should not perish but have eternal life."), false);
  assert.equal(bg.isReferenceOnly("John 3:16\nJohn 3:17"), false);
  assert.equal(bg.isReferenceOnly("[16] For God so loved [17] the world"), false);
});
test("scripture-looking text and publisher notices are detected", () => {
  assert.equal(bg.looksLikeScriptureText("[1] In the beginning [2] the earth"), true);
  assert.equal(bg.looksLikeScriptureText("Scripture quotations are from the ESV® Bible (The Holy Bible, English Standard Version®), Crossway"), true);
  assert.equal(bg.looksLikeScriptureText("Ask: why did the son leave home?"), false);
  assert.equal(bg.looksLikeScriptureText("Play for 10 minutes [Team A] and [Team B]"), false);
});
test("verse-wording script is hidden on read and refused on write", () => {
  for (const t of ["memory_verse", "memory_verse_check", "bible_reading"]) {
    assert.equal(bg.sectionTextForAssistant(t, "script", "anything the leader typed"), bg.HIDDEN_NOTE);
    assert.ok(bg.refuseSectionWrite(t, "script", "x"));
  }
  assert.equal(bg.sectionTextForAssistant("devotional", "script", "Welcome everyone"), "Welcome everyone");
  assert.equal(bg.refuseSectionWrite("devotional", "script", "Welcome everyone"), null);
  assert.equal(bg.sectionTextForAssistant("devotional", "notes", "[1] a [2] b"), bg.HIDDEN_NOTE);
  assert.ok(bg.refuseSectionWrite("discussion", "notes", "[1] a [2] b"));
  assert.equal(bg.sectionTextForAssistant("memory_verse", "notes", "Say it twice"), "Say it twice");
});
test("plan reference fields mask long text on read", () => {
  assert.equal(bg.referenceForAssistant("John 3:16"), "John 3:16");
  assert.equal(bg.referenceForAssistant("x".repeat(200)), bg.HIDDEN_NOTE);
  assert.equal(bg.referenceForAssistant(null), null);
});

test("publisher tags and long quotations are caught", () => {
  assert.equal(bg.looksLikeScriptureText("Read it (ESV)"), true);
  assert.equal(bg.looksLikeScriptureText("Luke 2 (NLT)"), true);
  const quote = "He said \"" + "and the people of the town gathered together to listen carefully " + "\" to them.";
  assert.equal(bg.hasLongQuote(quote), true);
  assert.ok(bg.refuseSectionWrite("discussion", "notes", quote));
  assert.ok(bg.refuseScriptureLooking("title", quote));
  assert.equal(bg.hasLongQuote("Say \"hello\" to the group"), false);
  assert.equal(bg.refuseSectionWrite("discussion", "notes", "Ask why the son came home"), null);
});

test("outline rules reach the connector and never ask it for Bible text", () => {
  const text = rules.assistantOutlineRules().join("\n");
  assert.match(text, /THE LEADER IS THE TEACHER/);
  assert.match(text, /What stood out to you in that\?/);
  assert.match(text, /Script: leave it empty/);
  assert.doesNotMatch(text, /FULL passage|NLT|ESV|workbook|spreadsheet|Plan sheet/);
  assert.equal(bg.looksLikeScriptureText(text), false);
});

// ── Nothing under the connector may reach Bible code or keys ─────────────
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}
test("the connector never imports Bible code or reads Bible keys", () => {
  const dirs = ["lib/mcp", "app/api/mcp", "app/oauth", "app/.well-known"].map((d) => path.join(root, d));
  const banned = [
    /ESV_API_KEY/, /BIBLE_API_KEY/, /BIBLE_API_NLT_ID/, /api\.esv\.org/i, /api\.bible/i, /api\.nlt\.to/i,
    /from\s+["'][^"']*\/(bible|bibleText|esv|nlt)["']/i, /\/api\/bible/i,
  ];
  const offenders = [];
  for (const d of dirs) for (const f of walk(d)) {
    if (!/\.(ts|tsx|mjs)$/.test(f) || f.endsWith("bibleGuard.ts")) continue; // the guard names the publishers to BLOCK them
    const src = fs.readFileSync(f, "utf8");
    for (const re of banned) if (re.test(src)) offenders.push(`${path.relative(root, f)} matches ${re}`);
  }
  assert.deepEqual(offenders, []);
});

// ── Input checks ─────────────────────────────────────────────────────────
test("section types and defaults match the app's own list", () => {
  assert.deepEqual([...pi.SECTION_TYPES].sort(), Object.keys(types.SECTION_LABEL).sort());
  for (const t of pi.SECTION_TYPES) {
    assert.equal(pi.SECTION_DEFAULTS[t].title, types.SECTION_DEFAULTS[t].title, t);
    assert.equal(pi.SECTION_DEFAULTS[t].duration, types.SECTION_DEFAULTS[t].duration, t);
  }
});
test("plan fields: validation", () => {
  const ok = pi.parsePlanFields({ title: "Sunday Dec 28", scheduled_date: "2026-12-28", start_time: "10:30 AM", slot_minutes: 60, bible_passage: "Luke 2:1-20" }, bg.refuseReferenceWrite, { titleRequired: true });
  assert.equal(ok.ok, true);
  for (const bad of [
    { scheduled_date: "2026-02-31" }, { scheduled_date: "tomorrow" }, { start_time: "25:00" }, { slot_minutes: 0 },
    { slot_minutes: 1.5 }, { title: "" }, { bible_passage: "word ".repeat(40) }, { memory_verse: "[1] a [2] b" },
  ]) {
    const r = pi.parsePlanFields({ title: "x", ...bad }, bg.refuseReferenceWrite, { titleRequired: true });
    assert.equal(r.ok, false, JSON.stringify(bad));
  }
  assert.equal(pi.parsePlanFields({}, NO_REF, { titleRequired: true }).ok, false);
  assert.equal(pi.parsePlanFields({}, NO_REF, { titleRequired: false }).ok, true);
});
test("sections: defaults, bad types, Bible refusal", () => {
  const d = pi.parseSectionFields({ section_type: "prayer" }, bg.refuseSectionWrite, { creating: true });
  assert.deepEqual(d.value, { section_type: "prayer", title: "Prayer", duration_minutes: 5 });
  assert.equal(pi.parseSectionFields({ section_type: "karaoke" }, NO_TEXT, { creating: true }).ok, false);
  assert.equal(pi.parseSectionFields({ section_type: "memory_verse", script: "For God so loved" }, bg.refuseSectionWrite, { creating: true }).ok, false);
  assert.equal(pi.parseSectionFields({ script: "For God so loved" }, bg.refuseSectionWrite, { creating: false, existingType: "bible_reading" }).ok, false);
  assert.equal(pi.parseSectionFields({ duration_minutes: 999 }, NO_TEXT, { creating: true }).ok, false);
  assert.equal(pi.parseSectionList(new Array(31).fill({}), NO_TEXT).ok, false);
});
test("clock math", () => {
  assert.equal(pi.parseClockMin("10:30 AM"), 630);
  assert.equal(pi.formatClockMin(630 + 55), "11:25 AM");
  assert.equal(pi.parseClockMin("nope"), null);
});

// ── Sign-in decisions ────────────────────────────────────────────────────
const ME = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";
test("identity: only an allowed user holding an OAuth grant gets in", () => {
  const claims = { sub: ME, client_id: "c1" };
  assert.equal(oauth.judgeIdentity(ME, claims, [ME], []).ok, true);
  assert.equal(oauth.judgeIdentity(ME, { sub: ME }, [ME], []).reason, "invalid");          // plain app session, no client_id
  assert.equal(oauth.judgeIdentity(ME, { sub: OTHER, client_id: "c1" }, [ME], []).reason, "invalid"); // subject mismatch
  assert.equal(oauth.judgeIdentity(OTHER, { sub: OTHER, client_id: "c1" }, [ME], []).reason, "forbidden"); // not on the list
  assert.equal(oauth.judgeIdentity(ME, claims, [], []).reason, "forbidden");                // empty list = shut
  assert.equal(oauth.judgeIdentity(ME, claims, [ME], ["other-client"]).reason, "forbidden");
  assert.equal(oauth.judgeIdentity(null, claims, [ME], []).reason, "invalid");
});
test("consent: admin only, ChatGPT redirect only", () => {
  const good = "https://chatgpt.com/connector/oauth/abc";
  assert.equal(consent.consentGate({ authorizationId: "a1", isAdmin: true, redirectUri: good }).kind, "ok");
  assert.equal(consent.consentGate({ authorizationId: "a1", isAdmin: false, redirectUri: good }).kind, "not-admin");
  assert.equal(consent.consentGate({ authorizationId: null, isAdmin: true, redirectUri: good }).kind, "missing-id");
  for (const bad of ["http://chatgpt.com/x", "https://evil.com/x", "https://chatgpt.com.evil.com/x", "https://user:pw@chatgpt.com/x", "not a url", ""]) {
    assert.equal(consent.isAllowedRedirectUri(bad), false, bad);
  }
});

// ── Tools and the database guard agree ───────────────────────────────────
test("every table a module touches is open in the guard SQL, and nothing else", () => {
  const stacks = path.join(root, "lib/mcp/stacks");
  const fromModules = new Set();
  for (const f of fs.readdirSync(stacks)) {
    if (["index.ts", "types.ts", "guards.ts"].includes(f)) continue;
    const m = fs.readFileSync(path.join(stacks, f), "utf8").match(/tables:\s*\[([^\]]*)\]/);
    assert.ok(m, `${f} declares tables`);
    for (const t of m[1].match(/"([^"]+)"/g) ?? []) fromModules.add(t.slice(1, -1));
  }
  const sql = fs.readFileSync(path.join(root, "supabase/v29_mcp_guard.sql"), "utf8");
  const open = sql.match(/open_tables text\[\] := array\[([^\]]*)\]/)[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1));
  assert.deepEqual([...fromModules].sort(), [...open].sort());
});
test("no tool takes an owner or account argument", () => {
  const stacks = path.join(root, "lib/mcp/stacks");
  for (const f of fs.readdirSync(stacks)) {
    const src = fs.readFileSync(path.join(stacks, f), "utf8");
    assert.equal(/\b(user_id|owner|account_id|created_by)\s*:\s*\{\s*type/.test(src), false, f);
  }
});
