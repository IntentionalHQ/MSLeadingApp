"use client";
import Link from "next/link";
import { useCallback, useSyncExternalStore } from "react";
import { supabase, safeInsert, safeUpdate } from "@/lib/supabase";
import { readCache, writeCache } from "@/lib/cache";
import type { Team } from "@/lib/types";

// Live team scores, shared by every phone and every component on this one.
//
// One store for the whole app (ScoreBar, ScoreCard, ...): one Supabase
// Realtime subscription on `teams` (needs supabase/v29_perf_realtime_teams.sql),
// a slow 20-second poll as a safety net (and the only source if that SQL
// hasn't run), plus a refresh when the app comes back to the front and when
// any screen fires TEAMS_CHANGED_EVENT after writing scores. It used to poll
// every 2 seconds on every screen. Last known scores are kept on the phone,
// so the bar shows numbers immediately instead of popping in.

export const TEAMS_CHANGED_EVENT = "teams-changed";
/** Call after writing team scores outside the store, so every screen refreshes now. */
export function notifyTeamsChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(TEAMS_CHANGED_EVENT));
}

const CACHE_KEY = "teams";
const POLL_MS = 20_000;

let teamsSnapshot: Team[] | null | undefined; // undefined = not read from cache yet
const listeners = new Set<() => void>();
let stopLive: (() => void) | null = null;

function getSnapshot(): Team[] | null {
  if (teamsSnapshot === undefined) teamsSnapshot = readCache<Team[]>(CACHE_KEY) ?? null;
  return teamsSnapshot;
}
function setSnapshot(next: Team[] | null) {
  teamsSnapshot = next;
  if (next) writeCache(CACHE_KEY, next);
  listeners.forEach((l) => l());
}

let loading: Promise<void> | null = null;
function loadTeams(): Promise<void> {
  // Several triggers at once (focus + realtime + event) share one request.
  if (loading) return loading;
  loading = (async () => {
    try {
      const { data, error } = await supabase.from("teams").select("*").order("name");
      if (!error) setSnapshot((data ?? []) as Team[]);
    } finally {
      loading = null;
    }
  })();
  return loading;
}

let debounce: ReturnType<typeof setTimeout> | null = null;
function loadSoon() {
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => { debounce = null; loadTeams(); }, 150);
}

function startLive(): () => void {
  loadTeams();
  const channel = supabase
    .channel(`teams:scores:${Date.now()}`) // fresh name: never reuse a channel that's still closing
    .on("postgres_changes", { event: "*", schema: "public", table: "teams" }, loadSoon)
    .subscribe();
  const poll = setInterval(() => {
    // Don't poll while the app is hidden: saves battery on a leader's phone.
    if (document.visibilityState === "visible") loadTeams();
  }, POLL_MS);
  const onVisible = () => { if (document.visibilityState === "visible") loadTeams(); };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", onVisible);
  window.addEventListener(TEAMS_CHANGED_EVENT, loadSoon);
  return () => {
    supabase.removeChannel(channel);
    clearInterval(poll);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", onVisible);
    window.removeEventListener(TEAMS_CHANGED_EVENT, loadSoon);
  };
}

// Switching tabs unmounts one score view and mounts the next in the same
// moment; keep the connection open a few seconds so that doesn't reconnect.
const LINGER_MS = 5_000;
let lingering: ReturnType<typeof setTimeout> | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (lingering) { clearTimeout(lingering); lingering = null; }
  if (!stopLive) stopLive = startLive();
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0 || lingering) return;
    lingering = setTimeout(() => {
      lingering = null;
      if (listeners.size === 0 && stopLive) { stopLive(); stopLive = null; }
    }, LINGER_MS);
  };
}

// null = still loading (and nothing saved on this phone) or couldn't load.
export function useTeams(): [Team[] | null, React.Dispatch<React.SetStateAction<Team[] | null>>] {
  const teams = useSyncExternalStore(subscribe, getSnapshot, () => null);
  const setTeams = useCallback<React.Dispatch<React.SetStateAction<Team[] | null>>>((next) => {
    const prev = getSnapshot();
    setSnapshot(typeof next === "function" ? (next as (p: Team[] | null) => Team[] | null)(prev) : next);
  }, []);
  return [teams, setTeams];
}

// Scores with − and + for the leading and game screens.
export default function ScoreBar() {
  const [teams, setTeams] = useTeams();

  const bump = async (team: Team, delta: number) => {
    // Optimistic update — persist offline if needed
    setTeams((prev) => prev && prev.map((t) => (t.id === team.id ? { ...t, total_score: t.total_score + delta } : t)));
    await safeInsert("score_events", { team_id: team.id, points: delta, reason: "Live tweak" });
    await safeUpdate("teams", { total_score: team.total_score + delta }, { id: team.id });
  };

  if (!teams || teams.length === 0) return null;

  return (
    // min-w: each team needs room for its name and score beside the − and +
    // buttons. Below it, the header wraps and the scores take their own row
    // (see TopNav), instead of squeezing names to nothing on 360 px phones.
    <div className="flex-1 min-w-[min(19rem,100%)] grid grid-cols-2 gap-1.5 max-w-md">
      {teams.map((t) => (
        <div key={t.id} className="flex items-center gap-1 min-w-0 rounded-full bg-raised border border-line2 pl-2.5 pr-0.5 py-0.5">
          <div className="flex-1 min-w-0 leading-tight">
            <div className="text-[11px] text-muted truncate"><span className="hidden sm:inline">{t.icon ? `${t.icon} ` : ""}</span>{t.name}</div>
            <div className="text-lg font-semibold tabular-nums">{t.total_score}</div>
          </div>
          <button onClick={() => bump(t, -1)} className="shrink-0 w-11 h-11 rounded-full bg-raised2 border border-line3 text-lg leading-none active:scale-95" aria-label={`${t.name} minus 1`}>−</button>
          <button onClick={() => bump(t, +1)} className="shrink-0 w-11 h-11 rounded-full bg-cream text-ink text-lg font-semibold leading-none active:scale-95" aria-label={`${t.name} plus 1`}>+</button>
        </div>
      ))}
    </div>
  );
}

// Read-only scores for the Today screen (changing points lives on Teams,
// Lead and the games).
export function ScoreCard() {
  const [teams] = useTeams();
  if (!teams || teams.length === 0) return null;
  const sorted = [...teams].sort((a, b) => b.total_score - a.total_score);
  const gap = sorted.length >= 2 ? sorted[0].total_score - sorted[1].total_score : 0;
  const note = sorted.length < 2 ? "" : gap === 0 ? "Tied" : `${sorted[0].name} lead by ${gap}`;
  const two = teams.length === 2;
  return (
    <Link href="/teams" className="flex items-center justify-between gap-3 px-5 py-3.5 rounded-[20px] border border-line2 bg-raised text-cream" aria-label={"Scores: " + teams.map((t) => `${t.name} ${t.total_score}`).join(", ") + ". Open Teams"}>
      {two ? (
        <>
          <Score t={teams[0]} />
          <span className="text-[13px] text-muted text-center">{note}</span>
          <Score t={teams[1]} right />
        </>
      ) : (
        <div className="flex flex-wrap gap-x-6 gap-y-2">{teams.map((t) => <Score key={t.id} t={t} />)}</div>
      )}
    </Link>
  );
}

function Score({ t, right }: { t: Team; right?: boolean }) {
  return (
    <span className={"flex flex-col gap-0.5 min-w-0 " + (right ? "items-end" : "")}>
      <span className="text-[13px] text-muted truncate">{t.name}</span>
      <span className="text-[30px] leading-none font-semibold tabular-nums">{t.total_score}</span>
    </span>
  );
}
