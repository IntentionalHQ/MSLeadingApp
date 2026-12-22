"use client";
// Saving a finished game: team points plus the game_results row.
//
// Every game used to save on its own, and between them they had three bugs:
//  - four games (Auction, Hangman, Pictionary, Price Is Right) only logged a
//    score_event and never added the points to the team's total;
//  - the rest wrote `total_score: <total when the game opened> + points`,
//    wiping any points the score bar or another phone added during the game;
//  - none checked for errors, so a failed save still said "Saved ✓".
// Points now go through safeAddPoints() (the database adds them, and they
// queue when offline), and a refused save tells the leader so they can retry.
import { safeAddPoints, safeInsert } from "@/lib/supabase";
import { notifyTeamsChanged } from "@/components/ScoreBar";
import { inPractice } from "@/lib/practice";
import { showToast } from "@/components/Toast";

export type Award = { teamId: string; points: number; reason: string };

/**
 * Adds each award (zero-point ones skipped) and records the result.
 * Returns false when nothing was saved and the leader can try again; true
 * once the points are in (an alert explains if only the result row failed).
 */
export async function saveGame(itineraryId: string | null, awards: Award[], result: Record<string, unknown>): Promise<boolean> {
  // Practice Sunday: play it all the way through, save nothing.
  if (inPractice()) { showToast("Practice game: nothing was saved."); return true; }
  for (const a of awards) {
    if (!a.points) continue;
    const ok = await safeAddPoints({ p_team_id: a.teamId, p_points: a.points, p_reason: a.reason, p_itinerary_id: itineraryId });
    if (!ok) {
      alert("Couldn't save the points. Check you're signed in and try again.");
      return false;
    }
  }
  try {
    await safeInsert("game_results", { itinerary_id: itineraryId, ...result });
  } catch (e) {
    console.error("Couldn't record the game result", e);
    alert("The points are saved, but the game result didn't record.");
  }
  notifyTeamsChanged();
  return true;
}
