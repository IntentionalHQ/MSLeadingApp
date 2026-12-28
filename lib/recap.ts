"use client";
// A service's recap (the `summaries` row History shows): what was taught, the
// game(s) played, the winner, and each team's points.
//
// One plan can run at several times on a Sunday, and each service has its own
// recap, holding only what happened during it (lib/services). The row is also
// how every phone knows a service was ended: `ended_at` is set. Lead saves it
// when somebody taps End, or when the first phone opens the plan after a
// service nobody ended. Summary can write one early, and edit it later.
//
// Before supabase/v37 has run there is nowhere to keep which service a recap is
// for: it's saved without, and goes by the time it was saved, as before.
import { supabase } from "@/lib/supabase";
import { todayLocal } from "@/lib/dates";
import { gameLabel } from "@/lib/games";
import { loadFail, type LoadFail } from "@/components/LoadFailed";
import { momentAt, servicesOf, type RecapMark, type Service } from "@/lib/services";
import type { Itinerary, Section, Team } from "@/lib/types";

export type Recap = {
  it: Itinerary;
  service: Service | null;              // null: the plan has no date or start time
  teams: Team[];
  gameNames: string[];
  winnerId: string | null;
  pointsEarned: Record<string, number>; // team id → points scored during this service
  verseCounts: Record<string, number>;  // team id → kids who recited the verse
  totals: Record<string, number>;       // team id → its total when the service ended (or now)
  summaryId: string | null;             // the saved recap, once there is one
  notes: string;                        // "How did it go?"
};

export type SavedRecap = RecapMark & { leader_notes: string | null };

export const gamePlayedText = (r: Pick<Recap, "gameNames">) => (r.gameNames.length ? r.gameNames.join(", ") : null);

/** A Sunday's saved recaps, newest first. (`*`: the service columns aren't there before v37.) */
export const savedRecaps = (id: string) =>
  supabase.from("summaries").select("*").eq("itinerary_id", id).order("created_at", { ascending: false });

const midnight = (date: string | null) => new Date(`${date ?? todayLocal()}T00:00:00`).getTime();

/**
 * Which points, games and verse ticks count, and the recap they go with.
 * With no service (no date or time on the plan) that's everything since the
 * last recap from an earlier day.
 */
export function windowOf(it: Itinerary, service: Service | null, saved: SavedRecap[]): { mine: SavedRecap | undefined; counts: (at: string) => boolean } {
  if (service) {
    return {
      mine: saved.find((r) => r.id === service.recapId),
      counts: (at) => Date.parse(at) >= service.open && Date.parse(at) < service.close,
    };
  }
  const day = midnight(it.scheduled_date);
  const before = saved.find((r) => Date.parse(r.created_at) < day);
  const since = before ? Date.parse(before.created_at) : -Infinity;
  return { mine: saved.find((r) => Date.parse(r.created_at) >= day), counts: (at) => Date.parse(at) >= since };
}

/** Everything a recap shows, worked out from this service's games, scores and verse checks. */
export async function loadRecap(id: string, pick: (services: Service[]) => Service | null): Promise<{ recap: Recap; services: Service[] } | { fail: Exclude<LoadFail, ""> }> {
  const [{ data: it, error }, secs, t, g, recs, events, students, existing] = await Promise.all([
    supabase.from("itineraries").select("*").eq("id", id).maybeSingle(),
    supabase.from("itinerary_sections").select("duration_minutes").eq("itinerary_id", id),
    supabase.from("teams").select("*").order("name"),
    supabase.from("game_results").select("*").eq("itinerary_id", id).order("played_at", { ascending: false }),
    supabase.from("memory_verse_recites").select("student_id, created_at").eq("itinerary_id", id),
    supabase.from("score_events").select("team_id, points, created_at").eq("itinerary_id", id),
    supabase.from("students").select("id, team_id"),
    savedRecaps(id),
  ]);
  const fail = loadFail(error, it);
  if (fail) return { fail };
  // A recap built from half the data would be saved over a good one: treat any failed read as offline.
  if (secs.error || t.error || g.error || recs.error || events.error || students.error || existing.error) return { fail: "error" };

  const saved = (existing.data ?? []) as SavedRecap[];
  const services = servicesOf(it as Itinerary, (secs.data ?? []) as Pick<Section, "duration_minutes">[], saved, endedHere(id));
  const service = pick(services);
  const { mine, counts } = windowOf(it as Itinerary, service, saved);
  const teams = (t.data ?? []) as Team[];

  // Saved some time after the service: take off what's been scored since, so
  // the totals are the ones the kids saw.
  const totals: Record<string, number> = Object.fromEntries(teams.map((x) => [x.id, x.total_score]));
  if (service && service.close < Date.now()) {
    const since = await supabase.from("score_events").select("team_id, points").gte("created_at", new Date(service.close).toISOString());
    if (since.error) return { fail: "error" };
    for (const e of (since.data ?? []) as { team_id: string; points: number }[]) if (e.team_id in totals) totals[e.team_id] -= e.points;
  }

  const teamOf = new Map(((students.data ?? []) as { id: string; team_id: string | null }[]).map((s) => [s.id, s.team_id]));
  const verseCounts: Record<string, number> = {};
  for (const r of (recs.data ?? []) as { student_id: string; created_at: string }[]) {
    if (!counts(r.created_at)) continue;
    const team = teamOf.get(r.student_id);
    if (team) verseCounts[team] = (verseCounts[team] ?? 0) + 1;
  }
  const pointsEarned: Record<string, number> = {};
  for (const e of (events.data ?? []) as { team_id: string; points: number; created_at: string }[]) {
    if (counts(e.created_at)) pointsEarned[e.team_id] = (pointsEarned[e.team_id] ?? 0) + e.points;
  }
  const games = ((g.data ?? []) as { game_type: string; winner_team_id: string | null; played_at: string }[]).filter((x) => counts(x.played_at));
  return {
    services,
    recap: {
      it: it as Itinerary,
      service, teams,
      gameNames: games.map((x) => gameLabel(x.game_type)),
      winnerId: games[0]?.winner_team_id ?? null,
      pointsEarned, verseCounts, totals,
      summaryId: mine?.id ?? null,
      notes: mine?.leader_notes ?? "",
    },
  };
}

// PGRST204: the API doesn't know that column, so v37 hasn't run.
const noColumn = (e: { code?: string } | null) => e?.code === "PGRST204" || e?.code === "42703";

/**
 * Saves the recap: one row per service, updated if it's already there (a
 * second save never adds a duplicate to History). Returns the row's id.
 *
 * endedAt: ends the service for every phone, as of then, and refreshes the
 * points. Without it (Summary) the service carries on, and a row that's
 * already saved keeps its points: saving later used to overwrite them with
 * today's totals (all 0 after End Season).
 */
export async function saveRecap(r: Recap, notes: string = r.notes, opts: { endedAt?: string } = {}): Promise<{ id: string | null; error: unknown }> {
  const team_points: Record<string, unknown> = {};
  for (const t of r.teams) {
    team_points[t.id] = {
      name: t.name,
      points_this_group: r.pointsEarned[t.id] ?? 0,
      memory_verse_success: r.verseCounts[t.id] ?? 0,
      new_total: r.totals[t.id] ?? t.total_score,
    };
  }
  const row: Record<string, unknown> = {
    itinerary_id: r.it.id,
    date: r.it.scheduled_date ?? todayLocal(),
    lesson_title: r.it.lesson_title, bible_passage: r.it.bible_passage, memory_verse: r.it.memory_verse,
    game_played: gamePlayedText(r),
    winning_team_id: r.winnerId,
    team_points,
    leader_notes: notes.trim() || null,
  };
  const filed = { ...(r.service && { service_start: r.service.key }), ...(r.service && opts.endedAt && { ended_at: opts.endedAt }) };

  const update = async (id: string) => {
    const values = { ...row };
    if (!opts.endedAt) delete values.team_points;
    let { error } = await supabase.from("summaries").update({ ...values, ...filed }).eq("id", id);
    if (noColumn(error)) ({ error } = await supabase.from("summaries").update(values).eq("id", id));
    return { id, error };
  };
  // This service's row, if another phone saved it since we looked.
  const findMine = async () => {
    const { data, error } = await savedRecaps(r.it.id);
    if (error) return { id: null, error };
    const saved = (data ?? []) as SavedRecap[];
    const row = r.service
      ? saved.find((x) => x.service_start && Date.parse(x.service_start) === r.service!.start)
      : windowOf(r.it, null, saved).mine;
    return { id: row?.id ?? null, error: null };
  };

  if (r.summaryId) return update(r.summaryId);
  const found = await findMine();
  if (found.error) return { id: null, error: found.error };
  if (found.id) return update(found.id);
  const dated = opts.endedAt ? { ...row, created_at: opts.endedAt } : row;
  let { data, error } = await supabase.from("summaries").insert({ ...dated, ...filed }).select("id").single();
  if (noColumn(error)) ({ data, error } = await supabase.from("summaries").insert(dated).select("id").single());
  if (error?.code === "23505") { // another phone got there a moment ago
    const again = await findMine();
    if (again.id) return update(again.id);
  }
  return { id: (data as { id: string } | null)?.id ?? null, error };
}

/** Just the "How did it go?" notes, as they're typed. */
export async function saveRecapNotes(summaryId: string, notes: string) {
  return supabase.from("summaries").update({ leader_notes: notes.trim() || null }).eq("id", summaryId);
}

// ---------------------------------------------------------------------------
// Ending a service. Kept on this phone until its recap has saved, so ending on
// bad Wi-Fi still moves this phone's clock on, and the recap is sent later.
// ---------------------------------------------------------------------------
const endedKey = (id: string) => `msl-ended:${id}`;
export function endedHere(id: string): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(endedKey(id)) ?? "{}") ?? {}; } catch { return {}; }
}
function keepEnded(id: string, service: string, at: string | null) {
  const all = endedHere(id);
  if (at) all[service] = at; else delete all[service];
  try {
    if (Object.keys(all).length) localStorage.setItem(endedKey(id), JSON.stringify(all));
    else localStorage.removeItem(endedKey(id));
  } catch { /* storage blocked: it still saves if there's a connection */ }
}

const pickKey = (key: string) => (services: Service[]) => services.find((s) => s.key === key) ?? null;

/** Marks a service ended on this phone. saveEnded() tells everyone else. */
export const markEnded = (id: string, service: Service) => keepEnded(id, service.key, new Date().toISOString());

type SaveAnswer = { recap: Recap } | { error: unknown };
const saving = new Map<string, Promise<SaveAnswer>>();

/** Saves an ended service's recap, which ends it for every phone. */
export function saveEnded(id: string, key: string): Promise<SaveAnswer> {
  const slot = `${id}|${key}`;
  const already = saving.get(slot); // the page and catchUp can both ask at once
  if (already) return already;
  const save = saveEndedNow(id, key).catch((error): SaveAnswer => ({ error })).finally(() => saving.delete(slot));
  saving.set(slot, save);
  return save;
}
async function saveEndedNow(id: string, key: string): Promise<SaveAnswer> {
  const out = await loadRecap(id, pickKey(key));
  if ("fail" in out) return { error: out.fail };
  if (!out.recap.service) return { error: "that time is no longer on the plan" };
  const res = await saveRecap(out.recap, out.recap.notes, { endedAt: new Date(out.recap.service.close - 1).toISOString() });
  if (res.error) return { error: res.error };
  keepEnded(id, key, null);
  return { recap: { ...out.recap, summaryId: res.id } };
}

/** Undo: the service carries on. Its recap stays (notes and all) and is refreshed when it ends again. */
export async function reopenService(id: string, service: Service, recapId: string | null): Promise<{ error: unknown }> {
  const onItsWay = await saving.get(`${id}|${service.key}`); // undone before its recap had saved
  if (onItsWay && "recap" in onItsWay) recapId = onItsWay.recap.summaryId;
  if (recapId) {
    const { error } = await supabase.from("summaries").update({ service_start: service.key, ended_at: null }).eq("id", recapId);
    if (error) return { error };
  }
  keepEnded(id, service.key, null);
  return { error: null };
}

const CATCH_UP_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Saves the recap of any service that finished without one: nobody tapped End,
 * or the phone that did had no connection. Only from the last week, and only
 * if it really ran (Lead was open, or something was scored): a cancelled
 * Sunday gets no recap. Returns whether anything was saved.
 */
export async function catchUp(it: Itinerary, services: Service[], saved: SavedRecap[]): Promise<boolean> {
  const now = Date.now(), here = endedHere(it.id);
  let any = false;
  for (const s of services) {
    if (s.close > now || now - s.auto > CATCH_UP_MS || (s.ended && !here[s.key])) continue;
    const led = it.led_at ? Date.parse(it.led_at) : null;
    let ran = !!here[s.key] || saved.some((r) => r.id === s.recapId) || (led !== null && led >= s.open && led >= s.start && led <= s.auto);
    if (!ran) {
      const out = await loadRecap(it.id, pickKey(s.key));
      if ("fail" in out) continue;
      ran = out.recap.gameNames.length > 0 || Object.keys(out.recap.pointsEarned).length > 0 || Object.keys(out.recap.verseCounts).length > 0;
    }
    if (ran && !("error" in (await saveEnded(it.id, s.key)))) any = true;
  }
  return any;
}

/** The service a recap page should open on: the one asked for, else the latest that has begun. */
export const pickService = (key: string | null) => (services: Service[]): Service | null => {
  const asked = services.find((s) => s.key === key);
  if (asked) return asked;
  const m = momentAt(services, Date.now());
  return m.phase === "before" && m.prev ? m.prev : m.service;
};
