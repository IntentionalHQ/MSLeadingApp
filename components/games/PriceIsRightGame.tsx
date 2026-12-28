"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { saveGame } from "@/lib/gameSave";
import { savedTeams, useKeepGame } from "@/lib/gameKeep";
import type { Team, PirQuestion } from "@/lib/types";
import { shuffle } from "@/lib/shuffle";

const WIN_TARGET = 5;

type Phase = "idle" | "bidding" | "revealed";

export default function PriceIsRightGame({ itineraryId, backHref, backLabel = "← All games" }: { itineraryId: string | null; backHref: string; backLabel?: string }) {
  const [teams, setTeams] = useState<Team[]>(savedTeams);
  // "Need two teams" only once we know: it used to show while loading, and for good when the read failed.
  const [teamsState, setTeamsState] = useState<"loading" | "ok" | "error">("loading");
  const [pool, setPool] = useState<PirQuestion[]>([]);
  const [used, setUsed] = useState<string[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [filterCat, setFilterCat] = useState<string>("all");
  const [scores, setScores] = useState<[number, number]>([0, 0]);
  const [current, setCurrent] = useState<PirQuestion | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [bidA, setBidA] = useState<string>("");
  const [bidB, setBidB] = useState<string>("");
  const [gameOver, setGameOver] = useState<{ winnerIdx: number | null } | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    (async () => {
      const [{ data: t, error: tErr }, { data: p }] = await Promise.all([
        supabase.from("teams").select("*").order("name"),
        supabase.from("pir_questions").select("*").eq("active", true).limit(500),
      ]);
      if (t) setTeams(t as Team[]); setTeamsState(tErr ? "error" : "ok");
      const list = shuffle((p ?? []) as PirQuestion[]);
      setPool(list);
      const cats = Array.from(new Set(list.map((q) => q.category).filter(Boolean))) as string[];
      setCategories(cats.sort());
    })();
  }, []);

  const teamA = teams[0]; const teamB = teams[1];

  useKeepGame("bible_price_is_right", itineraryId, { used, filterCat, scores, current, phase, bidA, bidB, gameOver }, used.length > 0 && !saved,
    (g) => { setUsed(g.used); setFilterCat(g.filterCat); setScores(g.scores); setCurrent(g.current); setPhase(g.phase); setBidA(g.bidA); setBidB(g.bidB); setGameOver(g.gameOver); },
    () => reset());

  const drawQuestion = () => {
    const remaining = pool.filter((q) => {
      if (used.includes(q.id)) return false;
      if (q.numeric_target === null) return false;
      if (filterCat !== "all" && q.category !== filterCat) return false;
      return true;
    });
    if (remaining.length === 0) { alert("No more questions in this category. Try another or reset."); return; }
    const pick = remaining[Math.floor(Math.random() * remaining.length)];
    setCurrent(pick);
    setUsed((u) => [...u, pick.id]);
    setBidA(""); setBidB("");
    setPhase("bidding");
  };

  const reveal = () => {
    if (!current || current.numeric_target === null) return;
    const target = current.numeric_target;
    const a = Number(bidA); const b = Number(bidB);
    const aValid = bidA !== "" && !Number.isNaN(a);
    const bValid = bidB !== "" && !Number.isNaN(b);
    let winnerIdx: 0 | 1 | null = null;
    if (aValid && bValid) {
      const aOver = a > target; const bOver = b > target;
      // Equally close (same bid, or the same distance either side): nobody
      // scores. "<=" used to hand every tie to the first team.
      if (Math.abs(target - a) === Math.abs(target - b) && aOver === bOver) {
        winnerIdx = null;
      } else if (!aOver && !bOver) {
        winnerIdx = Math.abs(target - a) < Math.abs(target - b) ? 0 : 1;
      } else if (!aOver && bOver) {
        winnerIdx = 0;
      } else if (aOver && !bOver) {
        winnerIdx = 1;
      } else {
        // both over — closest wins (kid-friendly, everyone still gets a point sometimes)
        winnerIdx = Math.abs(target - a) < Math.abs(target - b) ? 0 : 1;
      }
    } else if (aValid) winnerIdx = 0;
    else if (bValid) winnerIdx = 1;

    if (winnerIdx !== null) {
      setScores((s) => {
        const next: [number, number] = [...s] as [number, number];
        next[winnerIdx!] += 1;
        const finalWinner = next[0] >= WIN_TARGET ? 0 : next[1] >= WIN_TARGET ? 1 : null;
        if (finalWinner !== null) setGameOver({ winnerIdx: finalWinner });
        return next;
      });
    }
    setPhase("revealed");
  };

  const nextQuestion = () => {
    setCurrent(null); setPhase("idle"); setBidA(""); setBidB("");
  };

  const saveResults = async () => {
    if (!teamA || !teamB || saved) return;
    setSaved(true);
    const points: [number, number] = scores;
    const winnerIdx = gameOver?.winnerIdx ?? (points[0] === points[1] ? null : points[0] > points[1] ? 0 : 1);
    const ok = await saveGame(itineraryId, [
      { teamId: teamA.id, points: points[0], reason: "Bible Price Is Right" },
      { teamId: teamB.id, points: points[1], reason: "Bible Price Is Right" },
    ], {
      game_type: "bible_price_is_right",
      team_a_id: teamA.id, team_b_id: teamB.id,
      team_a_score: points[0], team_b_score: points[1],
      winner_team_id: winnerIdx === null ? null : (winnerIdx === 0 ? teamA.id : teamB.id),
    });
    if (!ok) setSaved(false); // nothing saved: let them try again
  };

  const reset = () => {
    setScores([0, 0]); setCurrent(null); setUsed([]);
    setPhase("idle"); setBidA(""); setBidB("");
    setGameOver(null); setSaved(false);
  };

  const fmtTarget = (q: PirQuestion) => {
    if (q.numeric_target === null) return q.host_answer ?? "";
    const n = q.numeric_target;
    const nice = Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
    return `${nice}${q.unit ? " " + q.unit : ""}`;
  };

  if (!teamA || !teamB) {
    return (
      <div className="card p-4">
        <h1>🎯 Bible Price Is Right</h1>
        <p className="mt-2 text-muted">{teamsState === "loading" ? "Loading teams…" : teamsState === "error" ? "Couldn't load the teams. Check your connection and try again." : "Need two teams to play. Set them up in Teams."}</p>
        <Link href="/teams" className="btn btn-primary mt-3">Go to Teams</Link>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="min-w-0 leading-tight">🎯 Bible Price Is Right</h1>
        <Link href={backHref} className="btn btn-ghost shrink-0 whitespace-nowrap">{backLabel}</Link>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {[teamA, teamB].map((t, i) => (
          <div key={t.id} className="card p-3 text-center">
            <div className="font-bold">{t.icon} {t.name}</div>
            <div className="text-3xl font-bold mt-1">{scores[i]}</div>
          </div>
        ))}
      </div>

      {/* Group time can run out before anyone reaches the target: finish here so the points still count. */}
      {!gameOver && scores[0] + scores[1] > 0 && (
        <button type="button" className="text-sm text-muted underline"
          onClick={() => { setGameOver({ winnerIdx: scores[0] === scores[1] ? null : scores[0] > scores[1] ? 0 : 1 }); }}>
          Out of time? Finish the game now
        </button>
      )}
      {gameOver ? (
        <div className="card p-6 text-center space-y-3">
          <div className="text-2xl">🎉 {gameOver.winnerIdx === null ? "It's a tie!" : `${(gameOver.winnerIdx === 0 ? teamA : teamB).name} wins!`}</div>
          <div className="flex gap-2 justify-center flex-wrap">
            <button onClick={saveResults} disabled={saved} className="btn btn-primary btn-lg">{saved ? "Saved ✓" : "Save & Record"}</button>
            <button onClick={reset} className="btn btn-ghost btn-lg">Play Again</button>
          </div>
        </div>
      ) : !current ? (
        <div className="card p-4 space-y-3">
          <div>
            <label>Category</label>
            <select value={filterCat} onChange={(e) => setFilterCat(e.target.value)}>
              <option value="all">Any category</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="text-sm text-muted">
            First to {WIN_TARGET} points wins. Closest without going over gets the point. If both go over, closest still wins.
          </div>
          <button onClick={drawQuestion} className="btn btn-primary btn-lg w-full">Draw a Question</button>
          {pool.length === 0 && (
            <div className="text-sm text-yellow-500">
              No PIR questions loaded yet — run <code>supabase/v5_migration.sql</code> then <code>supabase/seed_pir.sql</code>.
            </div>
          )}
        </div>
      ) : (
        <div className="card p-4 space-y-3">
          <div className="text-xs uppercase text-muted">{current.category}</div>
          <div className="text-lg font-semibold">{current.question}</div>
          {current.unit && (
            <div className="inline-block px-3 py-1 rounded-full bg-raised2 border border-cream text-cream text-sm font-semibold">
              Answer in {current.unit}
            </div>
          )}

          {/* Leader context — visible during bidding and after reveal.
              Explains what the question is asking without spoiling the number. */}
          {(current.background || current.reference_1 || current.reference_2) && (
            <div className="p-3 rounded bg-ink border border-cream space-y-2">
              <div className="text-xs uppercase text-cream">Leader context</div>
              {current.background && (
                <div className="text-sm">{current.background}</div>
              )}
              {(current.reference_1 || current.reference_2) && (
                <div className="text-xs text-muted">
                  📖 {[current.reference_1, current.reference_2].filter(Boolean).join(" · ")}
                </div>
              )}
              {current.fact_type && (
                <div className="text-xs text-muted">Fact type: {current.fact_type}</div>
              )}
            </div>
          )}

          {phase === "bidding" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                {[teamA, teamB].map((t, i) => (
                  <div key={t.id} className="space-y-1">
                    <label>{t.icon} {t.name}'s bid</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={i === 0 ? bidA : bidB}
                      onChange={(e) => (i === 0 ? setBidA(e.target.value) : setBidB(e.target.value))}
                      placeholder="Enter number"
                    />
                  </div>
                ))}
              </div>
              <button onClick={reveal} className="btn btn-primary btn-lg w-full">Reveal Answer</button>
            </>
          )}

          {phase === "revealed" && (
            <>
              <div className="p-4 rounded bg-ink border border-yellow-600 text-center">
                <div className="text-xs text-yellow-500 uppercase">Answer</div>
                <div className="text-3xl font-bold mt-1">{fmtTarget(current)}</div>
                {current.host_answer && (
                  <div className="text-sm text-muted mt-2 italic">{current.host_answer}</div>
                )}
                {current.accepted_answer && current.accepted_answer !== current.host_answer && (
                  <div className="text-xs text-muted mt-1">Accepted: {current.accepted_answer}</div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-center">
                {[teamA, teamB].map((t, i) => {
                  const bid = i === 0 ? bidA : bidB;
                  const target = current.numeric_target;
                  const n = Number(bid);
                  const over = target !== null && !Number.isNaN(n) && bid !== "" && n > target;
                  return (
                    <div key={t.id} className={"card p-2 " + (over ? "border-red-700" : "border-line2")}>
                      <div className="text-xs text-muted">{t.name} bid</div>
                      <div className="text-xl font-bold">{bid === "" ? "—" : n.toLocaleString()}</div>
                      {over && <div className="text-xs text-red-400">Over</div>}
                    </div>
                  );
                })}
              </div>

              <button onClick={nextQuestion} className="btn btn-primary btn-lg w-full">Next Question →</button>
            </>
          )}
        </div>
      )}

      <div className="text-xs text-muted text-center">
        {used.length} of {pool.length} questions used
      </div>
    </div>
  );
}
