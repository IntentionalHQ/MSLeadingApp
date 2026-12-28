// Tests for saving score changes on bad Wi-Fi. Run: npm run test:points
// Runs the app's real code (lib/supabase.ts, lib/offline.ts) against a pretend
// phone and a pretend server. Never touches the network or the real database.
//
// To run the real SQL files (v30, v36) as well, install @electric-sql/pglite
// (Postgres in memory) somewhere and give its path:
//   PGLITE=/path/to/node_modules/@electric-sql/pglite/dist/index.js npm run test:points
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..");
const sql = (f) => fs.readFileSync(path.join(root, "supabase", f), "utf8");
const TEAM = "11111111-1111-4111-8111-111111111111";
const GONE = "22222222-2222-4222-8222-222222222222";
const sleep = (ms) => new Promise((r) => realTimeout(r, ms));

// Started before the pretend phone below: Postgres would take it for a browser.
const server = process.env.PGLITE ? await postgresServer(process.env.PGLITE) : scriptedServer();

// ── A pretend phone ──────────────────────────────────────────────────────
// Waits of a second or more (retry, "stuck") run 100 times faster.
const realTimeout = globalThis.setTimeout;
let timers = [];
globalThis.setTimeout = (f, ms = 0, ...a) => {
  const t = realTimeout(f, ms >= 1000 ? ms / 100 : ms, ...a);
  timers.push(t);
  return t;
};
// Left open, these would keep the test from ending.
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...a) => realInterval(...a).unref();
console.warn = () => {}; // supabase-js: "multiple instances", one per reopen()

const set = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
const box = new Map([["msleading-auth", JSON.stringify({
  access_token: "pretend", refresh_token: "pretend", token_type: "bearer", expires_in: 86400,
  expires_at: Math.floor(Date.now() / 1000) + 86400, user: { id: "pretend" },
})]]);
set("localStorage", { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)), removeItem: (k) => box.delete(k) });
set("window", Object.assign(new EventTarget(), { location: { pathname: "/teams", href: "http://localhost/teams" }, localStorage }));
set("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
set("navigator", { onLine: true });
set("BroadcastChannel", undefined);

// Just enough IndexedDB for lib/offline. Copies on the way in and out, like the real one.
const rows = new Map();
let nextRow = 1;
class IDBRequest {
  constructor(run) { queueMicrotask(() => { this.result = run(); this.onsuccess?.(); }); }
}
set("IDBRequest", IDBRequest);
const store = {
  add: (v) => new IDBRequest(() => { const id = nextRow++; rows.set(id, structuredClone({ ...v, id })); return id; }),
  delete: (id) => new IDBRequest(() => { rows.delete(id); }),
  count: () => new IDBRequest(() => rows.size),
  getAll: () => new IDBRequest(() => structuredClone([...rows.values()])),
};
set("indexedDB", { open: () => new IDBRequest(() => ({ transaction: () => ({ objectStore: () => store }) })) });

// ── A pretend server ─────────────────────────────────────────────────────
function refuse(code, message = code) { return Object.assign(new Error(message), { code }); }
const V30 = ["p_team_id", "p_points", "p_reason", "p_itinerary_id", "p_contest_id"];
const V36 = ["p_change_id", ...V30];

function scriptedServer() {
  let total = 0, events = [], has;
  return {
    reset(v) { total = 0; events = []; has = v; },
    install(v) { has = v; },
    addPoints(a) {
      const keys = Object.keys(a);
      const fits = (all, need) => keys.every((k) => all.includes(k)) && need.every((k) => keys.includes(k));
      const once = has.includes(36) && fits(V36, V36.slice(0, 3));
      if (!once && !(has.includes(30) && fits(V30, V30.slice(0, 2)))) throw refuse("PGRST202");
      if (a.p_team_id !== TEAM) throw refuse("P0002");
      if (once && events.some((e) => e.change_id === a.p_change_id)) return total;
      events.push({ change_id: a.p_change_id ?? null, points: a.p_points });
      return (total += a.p_points);
    },
    // The writes the app used before v30.
    insertEvent(v) { events.push({ change_id: null, points: v.points }); },
    setTotal(n) { total = n; },
    state: () => ({ total, events }),
  };
}

async function postgresServer(file) {
  const { PGlite } = await import(pathToFileURL(path.resolve(file)).href);
  const db = new PGlite();
  // The tables as schema.sql and v2 leave them, with v23's approved-only rules.
  await db.exec(`
    create role anon; create role authenticated;
    create table itineraries (id uuid primary key); create table contests (id uuid primary key);
    create table teams (id uuid primary key, total_score int not null default 0);
    create table score_events (id uuid primary key default gen_random_uuid(),
      team_id uuid not null references teams(id) on delete cascade,
      itinerary_id uuid references itineraries(id) on delete set null, points int not null, reason text,
      created_at timestamptz not null default now(), contest_id uuid references contests(id) on delete set null);
    create function is_approved() returns boolean language sql stable as
      $$ select coalesce(current_setting('test.approved', true), 'yes') = 'yes' $$;
    alter table teams enable row level security; alter table score_events enable row level security;
    create policy a on teams for all to authenticated using (is_approved()) with check (is_approved());
    create policy b on score_events for all to authenticated using (is_approved()) with check (is_approved());
    grant select, insert, update, delete on teams, score_events to authenticated;`);
  const as = async (role, run) => { await db.exec(`set role ${role}`); try { return await run(); } finally { await db.exec("reset role"); } };
  const files = { 30: "v30_perf_add_points.sql", 36: "v36_add_points_once.sql" };
  const install = async (v) => { for (const n of v) await db.exec(sql(files[n])); };
  let turn = Promise.resolve(); // one connection: one request at a time
  const inTurn = (run) => (turn = turn.catch(() => {}).then(run));
  const addPoints = (a, role = "authenticated") => inTurn(() => as(role, async () => {
    const keys = Object.keys(a);
    const args = keys.map((k, i) => `${k} := $${i + 1}`).join(", ");
    try { return (await db.query(`select public.add_points(${args}) n`, keys.map((k) => a[k]))).rows[0].n; }
    catch (e) { throw refuse(e.code === "42883" ? "PGRST202" : e.code, e.message); }
  }));
  return {
    db, install, addPoints,
    async reset(v) {
      await db.exec(`
        drop function if exists public.add_points(uuid, int, text, uuid, uuid);
        drop function if exists public.add_points(uuid, uuid, int, text, uuid, uuid);
        alter table score_events drop column if exists change_id;
        delete from teams; insert into teams (id) values ('${TEAM}');`);
      await install(v);
    },
    state: () => inTurn(async () => ({
      total: (await db.query("select total_score from teams")).rows[0].total_score,
      events: (await db.query("select * from score_events order by created_at")).rows,
    })),
  };
}

// What the Wi-Fi does to each add_points call, in order; then it works.
// "lost answer": saved, but the phone never hears. "never arrives": not saved.
let wifi = [];
let calls = [];
const json = (status, body) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? input.href);
  const body = init.body ? JSON.parse(init.body) : null;
  await sleep(1);
  if (url.pathname === "/rest/v1/rpc/add_points") {
    calls.push(body);
    const now = wifi.shift();
    if (now === "never arrives") throw new TypeError("fetch failed");
    let answer;
    try { answer = json(200, await server.addPoints(body)); }
    catch (e) { answer = json(e.code === "PGRST202" ? 404 : 400, { code: e.code, message: e.message }); }
    if (now === "lost answer") throw new TypeError("fetch failed");
    return answer;
  }
  if (url.pathname === "/rest/v1/score_events" && init.method === "POST") { server.insertEvent(body); return json(201, null); }
  if (url.pathname === "/rest/v1/teams" && init.method === "PATCH") { server.setTotal(body.total_score); return new Response(null, { status: 204 }); }
  if (url.pathname === "/rest/v1/teams") return json(200, { total_score: server.state().total });
  throw new Error(`Unexpected request: ${init.method ?? "GET"} ${url.pathname}`);
};

// ── The app's own code ───────────────────────────────────────────────────
registerHooks({
  resolve(spec, ctx, next) {
    if (/^\.\.?\//.test(spec) && ctx.parentURL?.includes("/lib/") && !ctx.parentURL.includes("node_modules") && !path.extname(spec)) return next(`${spec}.ts`, ctx);
    return next(spec, ctx);
  },
});
let app = await import("../lib/supabase.ts");
const { enqueue } = await import("../lib/offline.ts");

const tap = (points, reason = null) => app.safeAddPoints({ p_team_id: TEAM, p_points: points, p_reason: reason, p_itinerary_id: null });
async function allSent() {
  for (let i = 0; i < 400; i++) { if (!rows.size) return; await sleep(5); }
  assert.fail("changes are still waiting to be sent");
}
// A phone that just opened the app: the queue stays, everything in memory goes.
let opened = 0;
const reopen = async () => { timers.forEach(clearTimeout); timers = []; app = await import(`../lib/supabase.ts?open=${++opened}`); };

beforeEach(async () => { wifi = []; calls = []; rows.clear(); await server.reset([30, 36]); await reopen(); });

test("saved, but the answer is lost: sent again, counted once", async () => {
  wifi = ["lost answer"];
  assert.equal(await tap(5), true);
  assert.equal(rows.size, 1);
  await allSent();
  const { total, events } = await server.state();
  assert.equal(calls.length, 2);
  assert.equal(calls[0].p_change_id, calls[1].p_change_id);
  assert.equal(total, 5);
  assert.equal(events.length, 1);
});

test("the answer is lost several times in a row: still once", async () => {
  wifi = ["lost answer", "lost answer", "lost answer"];
  await tap(5); await allSent();
  assert.equal(calls.length, 4);
  assert.equal((await server.state()).total, 5);
});

test("never reached the server: sent again, counted once", async () => {
  wifi = ["never arrives", "never arrives"];
  await tap(5); await allSent();
  const { total, events } = await server.state();
  assert.equal(total, 5);
  assert.equal(events.length, 1);
});

test("quick taps on mixed Wi-Fi: every tap counts, each once", async () => {
  wifi = ["lost answer", undefined, "never arrives", "lost answer", undefined, "lost answer"];
  const ok = await Promise.all([1, 1, 1, 1, 1, 5, -1].map((n) => tap(n)));
  assert.ok(ok.every(Boolean));
  await allSent();
  const { total, events } = await server.state();
  assert.equal(total, 9);
  assert.equal(events.length, 7);
  assert.equal(new Set(events.map((e) => e.change_id)).size, 7);
});

test("undo after a lost answer takes the points back once", async () => {
  wifi = ["lost answer", "lost answer"];
  await tap(5, "Quiz"); await tap(-5, "Undo: Quiz");
  await allSent();
  const { total, events } = await server.state();
  assert.equal(total, 0);
  assert.deepEqual(events.map((e) => e.points).sort((a, b) => a - b), [-5, 5]);
});

test("app closed after a lost answer, opened later: counted once", async () => {
  wifi = ["lost answer"];
  await tap(5);
  assert.ok([...rows.values()][0].values.p_change_id);
  await reopen(); await allSent();
  assert.equal((await server.state()).total, 5);
});

test("points queued by the older app (no id) still go in", async () => {
  await enqueue({ table: "teams", op: "rpc", fn: "add_points", values: { p_team_id: TEAM, p_points: 3, p_reason: "Old", p_itinerary_id: null }, ts: 0 });
  await enqueue({ table: "teams", op: "rpc", fn: "add_points", values: { p_team_id: TEAM, p_points: 2, p_reason: "Old", p_itinerary_id: null }, ts: 0 });
  await reopen(); await allSent();
  const { total, events } = await server.state();
  assert.equal(total, 5);
  assert.deepEqual(events.map((e) => e.change_id), [null, null]);
});

test("before v36 is run: taps save with today's call, without an extra trip each time", async () => {
  await server.reset([30]);
  for (const n of [1, 1, 5]) assert.equal(await tap(n), true);
  assert.equal((await server.state()).total, 7);
  assert.deepEqual(calls.map((c) => "p_change_id" in c), [true, false, false, false]);
});

test("queued before v36 is run, sent after: counted once", async () => {
  await server.reset([30]);
  wifi = ["never arrives", "never arrives"];
  await tap(5);
  await server.install([36]);
  await allSent();
  assert.equal((await server.state()).total, 5);
});

test("before v30 is run: the old writes still work", { skip: !!process.env.PGLITE }, async () => {
  await server.reset([]);
  assert.equal(await tap(4), true);
  assert.equal(await tap(-1), true);
  assert.equal((await server.state()).total, 3);
});

test("a refusal is a refusal: not queued, nothing added", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.equal(await app.safeAddPoints({ p_team_id: GONE, p_points: 5 }), false);
  assert.equal(rows.size, 0);
  assert.equal((await server.state()).events.length, 0);
});

test("a phone without crypto.randomUUID still makes a proper id", async (t) => {
  const uuid = crypto.randomUUID;
  Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
  t.after(() => Object.defineProperty(crypto, "randomUUID", { value: uuid, configurable: true }));
  await tap(1); await tap(1);
  assert.match(calls[0].p_change_id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(calls[0].p_change_id, calls[1].p_change_id);
  assert.equal((await server.state()).total, 2);
});

test("v36 in real Postgres: safe to re-run, keeps v30's permissions", { skip: !process.env.PGLITE }, async () => {
  await tap(5);
  await server.install([36, 30, 36]);
  await tap(1);
  assert.equal((await server.state()).total, 6);

  const { rows: fns } = await server.db.query(`select pronargs::int args, prosecdef definer,
    has_function_privilege('authenticated', oid, 'execute') signed_in, has_function_privilege('anon', oid, 'execute') anyone
    from pg_proc where proname = 'add_points' order by pronargs`);
  assert.deepEqual(fns, [5, 6].map((args) => ({ args, definer: false, signed_in: true, anyone: false })));

  const change = { p_change_id: crypto.randomUUID(), p_team_id: TEAM, p_points: 5 };
  await assert.rejects(server.addPoints(change, "anon"), { code: "42501" });
  await server.db.exec("set test.approved = 'no'");
  await assert.rejects(server.addPoints(change), { code: "P0002" }); // as v30: a person not approved sees no teams
  await server.db.exec("set test.approved = 'yes'");
  assert.equal(await server.addPoints(change), 11);
  assert.equal(await server.addPoints(change), 11);
  await assert.rejects(server.addPoints({ ...change, p_change_id: null }), { code: "22004" });
});
