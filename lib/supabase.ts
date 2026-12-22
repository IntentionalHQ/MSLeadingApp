import { createClient } from "@supabase/supabase-js";
import { enqueue, drain } from "./offline";
import { inPractice } from "./practice";

// Fall back to placeholders so `createClient` doesn't throw at module load
// during Next.js pre-render if env vars aren't set.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder";

export const supabase = createClient(url, key, {
  // Keep the leader signed in on this device (stored in localStorage) and
  // refresh the session quietly in the background.
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "msleading-auth" },
});

// -----------------------------------------------------------------------------
// Offline replay: whenever the browser reports it's back online, drain the queue
// by re-issuing the calls against the live client.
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

if (typeof window !== "undefined") {
  const tryDrain = () => drain(replayOp, (e) => !isNetworkError(e)).catch(() => {});
  window.addEventListener("online", tryDrain);
  // Also drain on load in case we came back online while closed
  window.addEventListener("load", tryDrain);
}

// -----------------------------------------------------------------------------
// Wrapped safe-write helpers. Call these when it's important the write survives
// a lost connection. Reads still use `supabase.from(...).select()` directly and
// hit the service-worker's cache on failure.
// -----------------------------------------------------------------------------
// Practice Sunday (lib/practice.ts): every helper below does nothing on a
// practice page, so a pretend Sunday never writes real data.
export async function safeInsert(table: string, values: any) {
  if (inPractice()) return;
  try { const { error } = await supabase.from(table).insert(values); if (error) throw error; }
  catch (e) { if (!isNetworkError(e)) throw e; await enqueue({ table, op: "insert", values, ts: Date.now() }); }
}
export async function safeUpsert(table: string, values: any) {
  if (inPractice()) return;
  try { const { error } = await supabase.from(table).upsert(values); if (error) throw error; }
  catch (e) { if (!isNetworkError(e)) throw e; await enqueue({ table, op: "upsert", values, ts: Date.now() }); }
}
export async function safeUpdate(table: string, values: any, match: Record<string, any>) {
  if (inPractice()) return;
  try {
    let b: any = supabase.from(table).update(values);
    for (const [k, v] of Object.entries(match)) b = b.eq(k, v);
    const { error } = await b; if (error) throw error;
  } catch (e) { if (!isNetworkError(e)) throw e; await enqueue({ table, op: "update", values, match, ts: Date.now() }); }
}
export async function safeDelete(table: string, match: Record<string, any>) {
  if (inPractice()) return;
  try {
    let b: any = supabase.from(table).delete();
    for (const [k, v] of Object.entries(match)) b = b.eq(k, v);
    const { error } = await b; if (error) throw error;
  } catch (e) { if (!isNetworkError(e)) throw e; await enqueue({ table, op: "delete", match, ts: Date.now() }); }
}

// -----------------------------------------------------------------------------
// Team points. Every screen that changes a score should call safeAddPoints():
// the database adds the points itself (add_points(), v30), so two quick taps
// or two phones never overwrite each other's points the way
// `total_score: <number on my screen> + 1` did. Before v30 has run it falls
// back to the old writes, reading the latest total first. Offline, the change
// is queued and replayed like the other safe writes.
// -----------------------------------------------------------------------------
export type AddPoints = {
  p_team_id: string;
  p_points: number;
  p_reason?: string | null;
  p_itinerary_id?: string | null;
  p_contest_id?: string | null;
};

async function addPointsNow(a: AddPoints) {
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
  const msg = String(e?.message ?? e ?? "");
  return !e?.code || /fetch|network|load failed/i.test(msg);
}

/** Add (or with a negative number, take away) points. False = the database refused. */
export async function safeAddPoints(a: AddPoints): Promise<boolean> {
  if (inPractice()) return true; // pretend it worked: nothing is saved in practice
  try {
    await addPointsNow(a);
    return true;
  } catch (e) {
    if (!isNetworkError(e)) { console.error("Couldn't change the score", e); return false; }
    await enqueue({ table: "teams", op: "rpc", fn: "add_points", values: a, ts: Date.now() });
    return true;
  }
}
