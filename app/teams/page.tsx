"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase, safeAddPoints } from "@/lib/supabase";
import { useCachedState } from "@/lib/cache";
import { useMe } from "@/lib/me";
import { loadTeams, notifyTeamsChanged, ScorePanel, useTeams } from "@/components/ScoreBar";
import { showToast } from "@/components/Toast";
import type { Team, Student, Contest } from "@/lib/types";
import { MASCOTS, pickMascots, type Mascot } from "@/lib/mascots";
import PageHeader from "@/components/PageHeader";
import { ToolsTabs } from "@/components/nav/SectionTabs";
import Confirm from "@/components/Confirm";
import DateInput from "@/components/DateInput";
import { todayLocal } from "@/lib/dates";
import { fromYmd, ymd } from "@/lib/calendar";

// Human "time left" label for the active season, e.g. "3 weeks left" / "Ended".
function seasonTimeLeft(endDate: string | null): string | null {
  if (!endDate) return null;
  const end = new Date(endDate + "T23:59:59");
  const days = Math.ceil((end.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  if (days < 0) return "Season ended";
  if (days === 0) return "Ends today";
  if (days === 1) return "1 day left";
  if (days < 14) return `${days} days left`;
  const weeks = Math.round(days / 7);
  if (weeks < 9) return `${weeks} weeks left`;
  return `${Math.round(days / 30)} months left`;
}

const NO_TEAMS: Team[] = [];

export default function TeamsPage() {
  // Kept on the phone (lib/cache): coming back to Teams shows the last scores
  // and roster at once while they reload. The teams are the score bar's own
  // list, which knows about points still being saved or waiting for Wi-Fi.
  const [contest, setContest] = useCachedState<Contest | null>("teams:contest", null);
  const [teamList, setTeams] = useTeams();
  const teams = teamList ?? NO_TEAMS;
  const [students, setStudents] = useCachedState<Student[]>("teams:students", []);
  const [newStudent, setNewStudent] = useState("");
  const [history, setHistory] = useCachedState<ScoreEvent[]>("teams:history", []);
  const [scoring, setScoring] = useState<string | null>(null); // team whose score panel is open
  const [undoneHere, setUndone] = useState<Set<string>>(new Set()); // taken back on this screen, before the reload shows it
  const undone = useMemo(() => { const u = undoneEvents(history); undoneHere.forEach((id) => u.add(id)); return u; }, [history, undoneHere]);
  const [ending, setEnding] = useState(false); // End season confirmation showing
  const [archiving, setArchiving] = useState(false);
  const [showNewContest, setShowNewContest] = useState(false);
  const [spinning, setSpinning] = useState<{ studentId: string; teamName: string } | null>(null);
  const [tab, setTab] = useState<"scores" | "roster">("scores");
  const care = useMe().can("care");
  const [allergies, setAllergies] = useState<Record<string, string>>({});

  const load = async () => {
    // Newest active season. (maybeSingle() alone errored once two seasons were
    // active, and the page then offered "+ New Season", making it worse.)
    loadTeams();
    const [{ data: c, error: cErr }, { data: s, error: sErr }, { data: h, error: hErr }] = await Promise.all([
      supabase.from("contests").select("*").eq("status", "active").order("created_at", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("students").select("*").order("name"),
      supabase.from("score_events").select("*").order("created_at", { ascending: false }).limit(40),
    ]);
    if (cErr || sErr) return; // offline: keep what's on screen (not "no season", not "no kids")
    setContest(c as any);
    setStudents((s ?? []) as any); if (!hErr) setHistory(h ?? []);
  };
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!care) return;
    supabase.from("student_care").select("student_id, allergies").neq("allergies", "").then(({ data }) => {
      if (data) setAllergies(Object.fromEntries(data.map((c) => [c.student_id, c.allergies.trim()])));
    });
  }, [care]);
  // A kid's notes page links back here with ?tab=roster.
  useEffect(() => { if (new URLSearchParams(location.search).get("tab") === "roster") setTab("roster"); }, []);

  // Take back a score event: a new opposite entry, so the history stays honest.
  // The toast's Undo puts it back the same way.
  const reverse = async (e: ScoreEvent, putBack = false) => {
    const t = teams.find((x) => x.id === e.team_id);
    const name = t?.name ?? "Team";
    const delta = putBack ? e.points : -e.points;
    const ok = await safeAddPoints({
      p_team_id: e.team_id, p_points: delta,
      p_reason: putBack ? e.reason : undoReason(e),
      p_itinerary_id: e.itinerary_id ?? null, p_contest_id: e.contest_id ?? null,
    });
    if (!ok) { alert("Couldn't change the score. Check you're signed in and try again."); return; }
    setUndone((u) => { const n = new Set(u); if (putBack) n.delete(e.id); else n.add(e.id); return n; });
    load(); notifyTeamsChanged();
    if (!putBack) showToast(`Took back ${name} ${signed(e.points)}`, { undo: () => reverse(e, true) });
  };

  const adding = useRef(false); // a double tap on "Add" made the kid twice
  const addStudent = async () => {
    if (!newStudent.trim() || adding.current) return;
    adding.current = true;
    const { error } = await supabase.from("students").insert({ name: newStudent.trim() });
    adding.current = false;
    if (error) { alert("Couldn't add them. Check your connection and try again."); return; } // keep the name typed
    setNewStudent(""); load();
  };

  const assign = async (studentId: string, teamId: string | null) => {
    const { error } = await supabase.from("students").update({ team_id: teamId }).eq("id", studentId);
    if (error) alert("Couldn't move them. Check your connection and try again.");
    load();
  };

  const del = async (sid: string) => {
    const { error } = await supabase.from("students").delete().eq("id", sid);
    if (error) alert("Couldn't remove them. Check your connection and try again.");
    load();
  };

  // Animated random assignment: one kid at a time, "spins" through team names, lands on a random team.
  const spinAssign = async () => {
    const unassigned = students.filter((s) => !s.team_id);
    if (!unassigned.length || teams.length < 2) return;
    const teamNames = teams.map((t) => t.name);
    for (const s of unassigned) {
      // spin: cycle team names ~8 times over ~1.2s
      const target = teams[Math.floor(Math.random() * teams.length)];
      for (let i = 0; i < 10; i++) {
        setSpinning({ studentId: s.id, teamName: teamNames[i % teamNames.length] });
        await new Promise((r) => setTimeout(r, 110));
      }
      setSpinning({ studentId: s.id, teamName: target.name });
      await new Promise((r) => setTimeout(r, 500));
      await supabase.from("students").update({ team_id: target.id }).eq("id", s.id);
    }
    setSpinning(null);
    load();
  };

  const archive = async () => {
    if (!contest || archiving) return;
    setArchiving(true);
    try {
      // Fresh scores and roster, not what this screen loaded: points from
      // another phone or a game since then belong in the final scores.
      const [{ data: t, error: tErr }, { data: st, error: sErr }] = await Promise.all([
        supabase.from("teams").select("*").order("name"),
        supabase.from("students").select("*").order("name"),
      ]);
      if (tErr || sErr || !t) { alert("Couldn't read the latest scores, so the season wasn't ended. Check your connection and try again."); return; }
      const fresh = t as Team[];
      const snapshot = {
        teams: fresh.map((x) => ({ id: x.id, name: x.name, total_score: x.total_score })),
        students: ((st ?? []) as Student[]).map((x) => ({ id: x.id, name: x.name, team_id: x.team_id })),
      };
      const { error } = await supabase.from("contests").update({ status: "archived", archived_at: new Date().toISOString(), snapshot }).eq("id", contest.id);
      if (error) { alert("Couldn't end the season. Check your connection and try again."); return; }
      // Reset scores + unassign kids for the next season. The season is saved
      // by now; if a reset fails, starting a new season resets them anyway.
      const partly = "The final scores are saved in Past Seasons, but not every team was reset. Check your connection, then start the new season: that resets the scores and the roster.";
      for (const x of fresh) {
        const { error: rErr } = await supabase.from("teams").update({ total_score: 0, contest_id: null }).eq("id", x.id);
        if (rErr) { alert(partly); return; }
      }
      const { error: uErr } = await supabase.from("students").update({ team_id: null }).not("id", "is", null);
      if (uErr) { alert(partly); return; }
      setEnding(false);
    } finally {
      setArchiving(false);
      load(); notifyTeamsChanged();
    }
  };

  const unassigned = students.filter((s) => !s.team_id);

  // Birthdays, allergies and notes live on each kid's page. Allergies are
  // flagged in red right on the roster.
  const kidName = (s: Student) => !care ? s.name : (
    <Link href={`/kids/${s.id}`} className="inline-flex flex-wrap items-center gap-1 min-h-[44px] underline decoration-line3 underline-offset-4">
      {s.name}
      {allergies[s.id] && <span className="text-[11px] rounded-full px-2 bg-red-600 text-white">Allergy: {allergies[s.id]}</span>}
    </Link>
  );

  return (
    <div className="space-y-4">
      <div>
      <ToolsTabs />
      <PageHeader
        title="Teams"
        right={contest ? undefined : (
          <button onClick={() => setShowNewContest(true)} className="btn btn-primary">+ New Season</button>
        )}
      />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => setTab("scores")} className={tab === "scores" ? "btn btn-primary" : "btn btn-ghost"}>Scores</button>
        <button onClick={() => setTab("roster")} className={tab === "roster" ? "btn btn-primary" : "btn btn-ghost"}>Roster</button>
      </div>

      {tab === "scores" && (
      <>
      <div className="grid grid-cols-2 gap-3">
        {teams.map((t) => (
          <button key={t.id} type="button" onClick={() => setScoring(t.id)} aria-haspopup="dialog"
            aria-label={`${t.name}: ${t.total_score} points. Change score`}
            className="card p-3 text-center active:scale-[.99] transition-transform hover:border-line3">
            <div className="text-3xl">{t.icon ?? "🏳️"}</div>
            <div className="font-bold break-words">{t.name}</div>
            <div className="text-4xl font-mono my-2">{t.total_score}</div>
            <div className="text-xs text-muted">Tap to change</div>
          </button>
        ))}
      </div>

      <RecentEvents events={history} teams={teams} undone={undone} onUndo={(e) => reverse(e)} />

      {contest && (
        <section className="card p-4 space-y-3" aria-label="Season">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs uppercase tracking-wide text-muted">Season</div>
              <div className="font-bold break-words">{contest.name}</div>
              <div className="text-xs text-muted">
                {contest.start_date ?? "—"} → {contest.end_date ?? "—"}
                {contest.duration_months ? ` · ${contest.duration_months} month${contest.duration_months === 1 ? "" : "s"}` : contest.weeks ? ` · ${contest.weeks} weeks` : ""}
              </div>
            </div>
            {(() => {
              const label = seasonTimeLeft(contest.end_date);
              return label ? <div className="text-xs font-semibold text-muted text-right shrink-0">{label}</div> : null;
            })()}
          </div>
          {!ending ? (
            <button type="button" onClick={() => setEnding(true)} className="btn btn-ghost w-full">End season…</button>
          ) : (
            <div role="alertdialog" aria-label="End this season?" className="rounded-2xl border border-red-700 bg-red-950/30 p-3 space-y-3">
              <p className="text-sm">
                <b>End {contest.name}?</b> The final scores are saved to Past Seasons. Then every team goes back to 0
                and every kid comes off their team (names stay on the roster) so you can shuffle for the next season.
                This can&apos;t be undone.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setEnding(false)} className="btn btn-ghost">Keep playing</button>
                <button type="button" onClick={archive} disabled={archiving} className="btn btn-danger">{archiving ? "Ending…" : "End season"}</button>
              </div>
            </div>
          )}
        </section>
      )}
      </>
      )}

      {tab === "roster" && (
      <>
      <div className="card p-3">
        <h2>Add a student</h2>
        <div className="flex gap-2 mt-2">
          <input value={newStudent} onChange={(e) => setNewStudent(e.target.value)} placeholder="Student name" onKeyDown={(e) => { if (e.key === "Enter") addStudent(); }} />
          <button onClick={addStudent} className="btn btn-primary">Add</button>
        </div>
        {unassigned.length > 0 && (
          <>
            <h3 className="mt-3 text-sm font-semibold text-muted">Unassigned</h3>
            <ul className="mt-1 space-y-1">
              {unassigned.map((s) => (
                <li key={s.id} className="flex justify-between items-center gap-2">
                  <span className={spinning?.studentId === s.id ? "font-bold text-yellow-400" : ""}>
                    {kidName(s)}
                    {spinning?.studentId === s.id && <span className="ml-2 font-mono">→ {spinning.teamName}</span>}
                  </span>
                  <div className="flex gap-1 flex-wrap justify-end">
                    {teams.map((t) => (
                      <button key={t.id} onClick={() => assign(s.id, t.id)} className="btn btn-ghost text-xs">→ {t.name}</button>
                    ))}
                    <Confirm label="🗑" title="Remove student" onConfirm={() => del(s.id)} className="btn btn-ghost text-xs" />
                  </div>
                </li>
              ))}
            </ul>
            <button onClick={spinAssign} disabled={!!spinning} className="btn btn-primary mt-3 w-full btn-lg">
              🎲 Assign Teams (random)
            </button>
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        {teams.map((t) => {
          const roster = students.filter((s) => s.team_id === t.id);
          return (
            <div key={t.id} className="card p-3">
              <div className="flex items-center gap-2">
                <span className="text-2xl">{t.icon ?? "🏳️"}</span>
                <span className="font-bold">{t.name}</span>
              </div>
              <ul className="mt-2 text-sm space-y-1">
                {roster.map((s) => (
                  <li key={s.id} className="flex justify-between items-center">
                    <span className="min-w-0 break-words">{kidName(s)}</span>
                    <button onClick={() => assign(s.id, null)} className="text-xs text-muted">unassign</button>
                  </li>
                ))}
                {roster.length === 0 && <li className="text-xs text-muted">No students yet</li>}
              </ul>
            </div>
          );
        })}
      </div>
      </>
      )}

      <div className="grid grid-cols-2 gap-2">
        {/* Full-screen live scores to cast to the room TV. */}
        <Link href="/scoreboard" className="btn btn-ghost">📺 TV scoreboard</Link>
        <Link href="/summaries" className="btn btn-ghost">📜 Past seasons</Link>
      </div>

      {scoring && teams.find((t) => t.id === scoring) && (
        <ScorePanel team={teams.find((t) => t.id === scoring)!} contestId={contest?.id ?? null}
          onClose={() => { setScoring(null); load(); }}
          onChanged={(delta) => setTeams((ts) => ts && ts.map((x) => (x.id === scoring ? { ...x, total_score: x.total_score + delta } : x)))} />
      )}

      {showNewContest && <NewSeasonModal teams={teams} onClose={() => setShowNewContest(false)} onCreated={() => { setShowNewContest(false); load(); }} />}
    </div>
  );
}

type ScoreEvent = {
  id: string; team_id: string; points: number; reason: string | null;
  itinerary_id: string | null; contest_id: string | null; created_at: string;
};

const undoReason = (e: Pick<ScoreEvent, "reason" | "points">) => `Undo: ${e.reason || signed(e.points)}`.slice(0, 200);

/**
 * Which events have been taken back, worked out from the "Undo: …" entries
 * themselves, so it survives a reload and shows the same on every phone.
 * Oldest first, each undo is paired with the latest earlier change it
 * reverses (same team, opposite points, matching reason) not yet paired.
 * Only within the loaded list: an undo of an older change just shows.
 */
function undoneEvents(events: ScoreEvent[]): Set<string> {
  const done = new Set<string>();
  const open: ScoreEvent[] = [];
  for (const e of [...events].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (!(e.reason ?? "").startsWith("Undo")) { open.push(e); continue; }
    for (let i = open.length - 1; i >= 0; i--) {
      const o = open[i];
      if (o.team_id === e.team_id && o.points === -e.points && (o.itinerary_id ?? null) === (e.itinerary_id ?? null) && undoReason(o) === e.reason) {
        done.add(o.id); open.splice(i, 1); break;
      }
    }
  }
  return done;
}

const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA");
function dayLabel(key: string): string {
  const today = new Date().toLocaleDateString("en-CA");
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (key === today) return "Today";
  if (key === y.toLocaleDateString("en-CA")) return "Yesterday";
  return fromYmd(key).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

// The last 40 score changes, a group per day (Sundays, mostly) with times
// like "10:42 AM". Each can be taken back, which logs its own opposite entry.
function RecentEvents({ events, teams, undone, onUndo }: {
  events: ScoreEvent[]; teams: Team[]; undone: Set<string>; onUndo: (e: ScoreEvent) => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  if (events.length === 0) return null;
  const days: { key: string; items: ScoreEvent[] }[] = [];
  for (const e of events) {
    const k = dayKey(e.created_at);
    if (days[days.length - 1]?.key !== k) days.push({ key: k, items: [] });
    days[days.length - 1].items.push(e);
  }
  return (
    <section className="card p-3 space-y-3">
      <h2>Recent score changes</h2>
      {days.map((d) => (
        <div key={d.key}>
          <h3 className="text-xs uppercase tracking-wide text-muted mb-1">{dayLabel(d.key)}</h3>
          <ul className="divide-y divide-line2">
            {d.items.map((e) => {
              const t = teams.find((x) => x.id === e.team_id);
              const isUndo = (e.reason ?? "").startsWith("Undo");
              return (
                <li key={e.id} className="flex items-center gap-3 py-1.5 text-sm">
                  <span className="text-muted tabular-nums shrink-0 w-[4.5rem]">
                    {new Date(e.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  </span>
                  <span className={"flex-1 min-w-0 break-words " + (undone.has(e.id) ? "line-through text-muted" : "")}>
                    {t?.name ?? "?"} <span className="font-semibold tabular-nums">{signed(e.points)}</span>
                    {e.reason ? <span className="text-muted"> · {e.reason}</span> : null}
                  </span>
                  {!isUndo && !undone.has(e.id) && (
                    <button type="button" disabled={busy === e.id}
                      onClick={async () => { setBusy(e.id); try { await onUndo(e); } finally { setBusy(null); } }}
                      className="shrink-0 min-h-[44px] px-3 rounded-xl text-xs font-semibold text-muted underline underline-offset-4 hover:text-cream disabled:opacity-40"
                      aria-label={`Undo ${t?.name ?? "team"} ${signed(e.points)}`}>
                      Undo
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

function NewSeasonModal({ teams, onClose, onCreated }: { teams: Team[]; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  const [start, setStart] = useState(todayLocal()); // local date: toISOString() is UTC, a day ahead on US evenings
  const [end, setEnd] = useState("");
  const [months, setMonths] = useState(2); // default: teams last 2 months
  // One mascot per existing team row; the app picks a fresh pairing up front.
  const [picks, setPicks] = useState<Mascot[]>(() => pickMascots(Math.max(teams.length, 2)));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    // Derive end date from start + months
    // Local dates only: new Date("YYYY-MM-DD") is UTC midnight, which put the
    // end a day early across a daylight-saving change. Clamp to the month's
    // last day (Dec 31 + 2 months is Feb 28, not Mar 3).
    if (start && months) {
      const s = fromYmd(start);
      const lastDay = new Date(s.getFullYear(), s.getMonth() + months + 1, 0).getDate();
      setEnd(ymd(new Date(s.getFullYear(), s.getMonth() + months, Math.min(s.getDate(), lastDay))));
    }
  }, [start, months]);

  const shuffle = () => setPicks(pickMascots(Math.max(teams.length, 2)));

  const setPickAt = (i: number, mascotName: string) => {
    const m = MASCOTS.find((x) => x.name === mascotName);
    if (!m) return;
    setPicks((prev) => prev.map((p, idx) => (idx === i ? m : p)));
  };

  const create = async () => {
    if (!name.trim() || saving) return;
    setErr(null);
    if (teams.length === 0) { setErr("No team rows exist to assign mascots to."); return; }
    setSaving(true);
    const { data, error } = await supabase.from("contests").insert({
      name, start_date: start, end_date: end || null, duration_months: months, status: "active",
    }).select().single();
    if (error) { setSaving(false); setErr(error.message); return; }
    // Give each team a fresh mascot, link to the new season, reset scores.
    for (let i = 0; i < teams.length; i++) {
      const m = picks[i] ?? picks[i % picks.length];
      await supabase.from("teams").update({
        name: m.name, mascot: m.name, icon: m.emoji,
        contest_id: (data as any).id, total_score: 0,
      }).eq("id", teams[i].id);
    }
    // Un-assign every student so the roster can be re-shuffled onto the new teams.
    // Student names are kept — only team_id is cleared.
    await supabase.from("students").update({ team_id: null }).not("id", "is", null);
    onCreated();
  };

  const chosenNames = new Set(picks.map((p) => p.name));

  return (
    <div className="safe-overlay fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
      <div className="card p-4 w-full max-w-md space-y-3 max-h-full overflow-y-auto">
        <h2>New Season</h2>
        <div><label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fall 2026" /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label>Start</label><DateInput value={start} onChange={setStart} /></div>
          <div><label>Length (months)</label><input type="number" min={1} max={12} value={months} onChange={(e) => setMonths(parseInt(e.target.value) || 1)} /></div>
        </div>
        <div><label>Ends (auto)</label><DateInput value={end} onChange={setEnd} /></div>

        <div>
          <div className="flex items-center justify-between">
            <label>Team mascots</label>
            <button type="button" onClick={shuffle} className="btn btn-ghost text-xs">🎲 Shuffle</button>
          </div>
          <div className="space-y-2 mt-1">
            {teams.map((t, i) => {
              const m = picks[i] ?? picks[i % picks.length];
              return (
                <div key={t.id} className="flex items-center gap-2">
                  <span className="text-2xl w-8 text-center">{m?.emoji}</span>
                  <select
                    className="flex-1"
                    value={m?.name}
                    onChange={(e) => setPickAt(i, e.target.value)}
                  >
                    {MASCOTS.map((opt) => (
                      <option key={opt.name} value={opt.name} disabled={opt.name !== m?.name && chosenNames.has(opt.name)}>
                        {opt.emoji} {opt.name}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>

        <p className="text-xs text-muted">Starting a new season renames the teams to the mascots above, resets all scores to 0, and un-assigns students (their names are kept) so you can re-shuffle the roster.</p>
        {err && <p className="text-red-400 text-sm">{err}</p>}
        <div className="flex gap-2 justify-end">
          <button onClick={onClose} className="btn btn-ghost">Cancel</button>
          <button onClick={create} disabled={saving} className="btn btn-primary">{saving ? "Starting…" : "Start Season"}</button>
        </div>
      </div>
    </div>
  );
}
