"use client";
// A Sunday's recap (the `summaries` row History shows): what was taught, the
// game(s) played, the winner, and each team's points. Shared by Lead, which
// saves it on its own when the last section is done, and Summary, where it
// can be read and edited later.
//
// A Sunday can be led more than once (two groups on one day). Each run gets
// its own recap: a saved one belongs to the run on now if it was saved after
// that run started (led_at). One from before that is an earlier run's, and is
// never written to again.
import { supabase } from "@/lib/supabase";
import { todayLocal } from "@/lib/dates";
import { gameLabel } from "@/lib/games";
import { loadFail, type LoadFail } from "@/components/LoadFailed";
import type { Itinerary, Team } from "@/lib/types";

export type Recap = {
  it: Itinerary;
  teams: Team[];
  gameNames: string[];
  winnerId: string | null;
  pointsEarned: Record<string, number>; // team id → points from this Sunday's score events
  verseCounts: Record<string, number>;  // team id → kids who recited the verse
  summaryId: string | null;             // the saved recap, once there is one
  notes: string;                        // "How did it go?"
};

export const gamePlayedText = (r: Pick<Recap, "gameNames">) => (r.gameNames.length ? r.gameNames.join(", ") : null);

export type SavedRow = { id: string; leader_notes: string | null; created_at: string };
const inRun = (at: string, ledAt: string | null) => !ledAt || Date.parse(at) >= Date.parse(ledAt);

/** A Sunday's saved recaps, newest first (the old double-save bug left some with copies). */
export const savedRecaps = (id: string) =>
  supabase.from("summaries").select("id, leader_notes, created_at").eq("itinerary_id", id).order("created_at", { ascending: false });

/**
 * Which scores, games and verse ticks belong to the run on now. All of them,
 * until an earlier run has saved its recap; from then on, only those since
 * this run started. However many runs there have been, only the last counts.
 */
export function thisRun(saved: SavedRow[], ledAt: string | null): (at: string) => boolean {
  const ranBefore = saved.some((r) => !inRun(r.created_at, ledAt));
  return (at) => !ranBefore || inRun(at, ledAt);
}

/**
 * Everything the recap shows, worked out from this Sunday's games, scores and
 * verse checks. When an earlier run already has its recap, only what happened
 * since this run started counts.
 *
 * ledAt: when this run started, if the caller knows better than the database
 * (Lead does while a restart is still waiting to be sent).
 */
export async function loadRecap(id: string, opts: { ledAt?: string | null } = {}): Promise<{ recap: Recap } | { fail: Exclude<LoadFail, ""> }> {
  const [{ data: it, error }, t, g, recs, events, students, existing] = await Promise.all([
    supabase.from("itineraries").select("*").eq("id", id).maybeSingle(),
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
  if (t.error || g.error || recs.error || events.error || students.error || existing.error) return { fail: "error" };

  const ledAt = opts.ledAt ?? (it as Itinerary).led_at;
  const saved = (existing.data ?? []) as SavedRow[];
  const mine = saved.find((r) => inRun(r.created_at, ledAt));
  const counts = thisRun(saved, ledAt);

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
    recap: {
      it: { ...(it as Itinerary), led_at: ledAt },
      teams: (t.data ?? []) as Team[],
      gameNames: games.map((x) => gameLabel(x.game_type)),
      winnerId: games[0]?.winner_team_id ?? null,
      pointsEarned, verseCounts,
      summaryId: mine?.id ?? null,
      notes: mine?.leader_notes ?? "",
    },
  };
}

/**
 * Saves the recap: one row per run of a Sunday, updated if it's already there
 * (a second save never adds a duplicate to History). Returns the row's id.
 *
 * finishedAt: when this run finished, on this phone's clock. It's what the
 * saved recap is dated by, so a run started right after it, on the same clock,
 * can't mistake it for its own.
 *
 * kept: true with an error means the database allows one recap per Sunday
 * (supabase/v34) and an earlier run has it. That one is left alone.
 *
 * Updating a row that's already saved keeps its stored team points (the totals
 * and verse counts as they were that Sunday) unless refreshScores is set,
 * which is only for finishing the Sunday again on Lead. Saving later used to
 * overwrite them with today's totals (all 0 after End Season).
 */
export async function saveRecap(r: Recap, notes: string = r.notes, opts: { refreshScores?: boolean; finishedAt?: string | null } = {}): Promise<{ id: string | null; error: unknown; kept?: boolean }> {
  const team_points: Record<string, unknown> = {};
  for (const t of r.teams) {
    team_points[t.id] = {
      name: t.name,
      points_this_group: r.pointsEarned[t.id] ?? 0,
      memory_verse_success: r.verseCounts[t.id] ?? 0,
      new_total: t.total_score,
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
  // This run's row, if another phone (or an earlier visit) saved it since we looked.
  const findMine = async () => {
    const { data, error } = await savedRecaps(r.it.id);
    return { id: ((data ?? []) as SavedRow[]).find((x) => inRun(x.created_at, r.it.led_at))?.id ?? null, error };
  };
  const update = async (id: string) => {
    const values = { ...row };
    if (!opts.refreshScores) delete values.team_points;
    const { error } = await supabase.from("summaries").update(values).eq("id", id);
    return { id, error };
  };
  if (r.summaryId) return update(r.summaryId);
  const found = await findMine();
  if (found.error) return { id: null, error: found.error };
  if (found.id) return update(found.id);
  const { data, error } = await supabase.from("summaries")
    .insert(opts.finishedAt ? { ...row, created_at: opts.finishedAt } : row).select("id").single();
  if (error?.code === "23505") { // one recap per Sunday (v34), and it's taken
    const again = await findMine(); // by this run, from another phone a moment ago?
    return again.id ? update(again.id) : { id: null, error, kept: true };
  }
  return { id: (data as { id: string } | null)?.id ?? null, error };
}

/** Just the "How did it go?" notes, as they're typed. */
export async function saveRecapNotes(summaryId: string, notes: string) {
  return supabase.from("summaries").update({ leader_notes: notes.trim() || null }).eq("id", summaryId);
}
