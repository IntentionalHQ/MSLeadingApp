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

// Awards already added by a save that then failed part way, by game result:
// tapping Save again adds only the rest (it used to add the first team's
// points a second time). Forgotten once the save goes through, or after 30
// minutes, so a new game with the same score is saved in full.
const partial = new Map<string, { at: number; done: Set<number> }>();
const RETRY_FOR = 30 * 60 * 1000;

/**
 * Adds each award (zero-point ones skipped) and records the result.
 * Returns false when nothing was saved and the leader can try again; true
 * once the points are in (an alert explains if only the result row failed).
 */
export async function saveGame(itineraryId: string | null, awards: Award[], result: Record<string, unknown>): Promise<boolean> {
  // Practice Sunday: play it all the way through, save nothing.
  if (inPractice()) { showToast("Practice game: nothing was saved."); return true; }
  const key = JSON.stringify([itineraryId, awards, result]);
  const already = saving.get(key); // a very fast double tap: one save, one answer
  if (already) return already;
  const save = saveOnce(key, itineraryId, awards, result).finally(() => saving.delete(key));
  saving.set(key, save);
  return save;
}
const saving = new Map<string, Promise<boolean>>();

async function saveOnce(key: string, itineraryId: string | null, awards: Award[], result: Record<string, unknown>): Promise<boolean> {
  for (const [k, v] of partial) if (Date.now() - v.at > RETRY_FOR) partial.delete(k);
  const before = partial.get(key) ?? { at: Date.now(), done: new Set<number>() };
  for (const [i, a] of awards.entries()) {
    if (!a.points || before.done.has(i)) continue;
    const ok = await safeAddPoints({ p_team_id: a.teamId, p_points: a.points, p_reason: a.reason, p_itinerary_id: itineraryId });
    if (!ok) {
      if (before.done.size) partial.set(key, before);
      alert("Couldn't save the points. Check you're signed in and try again.");
      return false;
    }
    before.done.add(i);
  }
  partial.delete(key);
  try {
    await safeInsert("game_results", { itinerary_id: itineraryId, ...result });
  } catch (e) {
    console.error("Couldn't record the game result", e);
    alert("The points are saved, but the game result didn't record.");
  }
  notifyTeamsChanged();
  return true;
}
