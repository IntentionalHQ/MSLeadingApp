"use client";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { supabase, safeAddPoints } from "@/lib/supabase";
import { notifyTeamsChanged } from "@/components/ScoreBar";
import type { Itinerary, Team, Student } from "@/lib/types";
import PageHeader from "@/components/PageHeader";

export default function VerseCheckPage() {
  const { id } = useParams<{ id: string }>();
  const [it, setIt] = useState<Itinerary | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [done, setDone] = useState<Set<string>>(new Set());
  // How many points were already applied to each team for THIS itinerary via memory verse.
  const [applied, setApplied] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState("");
  const [failed, setFailed] = useState<"" | "missing" | "error">("");
  const bumping = useRef(new Set<string>()); // teams with a ±1 still saving

  const load = async () => {
    const [{ data: it, error: itErr }, { data: t, error: tErr }, { data: s, error: sErr }, { data: r, error: rErr }, { data: events, error: eErr }] = await Promise.all([
      supabase.from("itineraries").select("*").eq("id", id).maybeSingle(),
      supabase.from("teams").select("*").order("name"),
      supabase.from("students").select("*").order("name"),
      supabase.from("memory_verse_recites").select("student_id").eq("itinerary_id", id),
      supabase.from("score_events").select("team_id,points").eq("itinerary_id", id).eq("reason", "Memory verse recites"),
    ]);
    // A failed read used to leave "Loading…" up for good, or (for the other
    // lists) wipe the check marks and the applied counts off the screen.
    if (itErr || tErr || sErr || rErr || eErr) { if (!it) setFailed("error"); return; }
    if (!it) { setFailed("missing"); return; }
    setFailed("");
    setIt(it as any); setTeams((t ?? []) as any); setStudents((s ?? []) as any);
    setDone(new Set((r ?? []).map((x: any) => x.student_id)));
    const a: Record<string, number> = {};
    for (const e of (events ?? [])) a[e.team_id] = (a[e.team_id] || 0) + e.points;
    setApplied(a);
  };
  useEffect(() => { load(); }, [id]);

  // Show the tap at once, then save. (It used to save first and then put back
  // the set it started from, so tapping kid B before kid A's save came back
  // wiped A's check mark, and Sync then gave the team a point too few.)
  const toggle = async (studentId: string) => {
    const wasDone = done.has(studentId);
    const flip = (on: boolean) => setDone((prev) => {
      const next = new Set(prev);
      if (on) next.add(studentId); else next.delete(studentId);
      return next;
    });
    flip(!wasDone);
    const { error } = wasDone
      ? await supabase.from("memory_verse_recites").delete().eq("itinerary_id", id).eq("student_id", studentId)
      : await supabase.from("memory_verse_recites").upsert({ itinerary_id: id, student_id: studentId, success: true });
    if (error) { flip(wasDone); setFlash("Couldn't save that tap. Try again."); setTimeout(() => setFlash(""), 2500); }
  };

  // Bump / lower the applied count for a team without needing per-student checks
  // (e.g. an extra kid we forgot to enter). Adjusts total_score by the delta.
  const bump = async (teamId: string, delta: number) => {
    const team = teams.find((x) => x.id === teamId);
    // One change per team at a time: a double tap used to apply twice from
    // the same starting count (−1 twice past the 0 floor).
    if (!team || bumping.current.has(teamId)) return;
    const cur = applied[teamId] ?? 0;
    const next = Math.max(0, cur + delta);
    const diff = next - cur;
    if (diff === 0) return;
    bumping.current.add(teamId);
    try {
      if (!(await safeAddPoints({ p_team_id: teamId, p_points: diff, p_reason: "Memory verse recites", p_itinerary_id: id }))) return;
      notifyTeamsChanged();
      setApplied((a) => ({ ...a, [teamId]: next }));
      setTeams((ts) => ts.map((x) => (x.id === teamId ? { ...x, total_score: x.total_score + diff } : x)));
    } finally { bumping.current.delete(teamId); }
  };

  const syncFromChecks = async () => {
    setSaving(true);
    for (const t of teams) {
      const target = students.filter((s) => s.team_id === t.id && done.has(s.id)).length;
      const cur = applied[t.id] ?? 0;
      const diff = target - cur;
      if (diff !== 0) {
        await safeAddPoints({ p_team_id: t.id, p_points: diff, p_reason: "Memory verse recites", p_itinerary_id: id });
      }
    }
    notifyTeamsChanged();
    setFlash("Synced to team totals ✓");
    setTimeout(() => setFlash(""), 2500);
    setSaving(false);
    load();
  };

  if (failed && !it) return (
    <div className="space-y-4">
      <PageHeader title="Memory Verse Check" backHref="/plans" backLabel="Plans" />
      <p role="alert" className="card p-4 text-sm text-muted">
        {failed === "missing" ? "This Sunday isn't here any more. It may have been deleted." : "Couldn't load it. Check your connection and try again."}
      </p>
    </div>
  );
  if (!it) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <PageHeader title="Memory Verse Check" backHref={`/itineraries/${id}/lead`} backLabel="Leader" />

      {it.memory_verse && (
        <div className="card p-4 border-yellow-600">
          <div className="text-xs text-yellow-500">This week's verse</div>
          <div className="italic mt-1 whitespace-pre-line text-lg">{it.memory_verse}</div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {teams.map((t) => {
          const teamStudents = students.filter((s) => s.team_id === t.id);
          const count = teamStudents.filter((s) => done.has(s.id)).length;
          const wasApplied = applied[t.id] ?? 0;
          return (
            <div key={t.id} className="card p-3">
              <div className="flex items-center justify-between">
                <div className="font-bold">{t.icon} {t.name}</div>
                <div className="text-2xl font-mono">{count}</div>
              </div>
              <div className="text-xs text-muted mt-1">
                Applied so far: <span className="font-mono">{wasApplied}</span>
              </div>
              <div className="flex gap-1 mt-2">
                <button onClick={() => bump(t.id, -1)} className="btn btn-ghost flex-1">−1</button>
                <button onClick={() => bump(t.id, +1)} className="btn btn-ghost flex-1">+1</button>
              </div>
              <ul className="mt-2 space-y-1">
                {teamStudents.map((s) => (
                  <li key={s.id}>
                    <button onClick={() => toggle(s.id)} className={"w-full text-left p-3 rounded-lg text-base " + (done.has(s.id) ? "bg-green-700/40 border border-green-500" : "bg-ink border border-line2")}>
                      {done.has(s.id) ? "✅ " : "☐ "}{s.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <button onClick={syncFromChecks} disabled={saving} className="btn btn-primary btn-lg w-full">
        {flash || "Sync check-marks → team totals"}
      </button>
      <p className="text-xs text-muted">Adjusts each team's applied points to match how many students are checked. Safe to press multiple times — it only applies the difference.</p>
    </div>
  );
}
