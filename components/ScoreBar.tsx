"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase, safeInsert, safeUpdate } from "@/lib/supabase";
import type { Team } from "@/lib/types";

// Live team scores, shared by every phone. Polls every 2 seconds while the
// screen is visible. null = still loading or couldn't load.
export function useTeams(): [Team[] | null, React.Dispatch<React.SetStateAction<Team[] | null>>] {
  const [teams, setTeams] = useState<Team[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { data, error } = await supabase.from("teams").select("*").order("name");
      if (!alive || error) return;
      setTeams((data ?? []) as Team[]);
    };
    load();
    const t = setInterval(() => {
      // Don't poll while the tab is hidden — saves battery on a leader's phone.
      if (document.visibilityState !== "visible") return;
      load();
    }, 2000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { alive = false; clearInterval(t); window.removeEventListener("focus", onFocus); };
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
    <div className="flex-1 min-w-0 grid grid-cols-2 gap-1.5 max-w-md">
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
