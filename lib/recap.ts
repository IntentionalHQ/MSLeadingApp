"use client";
// A Sunday's recap (the `summaries` row History shows): what was taught, the
// game(s) played, the winner, and each team's points. Shared by Lead, which
// saves it on its own when the last section is done, and Summary, where it
// can be read and edited later.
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

/** Everything the recap shows, worked out from this Sunday's games, scores and verse checks. */
export async function loadRecap(id: string): Promise<{ recap: Recap } | { fail: Exclude<LoadFail, ""> }> {
  const [{ data: it, error }, t, g, recs, events, students, existing] = await Promise.all([
    supabase.from("itineraries").select("*").eq("id", id).maybeSingle(),
    supabase.from("teams").select("*").order("name"),
    supabase.from("game_results").select("*").eq("itinerary_id", id).order("played_at", { ascending: false }),
    supabase.from("memory_verse_recites").select("student_id").eq("itinerary_id", id),
    supabase.from("score_events").select("team_id, points").eq("itinerary_id", id),
    supabase.from("students").select("id, team_id"),
    // Newest first: Sundays saved twice by the old bug have duplicates, and History shows the newest.
    supabase.from("summaries").select("id, leader_notes").eq("itinerary_id", id).order("created_at", { ascending: false }).limit(1),
  ]);
  const fail = loadFail(error, it);
  if (fail) return { fail };
  // A recap built from half the data would be saved over a good one: treat any failed read as offline.
  if (t.error || g.error || recs.error || events.error || students.error || existing.error) return { fail: "error" };

  const teamOf = new Map(((students.data ?? []) as { id: string; team_id: string | null }[]).map((s) => [s.id, s.team_id]));
  const verseCounts: Record<string, number> = {};
  for (const r of (recs.data ?? []) as { student_id: string }[]) {
    const team = teamOf.get(r.student_id);
    if (team) verseCounts[team] = (verseCounts[team] ?? 0) + 1;
  }
  const pointsEarned: Record<string, number> = {};
  for (const e of (events.data ?? []) as { team_id: string; points: number }[]) pointsEarned[e.team_id] = (pointsEarned[e.team_id] ?? 0) + e.points;
  const games = (g.data ?? []) as { game_type: string; winner_team_id: string | null }[];
  const row = (existing.data ?? [])[0] as { id: string; leader_notes: string | null } | undefined;
  return {
    recap: {
      it: it as Itinerary,
      teams: (t.data ?? []) as Team[],
      gameNames: games.map((x) => gameLabel(x.game_type)),
      winnerId: games[0]?.winner_team_id ?? null,
      pointsEarned, verseCounts,
      summaryId: row?.id ?? null,
      notes: row?.leader_notes ?? "",
    },
  };
}

/**
 * Saves the recap: one row per Sunday, updated if it's already there (a second
 * save never adds a duplicate to History). Returns the row's id.
 *
 * Updating a row that's already saved keeps its stored team points (the totals
 * and verse counts as they were that Sunday) unless refreshScores is set,
 * which is only for finishing the Sunday again on Lead. Saving later used to
 * overwrite them with today's totals (all 0 after End Season).
 */
export async function saveRecap(r: Recap, notes: string = r.notes, opts: { refreshScores?: boolean } = {}): Promise<{ id: string | null; error: unknown }> {
  const team_points: Record<string, unknown> = {};
  for (const t of r.teams) {
    team_points[t.id] = {
      name: t.name,
      points_this_group: r.pointsEarned[t.id] ?? 0,
      memory_verse_success: r.verseCounts[t.id] ?? 0,
      new_total: t.total_score,
    };
  }
  const row = {
    itinerary_id: r.it.id,
    date: r.it.scheduled_date ?? todayLocal(),
    lesson_title: r.it.lesson_title, bible_passage: r.it.bible_passage, memory_verse: r.it.memory_verse,
    game_played: gamePlayedText(r),
    winning_team_id: r.winnerId,
    team_points,
    leader_notes: notes.trim() || null,
  };
  let id = r.summaryId;
  if (!id) {
    // Another phone (or an earlier visit) may have saved it since we looked.
    const { data, error } = await supabase.from("summaries").select("id").eq("itinerary_id", r.it.id)
      .order("created_at", { ascending: false }).limit(1);
    if (error) return { id: null, error };
    id = (data ?? [])[0]?.id ?? null;
  }
  if (id) {
    const update: Partial<typeof row> = { ...row };
    if (!opts.refreshScores) delete update.team_points;
    const { error } = await supabase.from("summaries").update(update).eq("id", id);
    return { id, error };
  }
  const { data, error } = await supabase.from("summaries").insert(row).select("id").single();
  return { id: (data as { id: string } | null)?.id ?? null, error };
}

/** Just the "How did it go?" notes, as they're typed. */
export async function saveRecapNotes(summaryId: string, notes: string) {
  return supabase.from("summaries").update({ leader_notes: notes.trim() || null }).eq("id", summaryId);
}
