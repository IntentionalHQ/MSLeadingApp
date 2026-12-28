"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useCachedState } from "@/lib/cache";
import PageHeader from "@/components/PageHeader";
import { PlansTabs } from "@/components/nav/SectionTabs";
import type { Contest } from "@/lib/types";

export default function SummariesPage() {
  // Kept on the phone (lib/cache): History shows at once while it reloads.
  const [contests, setContests] = useCachedState<Contest[]>("history:contests", []);
  const [items, setItems] = useCachedState<any[]>("history:summaries", []);
  const [failed, setFailed] = useState(false); // read failed: don't claim there's no history

  useEffect(() => {
    (async () => {
      const [{ data: c, error: cErr }, { data: s, error: sErr }] = await Promise.all([
        supabase.from("contests").select("*").eq("status", "archived").order("archived_at", { ascending: false }),
        supabase.from("summaries").select("*").order("date", { ascending: false }).order("created_at", { ascending: false }),
      ]);
      setFailed(!!(cErr || sErr));
      if (cErr || sErr) return; // offline: keep what's on screen
      setContests((c ?? []) as any);
      setItems(s ?? []);
    })();
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <PlansTabs />
        <PageHeader title="History" />
      </div>
      <div>
        <h2>Seasons</h2>
        {contests.length === 0 ? (
          <p className="text-sm text-muted mt-2">{failed ? "Couldn't load. Check your connection and try again." : "No past seasons yet."}</p>
        ) : (
          <ul className="space-y-2 mt-2">
            {contests.map((c) => {
              const snap = c.snapshot ?? {};
              const teamRows = (snap.teams ?? []) as Array<{ name: string; total_score: number }>;
              const winner = [...teamRows].sort((a, b) => b.total_score - a.total_score)[0];
              return (
                <li key={c.id} className="card p-3">
                  <div className="flex justify-between">
                    <div>
                      <div className="font-bold">{c.name}</div>
                      <div className="text-xs text-muted">{c.start_date ?? "—"} → {c.end_date ?? "—"}{c.duration_months ? ` · ${c.duration_months} month${c.duration_months === 1 ? "" : "s"}` : c.weeks ? ` · ${c.weeks} weeks` : ""}</div>
                    </div>
                    {winner && <div className="text-right"><div className="text-xs text-muted">Winner</div><div className="font-semibold">🏆 {winner.name}</div></div>}
                  </div>
                  {teamRows.length > 0 && (
                    <ul className="mt-2 text-sm">
                      {teamRows.map((t, i) => (
                        <li key={i} className="flex justify-between">
                          <span>{t.name}</span>
                          <span className="font-mono">{t.total_score}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div>
        <h2>Sundays</h2>
        {items.length === 0 && <p className="text-sm text-muted mt-2">{failed ? "Couldn't load. Check your connection and try again." : "No summaries yet."}</p>}
        <ul className="space-y-2 mt-2">
          {items.map((s) => (
            // A Sunday with several services has a recap for each: its start time tells them apart (or, for older ones, when it was saved).
            <li key={s.id} className="card p-3">
              <details>
                <summary className="cursor-pointer flex justify-between items-center gap-2">
                  <span className="font-bold min-w-0 line-clamp-2 break-words">{s.lesson_title ?? "Sunday"}</span>
                  <span className="text-sm text-muted shrink-0">{s.date}{s.itinerary_id && items.some((o) => o !== s && o.itinerary_id === s.itinerary_id) ? ` · ${new Date(s.service_start ?? s.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}{s.game_played ? ` · ${s.game_played}` : ""}</span>
                </summary>
                <div className="mt-2 text-sm">{s.bible_passage ?? ""}</div>
                <div className="text-sm text-muted mt-1">Game: {s.game_played ?? "—"}</div>
                {s.team_points && (
                  <ul className="mt-2 text-sm">
                    {Object.entries(s.team_points).map(([tid, p]: any) => (
                      <li key={tid} className="flex justify-between">
                        <span>{p.name}</span>
                        <span>+{p.points_this_group} · verses {p.memory_verse_success} · total {p.new_total}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {s.leader_notes && <div className="mt-2 text-sm italic">"{s.leader_notes}"</div>}
              </details>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
