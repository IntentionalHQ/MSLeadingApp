"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { supabase, safeAddPoints, pointsSending, pointsSent, pointsSettled, withWaitingPoints } from "@/lib/supabase";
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
export function loadTeams(): Promise<void> {
  // Several triggers at once (focus + realtime + event) share one request.
  if (loading) return loading;
  loading = (async () => {
    try {
      const sent = pointsSent();
      const { data, error } = await supabase.from("teams").select("*").order("name");
      if (error) return;
      const totals = await withWaitingPoints((data ?? []) as Team[]);
      // A tap was on its way while this was read, so it may or may not be
      // counted here. Keep the number on screen and read again once it's in.
      if (sent !== pointsSent() || pointsSending()) pointsSettled().then(loadSoon);
      else setSnapshot(totals);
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

// Scores for the leading and game screens. The header only shows them: a
// − or + one stray tap from a kid's score was too easy to hit mid-lesson.
// Tap a team to open the score panel.
export default function ScoreBar() {
  const [teams, setTeams] = useTeams();
  const [openId, setOpenId] = useState<string | null>(null);

  if (!teams || teams.length === 0) return null;
  const open = openId ? teams.find((t) => t.id === openId) : undefined;

  return (
    <>
      <div className="flex-1 min-w-0 grid gap-1.5 max-w-md" style={{ gridTemplateColumns: `repeat(${Math.min(teams.length, 4)}, minmax(0, 1fr))` }}>
        {teams.map((t) => (
          <button key={t.id} type="button" onClick={() => setOpenId(t.id)}
            aria-label={`${t.name}: ${t.total_score} points. Change score`} aria-haspopup="dialog"
            className="flex flex-col items-start justify-center min-w-0 min-h-[44px] rounded-2xl bg-raised border border-line2 px-3 py-1 text-left leading-tight active:scale-[.98] transition-transform">
            <span className="w-full text-[11px] text-muted truncate"><span className="hidden sm:inline">{t.icon ? `${t.icon} ` : ""}</span>{t.name}</span>
            <span className="text-lg font-semibold tabular-nums">{t.total_score}</span>
          </button>
        ))}
      </div>
      {open && (
        <ScorePanel team={open} defaultReason="Live tweak" onClose={() => setOpenId(null)}
          onChanged={(delta) => setTeams((prev) => prev && prev.map((t) => (t.id === open.id ? { ...t, total_score: t.total_score + delta } : t)))} />
      )}
    </>
  );
}

/**
 * A bottom sheet for one team: −1, +1, +5, an optional reason, and Undo for
 * the last change made here. The reason only applies while the panel is open
 * (on Teams it used to stick to every later tap). Undo adds the opposite
 * points as a new entry, so the score history stays honest.
 * Rendered into <body>: the sticky header's backdrop blur would otherwise
 * trap a fixed sheet inside the header.
 */
export function ScorePanel({ team, onClose, onChanged, defaultReason = null, contestId = null }: {
  team: Team;
  onClose: () => void;
  /** Called at once with the change, before it's saved (for an instant total). */
  onChanged?: (delta: number) => void;
  defaultReason?: string | null;
  contestId?: string | null;
}) {
  const [reason, setReason] = useState("");
  // On a Sunday's screens (/itineraries/<id>/lead, /verse, /games/…) the
  // points belong to that Sunday, so its recap counts them in "Points today".
  const path = usePathname() || "";
  const itineraryId = /^\/itineraries\/([0-9a-f-]{36})\//i.exec(path)?.[1] ?? null;
  const [last, setLast] = useState<{ delta: number; reason: string | null } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // The buttons stay live while a tap saves: every tap counts, however quick
  // (the database adds each one itself).
  const change = async (delta: number, why: string | null, undoing = false) => {
    setError("");
    setLast(undoing ? null : { delta, reason: why });
    onChanged?.(delta);
    const ok = await safeAddPoints({ p_team_id: team.id, p_points: delta, p_reason: why, p_contest_id: contestId, p_itinerary_id: itineraryId });
    notifyTeamsChanged(); // also puts the right total back if the save failed
    if (!ok) { setLast(null); setError("Couldn't change the score. Check you're signed in and try again."); }
  };

  const give = (delta: number) => change(delta, reason.trim() || defaultReason);
  // Same wording as Teams uses, so Teams can tell which change this took back.
  const undo = () => last && change(-last.delta, `Undo: ${last.reason ?? signed(last.delta)}`.slice(0, 200), true);
  const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

  return createPortal(
    <div className="safe-overlay safe-sheet fixed inset-0 z-[70] flex items-end sm:items-center sm:justify-center bg-black/60" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Change ${team.name}'s score`}
        className="max-h-full overflow-y-auto w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl border border-line2 bg-raised p-4 space-y-3 shadow-2xl"
        style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm text-muted break-words">{team.icon ? `${team.icon} ` : ""}{team.name}</div>
            <div className="text-4xl font-semibold tabular-nums leading-tight">{team.total_score}</div>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost !px-4">Done</button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={() => give(-1)} className="btn btn-ghost btn-lg">−1</button>
          <button type="button" onClick={() => give(1)} className="btn btn-ghost btn-lg">+1</button>
          <button type="button" onClick={() => give(5)} className="btn btn-primary btn-lg">+5</button>
        </div>
        <div>
          <label htmlFor={`reason-${team.id}`}>Reason (optional)</label>
          <input id={`reason-${team.id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120}
            placeholder="e.g. Answered a bonus question" autoComplete="off" />
        </div>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        {last && (
          <div role="status" className="flex items-center justify-between gap-3 rounded-2xl bg-raised2 border border-line3 pl-4 pr-1.5 py-1">
            <span className="text-sm min-w-0 break-words">{team.name} {signed(last.delta)}{last.reason ? ` · ${last.reason}` : ""}</span>
            <button type="button" onClick={undo}
              className="shrink-0 min-h-[44px] px-4 rounded-xl text-sm font-semibold underline underline-offset-4 hover:bg-hover">Undo</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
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
