// Tests for the ChatGPT connector. Run: npm run test:mcp
// Pure rules only (no network, no database): input checks and sign-in decisions.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
// The app's imports leave off ".ts"; Next adds it, plain Node needs telling.
registerHooks({
  resolve(spec, ctx, next) {
    if (/^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) && ctx.parentURL && fs.existsSync(new URL(spec + ".ts", ctx.parentURL))) return next(spec + ".ts", ctx);
    return next(spec, ctx);
  },
});
const { listTools, callTool } = await import("../lib/mcp/stacks/index.ts");
const { editGuide, POLICY } = await import("../lib/outlineGuide.ts");
const pi = await import("../lib/mcp/planInput.ts");
const consent = await import("../lib/mcp/oauth-consent.ts");
const oauth = await import("../lib/mcp/oauth.ts");
const types = await import("../lib/types.ts");
const rules = await import("../lib/outlineRules.ts");
const { CARDS_MODULE } = await import("../lib/mcp/stacks/cards.ts");
const { PLANS_MODULE } = await import("../lib/mcp/stacks/plans.ts");

// ── Scripture ────────────────────────────────────────────────────────────
test("a pasted passage saves in a Bible Reading script, long chapters included", () => {
  const passage = "MARK 4:21-34\n" + "[21] word ".repeat(900);
  const r = pi.parseSectionFields({ script: passage }, { creating: false, existingType: "bible_reading" });
  assert.equal(r.ok, true);
  assert.equal(r.value.script, passage.trim());
  assert.equal(pi.parseSectionFields({ script: "x".repeat(20001) }, { creating: false }).ok, false);
  assert.equal(pi.parseSectionFields({ notes: "x".repeat(4001) }, { creating: false }).ok, false);
});
test("outline rules ask for the leader's text, never text from memory", () => {
  const text = rules.assistantOutlineRules().join("\n");
  assert.match(text, /THE LEADER IS THE TEACHER/);
  assert.match(text, /What stood out to you in that\?/);
  assert.match(text, /FULL passage text/);
  assert.match(text, /Never write Bible text from memory/);
  assert.doesNotMatch(text, /workbook|spreadsheet|Plan sheet/);
});
test("guided prep: Excel and ChatGPT get the same conversation, and the opening phrase leads to it", async () => {
  const xl = await import("../lib/planXlsx.ts");
  const XLSX = await import("xlsx");
  const it = { title: "Sunday", scheduled_date: "2027-01-03", start_time: "9:00 AM", more_times: [], slot_minutes: 60, lesson_title: "Kept", bible_passage: "Mark 9:38-49", memory_verse: null };
  const draft = [{ section_type: "devotional", title: "Devotional", duration_minutes: 15, chosen_game: null, instructions: null, script: "My words (V38-41)", discussion_questions: null, notes: "V38-41 point" }];
  const bytes = await xl.buildTemplate(it, draft, [], [], { version: 2, body: rules.assistantOutlineRules().join("\n") + "\nNew approved rule" });
  const wb = XLSX.read(bytes, { type: "array" });
  const page = XLSX.utils.sheet_to_json(wb.Sheets[xl.SHEET_README], { header: 1, blankrows: true }).map((r) => r[0] ?? "").join("\n");
  assert.ok(page.includes("New approved rule") && page.includes(POLICY[1]));
  const chat = rules.assistantOutlineRules().join("\n");
  for (const line of rules.guidedPrep("the app").filter(Boolean)) {
    assert.ok(page.includes(line), "Excel is missing: " + line);
    assert.ok(chat.includes(line), "ChatGPT is missing: " + line);
  }
  assert.equal(chat.match(/^  \d\. /gm).length, 8);
  assert.match(chat, /original audience to understand/);
  assert.match(chat, /one separate discussion section per backup question/);
  assert.match(chat, /Preserve matching saved Scripture/);
  assert.match(PLANS_MODULE.tools.find((x) => x.name === "get_outline_rules").description, /Let's prep for Sunday/);
  // The check line proves the guide was read, so nothing ChatGPT sees without reading it may contain the line.
  assert.ok(page.includes(rules.PREP_CHECK_LINE) && chat.includes(rules.PREP_CHECK_LINE));
  assert.ok(!(PLANS_MODULE.guide + JSON.stringify(PLANS_MODULE.tools)).includes(rules.PREP_CHECK_LINE));
  // An existing draft still survives the trip out and back.
  const back = await xl.parseTemplate(bytes);
  assert.deepEqual(back.errors, []);
  assert.equal(back.itinerary.lesson_title, "Kept");
  assert.equal(back.sections[0].script, "My words (V38-41)");
  assert.equal(back.sections[0].notes, "V38-41 point");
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
  const ok = pi.parsePlanFields({ title: "Sunday Dec 28", scheduled_date: "2026-12-28", start_time: "10:30 AM", slot_minutes: 60, bible_passage: "Luke 2:1-20" }, { titleRequired: true });
  assert.equal(ok.ok, true);
  for (const bad of [
    { scheduled_date: "2026-02-31" }, { scheduled_date: "tomorrow" }, { start_time: "25:00" }, { slot_minutes: 0 },
    { slot_minutes: 1.5 }, { title: "" }, { bible_passage: "word ".repeat(40) }, { memory_verse: "John 3:16\nJohn 3:17" },
  ]) {
    const r = pi.parsePlanFields({ title: "x", ...bad }, { titleRequired: true });
    assert.equal(r.ok, false, JSON.stringify(bad));
  }
  assert.equal(pi.parsePlanFields({}, { titleRequired: true }).ok, false);
  assert.equal(pi.parsePlanFields({}, { titleRequired: false }).ok, true);
});
test("plan fields: several services on one plan", () => {
  const f = (raw) => pi.parsePlanFields(raw, { titleRequired: false });
  assert.deepEqual(f({ service_times: ["11:00 AM", "9:00am", "9:00 AM"] }).value, { start_time: "9:00 AM", more_times: ["11:00 AM"] });
  assert.deepEqual(f({ service_times: ["9:00 AM"] }).value, { start_time: "9:00 AM", more_times: [] });
  assert.deepEqual(f({ start_time: "9:00 AM" }).value, { start_time: "9:00 AM" }); // leaves the later services alone
  for (const bad of [{ service_times: "9:00 AM" }, { service_times: ["later"] }, { service_times: new Array(7).fill("9:00 AM") }, { start_time: "9:00 AM", service_times: ["9:00 AM"] }]) {
    assert.equal(f(bad).ok, false, JSON.stringify(bad));
  }
});
test("sections: defaults, bad types, limits", () => {
  const d = pi.parseSectionFields({ section_type: "prayer" }, { creating: true });
  assert.deepEqual(d.value, { section_type: "prayer", title: "Prayer", duration_minutes: 5 });
  assert.equal(pi.parseSectionFields({ section_type: "karaoke" }, { creating: true }).ok, false);
  assert.equal(pi.parseSectionFields({ duration_minutes: 999 }, { creating: true }).ok, false);
  assert.equal(pi.parseSectionList(new Array(31).fill({})).ok, false);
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

// ── Cue card tools, run against a small in-memory database ───────────────
const DECK_ID = "33333333-3333-4333-8333-333333333333";
const CARD_ID = "44444444-4444-4444-8444-444444444444";
const PASSAGE = "Jesus Heals\n" + "21 word ".repeat(500) + " ";
function cardDb() {
  const tables = {
    cue_decks: [{ id: DECK_ID, title: "Mark 5", passage: "Mark 5", subtitle: null, notes: null, goal_minutes: 20, section_names: { green: "INTRO", blue: "JAIRUS" }, deleted_at: null }],
    cue_cards: [{
      id: CARD_ID, deck_id: DECK_ID, position: 0, title: "Reading", scripture_ref: null, key_line: "Old", transition: null, notes: "My notes", notes_stale: true, color: "blue",
      bullets: [{ id: "b1", text: PASSAGE, symbols: ["quote"], color: "yellow" }, { id: "b2", text: "Second", symbols: [], color: "" }],
    }],
  };
  const from = (t) => {
    let rows = tables[t], patch = null, one = false;
    const q = {
      select: () => q, order: () => q, limit: (n) => { rows = rows.slice(0, n); return q; },
      eq: (k, v) => { rows = rows.filter((r) => r[k] === v); return q; },
      is: (k, v) => { rows = rows.filter((r) => (r[k] ?? null) === v); return q; },
      in: (k, v) => { rows = rows.filter((r) => v.includes(r[k])); return q; },
      update: (p) => { patch = p; return q; },
      insert: (v) => { rows = [v].flat().map((r) => ({ id: crypto.randomUUID(), deleted_at: null, ...r })); tables[t].push(...rows); return q; },
      maybeSingle: () => { one = true; return q; }, single: () => { one = true; return q; },
      then: (res) => { if (patch) rows.forEach((r) => Object.assign(r, patch)); return Promise.resolve({ data: structuredClone(one ? rows[0] ?? null : rows), error: null }).then(res); },
    };
    return q;
  };
  return { tables, deck: tables.cue_decks[0], card: tables.cue_cards[0], call: (name, args) => CARDS_MODULE.call(name, args, { db: { from }, userId: "u", today: "2026-12-28" }) };
}
// ── Service times through the plan tools, before and after v37 ───────────
function planDb(v37, guideError) {
  const PLAN = "55555555-5555-4555-8555-555555555555";
  const tables = {
    itineraries: [{ id: PLAN, title: "Sunday", scheduled_date: "2026-12-27", start_time: "9:00 AM", ...(v37 && { more_times: [] }), slot_minutes: 60, status: "draft", is_template: false, deleted_at: null }],
    itinerary_sections: [{ id: "s", itinerary_id: PLAN, position: 0, title: "Prayer", section_type: "prayer", duration_minutes: 5 }],
  };
  const from = (t) => {
    let rows = tables[t], write = null, one = false, error = null;
    const check = (v) => { if (!v37 && t === "itineraries" && "more_times" in v) error = { code: "PGRST204" }; };
    const q = {
      select: () => q, order: () => q, gte: () => q, limit: () => q,
      lt: (k, v) => { rows = rows.filter((r) => r[k] != null && r[k] < v); return q; },
      eq: (k, v) => { rows = rows.filter((r) => r[k] === v); return q; },
      is: (k, v) => { rows = rows.filter((r) => (r[k] ?? null) === v); return q; },
      in: (k, v) => { rows = rows.filter((r) => v.includes(r[k])); return q; },
      update: (p) => { check(p); write = p; return q; },
      insert: (v) => { check(v); if (!error) { rows = [v].flat().map((r) => ({ id: crypto.randomUUID(), deleted_at: null, ...r })); tables[t].push(...rows); } return q; },
      maybeSingle: () => { one = true; return q; }, single: () => { one = true; return q; },
      then: (res) => { if (write && !error) rows.forEach((r) => Object.assign(r, write)); return Promise.resolve(error ? { data: null, error } : { data: structuredClone(one ? rows[0] ?? null : rows), error: null }).then(res); },
    };
    return q;
  };
  const rpc = async (_, {action,args}) => {
    if (guideError) return { error: guideError };
    if (action === "read" || (action === "check" && args.guide_receipt === "current"))
      return { data: { version: 1, body: rules.assistantOutlineRules().join("\n"), guide_receipt: "current" } };
    return { error: {code:"P0001", message:"Read the latest guide"} };
  };
  return { tables, PLAN, call: (name, args) => callTool(name, {guide_receipt:"current", ...args}, { db: { from, rpc }, userId: "u", today: "2026-12-27" }) };
}
test("guide edits are exact and atomic, including additions, removals and sequence changes", () => {
  const text = "Start\nA\nB\nC\nD\nEnd";
  assert.equal(editGuide(text, [
    {existing:"A\nB",replacement:"B\nA"},
    {existing:"C\n",replacement:""},
    {existing:"D",replacement:"D\nE"},
  ]), "Start\nB\nA\nD\nE\nEnd");
  assert.throws(()=>editGuide("A A",[{existing:"A",replacement:"B"}]), /exactly one/);
  assert.throws(()=>editGuide(text,[{existing:"A",replacement:"Q"},{existing:"X",replacement:"Y"}]), /exactly one/);
  assert.throws(()=>editGuide(text,[{existing:"Start",replacement:"X"},{existing:"art",replacement:"Y"}]), /overlap/);
});
test("all plan writes require a current guide receipt before accessing plan tables", async () => {
  const db = planDb(true);
  const before = structuredClone(db.tables);
  for (const tool of PLANS_MODULE.tools.filter(t => !t.readOnly && !t.name.endsWith("outline_rules"))) {
    assert.ok(tool.inputSchema.required.includes("guide_receipt"));
    const result = await db.call(tool.name, {guide_receipt:undefined, plan_id:db.PLAN, title:"Blocked"});
    assert.equal(result.ok,false);
    assert.match(result.payload.error,/latest guide/);
  }
  assert.deepEqual(db.tables,before);
});
test("connector advertises optional service fields and the guided prep instructions", async () => {
  const tools = listTools();
  for (const name of ["create_plan", "update_plan"]) {
    const schema = tools.find((t) => t.name === name).inputSchema;
    assert.equal(schema.properties.service_times.type, "array");
    assert.equal(schema.properties.service_times.items.type, "string");
    assert.ok(!schema.required.includes("service_times"));
    assert.ok(schema.properties.start_time);
  }
  assert.equal(tools.find((t) => t.name === "get_plan").inputSchema.properties.service_time.type, "string");
  const guide = await planDb(true).call("get_outline_rules", {});
  assert.match(guide.payload.rules.join("\n"), /service_times/);
});

test("one new outline defaults to two services, with a selectable local timeline", async () => {
  const db = planDb(true);
  const result = await db.call("create_plan", {
    title: "Shared", scheduled_date: "2027-01-03",
    sections: [{ section_type: "prayer", duration_minutes: 7 }, { section_type: "devotional", script: "Keep me" }],
  });
  const plan = result.payload.plan;
  assert.deepEqual(plan.service_times, ["9:00 AM", "11:00 AM"]);
  assert.equal(plan.selected_service_time, "9:00 AM");
  assert.equal(plan.sections[1].starts_at, "9:07 AM");
  const read = (service_time) => db.call("get_plan", { plan_id: plan.id, service_time });
  const second = (await read("11:00")).payload;
  assert.equal(second.start_time, "9:00 AM");
  assert.equal(second.selected_service_time, "11:00 AM");
  assert.deepEqual(second.sections.map((s) => s.starts_at), ["11:00 AM", "11:07 AM"]);
  assert.equal((await read("10:00 AM")).ok, false);
  assert.equal((await read()).payload.sections[1].starts_at, "9:07 AM");
  assert.equal(db.tables.itineraries.length, 2); // seed plus one shared outline
  for (const [title, fields, expected] of [
    ["Legacy", { start_time: "13:15" }, ["1:15 PM"]],
    ["Empty", { service_times: [] }, []],
    ["No time", { start_time: null }, []],
  ]) {
    const created = await db.call("create_plan", { title, ...fields });
    assert.deepEqual(created.payload.plan.service_times, expected);
  }
});

test("schedule-only edits preserve teaching, durations and service state, including when removing the first time", async () => {
  const db = planDb(true);
  Object.assign(db.tables.itineraries[0], { lesson_title: "Lesson", bible_passage: "Luke 15", led_at: "kept" });
  Object.assign(db.tables.itinerary_sections[0], { script: "Teaching", notes: "Note", completed: true, discussion_questions: "Question" });
  const before = structuredClone(db.tables);
  const change = (args) => db.call("update_plan", { plan_id: db.PLAN, ...args });
  for (const service_times of [null, [" "], ["00:00 PM"], ["13:15 AM"], ["12:99"], [false]]) {
    assert.equal((await change({ service_times })).ok, false);
  }
  assert.deepEqual(db.tables, before);
  for (const [fields, expected] of [
    [{ service_times: ["11:00", "9am", "09:00"] }, ["9:00 AM", "11:00 AM"]],
    [{ start_time: "10:00 AM" }, ["10:00 AM", "11:00 AM"]],
    [{ service_times: ["11:00 AM"] }, ["11:00 AM"]],
    [{ service_times: ["15:45", "00:00"] }, ["12:00 AM", "3:45 PM"]],
    [{ service_times: [] }, []],
  ]) {
    const saved = await change(fields);
    assert.deepEqual(saved.payload.plan.service_times, expected);
    const read = (await db.call("get_plan", { plan_id: db.PLAN })).payload;
    assert.deepEqual(read.service_times, expected);
    assert.equal(read.sections[0].starts_at, expected[0] ?? null);
    assert.equal(read.start_time, expected[0] ?? null);
    assert.deepEqual(db.tables.itinerary_sections, before.itinerary_sections);
    assert.deepEqual(db.tables.itineraries, [{ ...before.itineraries[0], start_time: expected[0] ?? null, more_times: expected.slice(1) }]);
  }
});

test("plans: set, read and remove service times", async () => {
  const db = planDb(true);
  const set = await db.call("update_plan", { plan_id: db.PLAN, service_times: ["9:00 AM", "11:00 AM"] });
  assert.equal(set.ok, true, JSON.stringify(set.payload));
  assert.deepEqual(set.payload.plan.service_times, ["9:00 AM", "11:00 AM"]);
  assert.deepEqual((await db.call("list_plans", {})).payload.plans[0].service_times, ["9:00 AM", "11:00 AM"]);
  await db.call("update_plan", { plan_id: db.PLAN, title: "Renamed" });
  assert.deepEqual(db.tables.itineraries[0].more_times, ["11:00 AM"]); // other edits leave them alone
  await db.call("update_plan", { plan_id: db.PLAN, service_times: ["9:00 AM"] });
  assert.deepEqual(db.tables.itineraries[0].more_times, []);
  const made = await db.call("create_plan", { title: "New", scheduled_date: "2027-01-03", service_times: ["11:00 AM", "9:00 AM"], sections: [{ section_type: "prayer" }] });
  assert.deepEqual(made.payload.plan.service_times, ["9:00 AM", "11:00 AM"]);
});
test("plans: before v37 everything else still works, and a second time is refused plainly", async () => {
  const db = planDb(false);
  assert.deepEqual((await db.call("get_plan", { plan_id: db.PLAN })).payload.service_times, ["9:00 AM"]);
  assert.equal((await db.call("update_plan", { plan_id: db.PLAN, start_time: "10:00 AM" })).ok, true);
  assert.equal((await db.call("update_plan", { plan_id: db.PLAN, service_times: ["10:30 AM"] })).ok, true);
  const no = await db.call("update_plan", { plan_id: db.PLAN, service_times: ["9:00 AM", "11:00 AM"] });
  assert.equal(no.ok, false);
  assert.match(JSON.stringify(no.payload), /v37/);
  assert.equal(db.tables.itineraries[0].start_time, "10:30 AM");
});
test("plans: 'past' leaves out Sundays that are only planned ahead", async () => {
  const db = planDb(true);
  const base = db.tables.itineraries[0];
  db.tables.itineraries.push({ ...base, id: "old", scheduled_date: "2026-12-20" }, { ...base, id: "ahead", scheduled_date: "2027-01-31" });
  const ids = async (which) => (await db.call("list_plans", { which })).payload.plans.map((p) => p.id);
  assert.deepEqual(await ids("past"), ["old"]);
  assert.equal((await ids("all")).length, 3);
});

const cardTool = (n) => CARDS_MODULE.tools.find((t) => t.name === n).inputSchema.properties;

test("cards: section names can be read, changed one at a time, and removed", async () => {
  const d = cardDb();
  assert.deepEqual((await d.call("get_card_deck", { deck_id: DECK_ID })).payload.section_names, { green: "INTRO", blue: "JAIRUS" });
  const r = await d.call("update_card_deck", { deck_id: DECK_ID, section_names: { green: "Opening", blue: null, pink: "The Woman" } });
  assert.equal(r.ok, true);
  assert.deepEqual(d.deck.section_names, { green: "Opening", pink: "The Woman" });
  assert.equal((await d.call("update_card_deck", { deck_id: DECK_ID, section_names: { teal: "x" } })).ok, false);
  const made = await d.call("create_card_deck", { title: "New", section_names: { yellow: "Start" }, cards: [{ title: "One", color: "yellow" }] });
  assert.deepEqual(made.payload.deck.section_names, { yellow: "Start" });
});
test("cards: a long passage survives edits to the bullets around it, untouched", async () => {
  const d = cardDb();
  const r = await d.call("update_card", { card_id: CARD_ID, bullets: [{ text: "Stand up to read" }, { id: "b1" }, { id: "b2", text: "Changed", color: "pink" }] });
  assert.equal(r.ok, true);
  const [a, b, c] = d.card.bullets;
  assert.equal(a.text, "Stand up to read");
  assert.deepEqual(b, { id: "b1", text: PASSAGE, symbols: ["quote"], color: "yellow" });
  assert.deepEqual(c, { id: "b2", text: "Changed", symbols: [], color: "pink" });
  assert.equal((await d.call("update_card", { card_id: CARD_ID, bullets: [{ id: "b1", color: null }, { text: PASSAGE }] })).ok, true);
  assert.equal(d.card.bullets[0].color, "");
  for (const bad of [[{ id: "nope" }], [{ id: "b1" }, { id: "b1" }], [{}], [{ text: "x".repeat(20001) }]]) {
    assert.equal((await d.call("update_card", { card_id: CARD_ID, bullets: bad })).ok, false);
  }
});
test("cards: colour, Last point and goal time can be cleared, and the tools say so", async () => {
  const d = cardDb();
  await d.call("update_card", { card_id: CARD_ID, color: null, key_line: null });
  assert.equal(d.card.color, null);
  assert.equal(d.card.key_line, null);
  await d.call("update_card_deck", { deck_id: DECK_ID, goal_minutes: null });
  assert.equal(d.deck.goal_minutes, null);
  assert.ok(cardTool("update_card").color.type.includes("null") && cardTool("update_card").color.enum.includes(null));
  assert.ok(cardTool("update_card_deck").goal_minutes.type.includes("null"));
  assert.equal(cardTool("update_card_deck").title.type, "string"); // a deck always has a title
  assert.match(cardTool("update_card").key_line.description, /Last point/);
});
test("cards: 'notes are still good' clears the warning and leaves the notes alone", async () => {
  const d = cardDb();
  assert.equal((await d.call("update_card", { card_id: CARD_ID, notes_still_good: true })).ok, true);
  assert.equal(d.card.notes_stale, false);
  assert.equal(d.card.notes, "My notes");
  await d.call("update_card", { card_id: CARD_ID, title: "New title" });
  assert.equal(d.card.notes_stale, true); // changing the card still raises it
  assert.equal((await d.call("update_card", { card_id: CARD_ID, notes_still_good: false })).ok, false);
});
test("cards: still no way to delete", () => {
  assert.deepEqual(CARDS_MODULE.tools.filter((t) => /delete|remove|trash/.test(t.name)), []);
});

test("missing guide RPC blocks writes with recovery guidance, current receipt permits them", async () => {
  const missing = planDb(true, {code:"PGRST202"});
  const before = structuredClone(missing.tables);
  for (const name of ["get_outline_rules", "update_plan"]) {
    const result = await missing.call(name, {plan_id:missing.PLAN, title:"Blocked"});
    assert.match(result.payload.error, /v38 and the API schema cache/);
  }
  assert.deepEqual(missing.tables, before);
  const db = planDb(true);
  const {guide_receipt, rules} = (await db.call("get_outline_rules", {})).payload;
  assert.ok(rules.includes("  8. Review the whole Sunday"));
  const result = await db.call("update_plan", {plan_id:db.PLAN, title:"Approved draft", guide_receipt});
  assert.equal(result.payload.plan.title, "Approved draft");
});
