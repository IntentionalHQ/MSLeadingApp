"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useTeams } from "@/components/ScoreBar";
import { supabase } from "@/lib/supabase";
import type { Team } from "@/lib/types";

// Scoreboard for the room TV: open it on a laptop or phone that's cast to the
// TV. Read-only. Team mascots, names and scores, as big as the screen allows,
// so the back row can read them. Live through the same store as the score bar
// (Realtime on `teams`, a 20-second poll as backup). When a team's score
// changes it lights up for a few seconds with the points that landed.
//
// It covers the whole window itself (like the cue card presenter), so the
// header and tabs underneath don't show.

const FLASH_MS = 3500;

export default function ScoreboardPage() {
  const [teams] = useTeams();
  const [season, setSeason] = useState<string | null>(null);
  const [flash, setFlash] = useState<Record<string, number>>({}); // team id → points that just landed
  const last = useRef<Map<string, number> | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [full, setFull] = useState(false);
  const [canFull, setCanFull] = useState(false); // read after mount: the server has no document

  // The active season's name for the top line. Nothing if it can't be read.
  useEffect(() => {
    supabase.from("contests").select("name").eq("status", "active").order("created_at", { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => setSeason((data as { name: string } | null)?.name ?? null));
  }, []);

  // Spot score changes (not the first load) and light the team up.
  useEffect(() => {
    if (!teams) return;
    const prev = last.current;
    last.current = new Map(teams.map((t) => [t.id, t.total_score]));
    if (!prev) return;
    for (const t of teams) {
      const before = prev.get(t.id);
      if (before === undefined || before === t.total_score) continue;
      const delta = t.total_score - before;
      setFlash((f) => ({ ...f, [t.id]: (f[t.id] ?? 0) + delta }));
      clearTimeout(timers.current.get(t.id));
      timers.current.set(t.id, setTimeout(() => setFlash((f) => { const n = { ...f }; delete n[t.id]; return n; }), FLASH_MS));
    }
  }, [teams]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // Keep the screen on, no page scroll behind the board.
  useEffect(() => {
    let lock: { release?: () => void } | null = null;
    const grab = async () => { try { lock = await (navigator as any).wakeLock?.request("screen"); } catch {} };
    grab();
    const onVis = () => { if (document.visibilityState === "visible") grab(); };
    document.addEventListener("visibilitychange", onVis);
    setCanFull(!!document.fullscreenEnabled);
    const onFull = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFull);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      lock?.release?.();
      document.removeEventListener("visibilitychange", onVis);
      document.removeEventListener("fullscreenchange", onFull);
      document.body.style.overflow = prev;
    };
  }, []);

  const list = teams ?? [];
  const top = Math.max(...list.map((t) => t.total_score), -Infinity);
  const leaders = list.filter((t) => t.total_score === top);
  const tied = leaders.length > 1;

  return (
    <div className="fixed inset-0 z-[75] flex flex-col bg-ink text-cream select-none"
      style={{ padding: "max(2vmin, env(safe-area-inset-top)) max(3vmin, env(safe-area-inset-right)) max(2vmin, env(safe-area-inset-bottom)) max(3vmin, env(safe-area-inset-left))" }}>
      <header className="flex items-center justify-between gap-4 shrink-0" style={{ fontSize: "clamp(14px, 2.6vmin, 32px)" }}>
        <div className="font-semibold tracking-[0.25em] uppercase text-muted truncate">
          CHC Lead{season ? ` · ${season}` : ""}
        </div>
        {/* Small and quiet: the TV shows the board, not buttons. */}
        <div className="flex items-center gap-2 shrink-0 opacity-50 hover:opacity-100 focus-within:opacity-100 transition-opacity">
          {!full && canFull && (
            <button type="button" onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
              className="btn btn-ghost !min-h-0 !px-3 !py-1.5 text-sm">Full screen</button>
          )}
          <Link href="/teams" className="btn btn-ghost !min-h-0 !px-3 !py-1.5 text-sm" aria-label="Close the scoreboard">✕</Link>
        </div>
      </header>

      {teams === null ? (
        <p className="flex-1 flex items-center justify-center text-muted" style={{ fontSize: "4vmin" }}>Loading scores…</p>
      ) : list.length === 0 ? (
        <p className="flex-1 flex items-center justify-center text-muted text-center" style={{ fontSize: "4vmin" }}>No teams yet. Set them up on Teams.</p>
      ) : (
        <main aria-live="polite" className="flex-1 min-h-0 grid gap-[2vmin] py-[2vmin] portrait:grid-cols-1 landscape:grid-flow-col landscape:auto-cols-fr">
          {list.map((t) => (
            <TeamTile key={t.id} team={t} count={list.length} flash={flash[t.id]}
              leading={!tied && leaders[0]?.id === t.id && list.length > 1} />
          ))}
        </main>
      )}

      {tied && list.length > 1 && top > 0 && (
        <div className="shrink-0 text-center font-semibold text-muted" style={{ fontSize: "clamp(14px, 3vmin, 40px)" }}>Tied!</div>
      )}
    </div>
  );
}

function TeamTile({ team, count, flash, leading }: { team: Team; count: number; flash?: number; leading: boolean }) {
  // Scale with the number of teams so four still fit side by side.
  const k = count <= 2 ? 1 : count === 3 ? 0.75 : 0.6;
  const lit = flash !== undefined && flash !== 0;
  return (
    <section aria-label={`${team.name}: ${team.total_score} points`}
      className={"relative min-w-0 min-h-0 flex flex-col items-center justify-center rounded-[4vmin] border-2 text-center overflow-hidden transition-all duration-500 " +
        (lit ? "bg-cream text-ink border-cream scale-[1.03] shadow-[0_0_8vmin_rgba(246,244,238,.35)]" : leading ? "bg-raised border-cream/60" : "bg-raised border-line2")}>
      {leading && !lit && (
        <div className="absolute top-[2vmin] font-semibold uppercase tracking-[0.2em] text-muted" style={{ fontSize: `${2.4 * k}vmin` }}>Leading</div>
      )}
      <div aria-hidden className="leading-none" style={{ fontSize: `${16 * k}vmin` }}>{team.icon ?? "🏳️"}</div>
      <div className="font-semibold leading-tight max-w-full px-[2vmin] break-words mt-[1vmin]" style={{ fontSize: `${7 * k}vmin` }}>{team.name}</div>
      <div className="font-bold tabular-nums leading-none mt-[1vmin]" style={{ fontSize: `${24 * k}vmin` }}>{team.total_score}</div>
      {lit && (
        <div className="absolute bottom-[3vmin] font-bold tabular-nums animate-bounce" style={{ fontSize: `${7 * k}vmin` }}>
          {flash! > 0 ? `+${flash}` : `−${Math.abs(flash!)}`}
        </div>
      )}
    </section>
  );
}
