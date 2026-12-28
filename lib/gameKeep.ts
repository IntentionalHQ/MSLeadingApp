"use client";
// Keep a game going when the leader leaves it: back to Lead for the timer,
// a phone call, a phone that closed the app to save memory. Every game used
// to start again from 0–0. The game in progress is remembered on this phone
// (per game and per Sunday) until it's saved or finished, or for three hours,
// so next week starts fresh.
import { useEffect, useRef } from "react";
import { supabase } from "@/lib/supabase";
import { clearCacheKey, readCache, writeCache } from "@/lib/cache";
import { showToast } from "@/components/Toast";
import type { Question, Team } from "@/lib/types";

const KEEP_MS = 3 * 60 * 60 * 1000;
type Kept<T> = { at: number; game: T };

/**
 * `now` is everything needed to carry on, `playing` whether there's a game
 * worth keeping. On opening, `restore` gets what was kept (put it back in
 * state). `startOver` runs if the leader would rather have a new game.
 */
export function useKeepGame<T extends object>(name: string, itineraryId: string | null, now: T, playing: boolean, restore: (was: T) => void, startOver: () => void) {
  const key = `game:${name}:${itineraryId ?? "any"}`;
  const opened = useRef(false);
  const startOverRef = useRef(startOver);
  startOverRef.current = startOver;
  const json = playing ? JSON.stringify(now) : null;

  useEffect(() => {
    if (!opened.current) return; // first render: nothing restored yet
    if (json === null) clearCacheKey(key);
    else writeCache<Kept<T>>(key, { at: Date.now(), game: JSON.parse(json) });
  }, [json, key]);

  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    const kept = readCache<Kept<T>>(key);
    if (!kept) return;
    if (Date.now() - kept.at > KEEP_MS) { clearCacheKey(key); return; }
    restore(kept.game);
    showToast("Picked up where you left off.", { undo: () => startOverRef.current(), undoLabel: "Start over" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** The teams the score bar last showed, so a game opens with them at once. */
export const savedTeams = () => readCache<Team[]>("teams") ?? [];

// The question bank by difficulty, read once per visit. Baseball and Auction
// read it again for every question: a wait each time, and on bad Wi-Fi "no
// more questions" when the bank was full.
const bank = new Map<string, { at: number; rows: Promise<Question[] | null> }>();
const BANK_MS = 15 * 60 * 1000;

/** Active questions of one difficulty; null when they couldn't be read. */
export function questionsFor(difficulty: Question["difficulty"]): Promise<Question[] | null> {
  const have = bank.get(difficulty);
  if (have && Date.now() - have.at < BANK_MS) return have.rows;
  const rows = (async () => {
    const { data, error } = await supabase.from("questions").select("*").eq("difficulty", difficulty).eq("active", true).limit(200);
    if (error) { bank.delete(difficulty); return null; } // ask again next time
    return (data ?? []) as Question[];
  })();
  bank.set(difficulty, { at: Date.now(), rows });
  return rows;
}
