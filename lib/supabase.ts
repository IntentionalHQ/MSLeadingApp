import { createClient, type Session } from "@supabase/supabase-js";
import { enqueue, drain, pendingCount, queuedOps } from "./offline";
import { inPractice } from "./practice";

// Fall back to placeholders so `createClient` doesn't throw at module load
// during Next.js pre-render if env vars aren't set.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder";

const AUTH_KEY = "msleading-auth";
const wait = (ms: number) => new Promise<null>((r) => setTimeout(() => r(null), ms));

/** The sign-in saved on this phone, read directly: no network, even when it's due for renewal. */
export function storedSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    const s = JSON.parse(localStorage.getItem(AUTH_KEY) ?? "null") as Session | null;
    return s?.access_token && s.refresh_token && s.user?.id ? s : null;
  } catch { return null; }
}

export const supabase = createClient(url, key, {
  // Keep the leader signed in on this device (stored in localStorage) and
  // refresh the session quietly in the background.
  auth: { persistSession: true, autoRefreshToken: true, storageKey: AUTH_KEY },
  global: { fetch: appFetch },
});

// -----------------------------------------------------------------------------
// Bad Wi-Fi and the sign-in. A sign-in is renewed about every hour, and
// supabase-js makes every read wait for that renewal, for up to 30 seconds on
// a dead connection, then answers "not signed in". So a leader who opened the
// app on church Wi-Fi got a blank screen and then the sign-in page, with the
// whole Sunday saved on the phone. Now: if the renewal can't get through, use
// the sign-in we have. Reads then fall back to the phone's saved copies; if
// the server is reachable after all and says the sign-in is out of date (401),
// appFetch waits for the renewal and asks once more. A sign-in the server has
// really ended is removed from the phone by supabase-js, so that still signs out.
// -----------------------------------------------------------------------------
const RENEW_WAIT_MS = 6000;      // a slow but working connection gets this long
const RENEW_EARLY_MS = 100_000;  // supabase-js renews when less than 90 s are left
const READ_TIMEOUT_MS = 20_000;
let renewFails = 0;                              // tries in a row that got no answer at all
const renewWaiters = new Set<() => void>();
const msLeft = (s: Session) => (s.expires_at ?? 0) * 1000 - Date.now();

const renewSession = supabase.auth.getSession.bind(supabase.auth);
type SessionAnswer = Awaited<ReturnType<typeof renewSession>>;

supabase.auth.getSession = async () => {
  const saved = storedSession();
  if (!saved || msLeft(saved) > RENEW_EARLY_MS) return renewSession();
  const useSaved = { data: { session: saved }, error: null } as SessionAnswer;
  if (!navigator.onLine) return useSaved;
  const renewal = renewSession().catch(() => null);
  if (msLeft(saved) > 5000 || renewFails >= 2) return useSaved; // still good, or no connection: renew behind
  const gaveUp = new Promise<null>((r) => { const f = () => { renewWaiters.delete(f); r(null); }; renewWaiters.add(f); });
  const answer = await Promise.race([renewal, gaveUp, wait(RENEW_WAIT_MS).then(() => { renewFails = Math.max(renewFails, 2); return null; })]);
  if (answer?.data.session) return answer;
  return storedSession() ? useSaved : answer ?? (await renewSession());
};

// supabase-js remembers a failed renewal for a minute and won't try again:
// too long to stay out of date once the connection is back.
function renewNow() {
  renewFails = 0;
  (supabase.auth as unknown as { lastRefreshFailure?: unknown }).lastRefreshFailure = null;
  return Promise.race([renewSession().catch(() => null), wait(15_000)]);
}

async function appFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (href.includes("grant_type=refresh_token")) {
    try { const r = await fetch(input, init); renewFails = 0; return r; }
    catch (e) { if (++renewFails >= 2) [...renewWaiters].forEach((f) => f()); throw e; }
  }
  if (!href.includes("/rest/v1/")) return fetch(input, init);

  const send = (i?: RequestInit) => ((i?.method ?? "GET") === "GET" ? readWithLimit(input, i) : fetch(input, i));
  const res = await send(init);
  if (res.status !== 401) return res;
  const saved = storedSession();
  const headers = new Headers(init?.headers);
  if (!saved || headers.get("Authorization") !== `Bearer ${saved.access_token}` || msLeft(saved) > 0) return res;
  const fresh = (await renewNow())?.data.session;
  if (!fresh || fresh.access_token === saved.access_token) return res;
  headers.set("Authorization", `Bearer ${fresh.access_token}`);
  return send({ ...init, headers });
}

// A read that hangs (connected, but nothing comes back) used to leave a
// screen on "Loading…" for good. Only reads: a write cut off half way may
// already have been saved, and sending it again could count points twice.
async function readWithLimit(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), READ_TIMEOUT_MS);
  init?.signal?.addEventListener("abort", () => stop.abort(), { once: true });
  try { return await fetch(input, { ...init, signal: stop.signal }); } finally { clearTimeout(timer); }
}

// -----------------------------------------------------------------------------
// Offline replay: send the queued writes, in order, once there's a connection.
// Phones rarely announce that: on church Wi-Fi that stops working the browser
// still says "online", so waiting for its "online" event left changes unsent
// until the app was next reopened. While anything is waiting, keep trying.
// -----------------------------------------------------------------------------
async function replayOp(op: any) {
  const q = supabase.from(op.table);
  if (op.op === "insert") { const { error } = await q.insert(op.values); if (error) throw error; }
  else if (op.op === "upsert") { const { error } = await q.upsert(op.values); if (error) throw error; }
  else if (op.op === "update") {
    let b: any = q.update(op.values);
    for (const [k, v] of Object.entries(op.match ?? {})) b = b.eq(k, v);
    const { error } = await b; if (error) throw error;
  } else if (op.op === "delete") {
    let b: any = q.delete();
    for (const [k, v] of Object.entries(op.match ?? {})) b = b.eq(k, v);
    const { error } = await b; if (error) throw error;
  } else if (op.op === "rpc" && op.fn === "add_points") {
    await addPointsNow(op.values);
  }
}

const RETRY_FIRST_MS = 3000;
const RETRY_MAX_MS = 30_000;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryMs = RETRY_FIRST_MS;

async function sendQueued() {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  const before = await pendingCount().catch(() => 0);
  if (!before) { retryMs = RETRY_FIRST_MS; return; }
  // Nobody signed in: the database would refuse them all. Keep them.
  if (navigator.onLine && storedSession()) await drain(replayOp, (e) => !isNetworkError(e)).catch(() => {});
  const left = await pendingCount().catch(() => 0);
  if (left < before) { retryMs = RETRY_FIRST_MS; scoresChanged(); }
  if (left) { retrySoon(retryMs); retryMs = Math.min(retryMs * 2, RETRY_MAX_MS); }
}
function retrySoon(ms = RETRY_FIRST_MS) { retryTimer ??= setTimeout(() => { retryTimer = null; sendQueued(); }, ms); }

async function queue(op: Parameters<typeof enqueue>[0]) {
  await enqueue(op);
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  retryMs = RETRY_FIRST_MS;
  retrySoon();
}

if (typeof window !== "undefined") {
  const now = () => { retryMs = RETRY_FIRST_MS; sendQueued(); };
  window.addEventListener("online", () => { renewFails = 0; now(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") now(); });
  now(); // changes left from last time
}

// A newer change to a table must not overtake older ones still waiting to be
// sent for it, or replaying those afterwards would undo it.
const waitingFor = async (table: string) => (await queuedOps()).some((o) => o.op !== "rpc" && o.table === table);

// -----------------------------------------------------------------------------
// Wrapped safe-write helpers. Call these when it's important the write survives
// a lost connection. Reads still use `supabase.from(...).select()` directly and
// hit the service-worker's cache on failure.
// -----------------------------------------------------------------------------
// Practice Sunday (lib/practice.ts): every helper below does nothing on a
// practice page, so a pretend Sunday never writes real data.
export async function safeInsert(table: string, values: any) {
  if (inPractice()) return;
  if (await waitingFor(table)) { await queue({ table, op: "insert", values, ts: Date.now() }); return; }
  try { const { error } = await supabase.from(table).insert(values); if (error) throw error; }
  catch (e) { if (!isNetworkError(e)) throw e; await queue({ table, op: "insert", values, ts: Date.now() }); }
}
export async function safeUpsert(table: string, values: any) {
  if (inPractice()) return;
  if (await waitingFor(table)) { await queue({ table, op: "upsert", values, ts: Date.now() }); return; }
  try { const { error } = await supabase.from(table).upsert(values); if (error) throw error; }
  catch (e) { if (!isNetworkError(e)) throw e; await queue({ table, op: "upsert", values, ts: Date.now() }); }
}
export async function safeUpdate(table: string, values: any, match: Record<string, any>) {
  if (inPractice()) return;
  if (await waitingFor(table)) { await queue({ table, op: "update", values, match, ts: Date.now() }); return; }
  try {
    let b: any = supabase.from(table).update(values);
    for (const [k, v] of Object.entries(match)) b = b.eq(k, v);
    const { error } = await b; if (error) throw error;
  } catch (e) { if (!isNetworkError(e)) throw e; await queue({ table, op: "update", values, match, ts: Date.now() }); }
}
export async function safeDelete(table: string, match: Record<string, any>) {
  if (inPractice()) return;
  if (await waitingFor(table)) { await queue({ table, op: "delete", match, ts: Date.now() }); return; }
  try {
    let b: any = supabase.from(table).delete();
    for (const [k, v] of Object.entries(match)) b = b.eq(k, v);
    const { error } = await b; if (error) throw error;
  } catch (e) { if (!isNetworkError(e)) throw e; await queue({ table, op: "delete", match, ts: Date.now() }); }
}

// -----------------------------------------------------------------------------
// Team points. Every screen that changes a score should call safeAddPoints():
// the database adds the points itself (add_points(), v30), so two quick taps
// or two phones never overwrite each other's points the way
// `total_score: <number on my screen> + 1` did. Before v30 has run it falls
// back to the old writes, reading the latest total first. Offline, the change
// is queued and replayed like the other safe writes.
//
// Every change carries its own id, made here and kept with the queued copy.
// When the database saved the points but the answer was lost, sending them
// again adds nothing, because it has seen that id (v36). Before v36 has run,
// and for points queued by an older app (no id), it's the v30 call as before.
// -----------------------------------------------------------------------------
export type AddPoints = {
  p_team_id: string;
  p_points: number;
  p_reason?: string | null;
  p_itinerary_id?: string | null;
  p_contest_id?: string | null;
};

/** A change with its id. Only points queued by an older app have none. */
type PointsChange = AddPoints & { p_change_id?: string };

// v36 not run yet: don't spend an extra trip on every tap finding that out.
const NO_IDS_FOR_MS = 60_000;
let noIdsUntil = 0;

async function addPointsNow({ p_change_id, ...a }: PointsChange) {
  if (p_change_id && Date.now() >= noIdsUntil) {
    const { error } = await supabase.rpc("add_points", { p_change_id, ...a });
    if (!error) return;
    if (error.code !== "PGRST202") throw error; // PGRST202: no such function yet (v36 not run)
    noIdsUntil = Date.now() + NO_IDS_FOR_MS;
  }
  const { error } = await supabase.rpc("add_points", a);
  if (!error) return;
  if (error.code !== "PGRST202") throw error; // PGRST202: no such function yet (v30 not run)
  const ins = await supabase.from("score_events").insert({
    team_id: a.p_team_id, points: a.p_points, reason: a.p_reason ?? null,
    itinerary_id: a.p_itinerary_id ?? null, contest_id: a.p_contest_id ?? null,
  });
  if (ins.error) throw ins.error;
  const cur = await supabase.from("teams").select("total_score").eq("id", a.p_team_id).single();
  if (cur.error) throw cur.error;
  const upd = await supabase.from("teams")
    .update({ total_score: (cur.data as { total_score: number }).total_score + a.p_points }).eq("id", a.p_team_id);
  if (upd.error) throw upd.error;
}

// A lost connection (worth queueing) rather than a refusal from the database.
function isNetworkError(e: any): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  // The sign-in is due for renewal (PGRST30x) or the server is briefly
  // unwell (PGRST00x): worth sending again, not a refusal. These used to
  // throw away points queued while the phone was offline for over an hour.
  if (/^PGRST(30|00)\d$/.test(String(e?.code ?? ""))) return true;
  const msg = String(e?.message ?? e ?? "");
  return !e?.code || /fetch|network|load failed/i.test(msg);
}

// Points on their way. The score bar uses these so a total never drops back
// to the old number while a tap is still being saved or waiting for Wi-Fi.
const sending = new Set<Promise<boolean>>();
const stuck = new Set<PointsChange>(); // sent more than STUCK_MS ago, still no answer
const STUCK_MS = 6000;
let sentCount = 0;

/** Changes every time points are sent; compare before and after a read. */
export const pointsSent = () => sentCount;
export const pointsSending = () => sending.size > 0;
/** Once every tap has an answer (saved, queued or refused). */
export const pointsSettled = () => Promise.allSettled([...sending]);

/** The totals the leader has earned: what the server says plus points still waiting to be sent. */
export async function withWaitingPoints<T extends { id: string; total_score: number }>(teams: T[]): Promise<T[]> {
  const waiting = [...stuck, ...(await queuedOps()).filter((o) => o.op === "rpc" && o.fn === "add_points").map((o) => o.values as PointsChange)];
  if (!waiting.length) return teams;
  return teams.map((t) => ({ ...t, total_score: waiting.reduce((n, a) => (a.p_team_id === t.id ? n + a.p_points : n), t.total_score) }));
}

// Same event as notifyTeamsChanged() in components/ScoreBar.
function scoresChanged() { if (typeof window !== "undefined") window.dispatchEvent(new Event("teams-changed")); }

/** Add (or with a negative number, take away) points. False = the database refused. */
export async function safeAddPoints(points: AddPoints): Promise<boolean> {
  if (inPractice()) return true; // pretend it worked: nothing is saved in practice
  const a: PointsChange = { ...points, p_change_id: newChangeId() };
  sentCount++;
  let answered = false;
  const save = sendPoints(a).finally(() => { answered = true; if (stuck.delete(a)) scoresChanged(); });
  // On Wi-Fi that hangs, don't hold the leader up: the save carries on behind
  // and is queued if it fails. (Not cut off: it may already have counted.)
  const answer = Promise.race([save, wait(STUCK_MS).then(() => { if (!answered) stuck.add(a); return true; })]);
  sending.add(answer);
  try { return await answer; } finally { sending.delete(answer); }
}

// A random uuid. randomUUID() is missing on older iPhones and on plain http.
function newChangeId(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
}

async function sendPoints(a: PointsChange): Promise<boolean> {
  try {
    await addPointsNow(a);
    return true;
  } catch (e) {
    if (!isNetworkError(e)) { console.error("Couldn't change the score", e); return false; }
    try { await queue({ table: "teams", op: "rpc", fn: "add_points", values: a, ts: Date.now() }); return true; }
    catch (q) { console.error("Couldn't keep the points for later", q); return false; }
  }
}
