"use client";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { supabase, safeAddPoints, withWaitingPoints } from "@/lib/supabase";
import { PageSkeleton } from "@/components/Skeleton";
import { notifyTeamsChanged } from "@/components/ScoreBar";
import { useMe } from "@/lib/me";
import { todayLocal } from "@/lib/dates";
import type { Itinerary, Team, Student } from "@/lib/types";
import PageHeader from "@/components/PageHeader";
import { showToast } from "@/components/Toast";
import { PRACTICE_SUNDAY, isPracticeId } from "@/lib/practice";
import { savedRecaps, thisRun, type SavedRow } from "@/lib/recap";

const REASON = "Memory verse recites";

// Memory Verse Check. Kids checked in for this Sunday come first and the rest
// of the roster folds away. Each tap gives the kid's team its point straight
// away, and tapping again takes it back, so there's nothing to sync at the end.
// If Check-in isn't used (switched off, or nobody checked in yet) the whole
// roster shows, as before.
export default function VerseCheckPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useMe();
  const [it, setIt] = useState<Itinerary | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [done, setDoneState] = useState<Set<string>>(new Set());
  // Kids checked in for this Sunday; null = not using check-in here.
  const [present, setPresent] = useState<Set<string> | null>(null);
  // Points given to each team for THIS Sunday's verse (from score_events).
  const [applied, setApplied] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<Set<string>>(new Set()); // teams with "Not checked in" unfolded
  const [flash, setFlash] = useState("");
  const [failed, setFailed] = useState<"" | "missing" | "error">("");
  const bumping = useRef(new Set<string>()); // teams with a ±1 still saving
  const tapping = useRef(new Set<string>()); // kids whose tap is still saving
  const doneRef = useRef(done);
  const teamsRef = useRef(teams);
  teamsRef.current = teams;
  const appliedRef = useRef<Record<string, number>>({});
  const giving = useRef(new Set<string>()); // teams whose missing points are being given
  const setDone = (f: (prev: Set<string>) => Set<string>) => setDoneState((prev) => (doneRef.current = f(prev)));

  const say = (msg: string) => { setFlash(msg); setTimeout(() => setFlash(""), 4000); };

  const practice = isPracticeId(id);

  const load = async () => {
    // Practice Sunday (lib/practice.ts): the pretend Sunday isn't in the
    // database. Show the real teams and roster, read-only; ticks stay on
    // screen, and the score helpers do nothing on practice pages.
    if (practice) {
      const [{ data: t, error: tErr }, { data: s, error: sErr }] = await Promise.all([
        supabase.from("teams").select("*").order("name"),
        supabase.from("students").select("*").order("name"),
      ]);
      if (tErr || sErr) { setFailed("error"); return; }
      setFailed("");
      setIt(PRACTICE_SUNDAY); setTeams((t ?? []) as Team[]); setStudents((s ?? []) as Student[]);
      setPresent(null);
      return;
    }
    const [{ data: it, error: itErr }, { data: t, error: tErr }, { data: s, error: sErr }, { data: r, error: rErr }, { data: events, error: eErr }, { data: recaps }] = await Promise.all([
      supabase.from("itineraries").select("*").eq("id", id).maybeSingle(),
      supabase.from("teams").select("*").order("name"),
      supabase.from("students").select("*").order("name"),
      supabase.from("memory_verse_recites").select("student_id,created_at").eq("itinerary_id", id),
      supabase.from("score_events").select("team_id,points,created_at").eq("itinerary_id", id).eq("reason", REASON),
      savedRecaps(id),
    ]);
    // A failed read used to leave "Loading…" up for good, or (for the other
    // lists) wipe the check marks and the applied counts off the screen.
    if (itErr || tErr || sErr || rErr || eErr) { if (!it) setFailed("error"); return; }
    if (!it) { setFailed("missing"); return; }
    setFailed("");
    setIt(it as Itinerary); setTeams(await withWaitingPoints((t ?? []) as Team[])); setStudents((s ?? []) as Student[]);
    // Led again after a finished group: a fresh list, with that group's ticks
    // and points left to its own recap (lib/recap).
    const counts = thisRun((recaps ?? []) as SavedRow[], (it as Itinerary).led_at);
    setDone(() => new Set(((r ?? []) as { student_id: string; created_at: string }[]).filter((x) => counts(x.created_at)).map((x) => x.student_id)));
    const a: Record<string, number> = {};
    for (const e of ((events ?? []) as { team_id: string; points: number; created_at: string }[]).filter((x) => counts(x.created_at))) a[e.team_id] = (a[e.team_id] || 0) + e.points;
    setApplied(a);

    // Who's here: this Sunday's check-ins (its date, or today if it has none).
    // Any problem reading them just means the whole roster shows.
    if (!can("checkin")) { setPresent(null); return; }
    const day = (it as Itinerary).scheduled_date || todayLocal();
    const att = await supabase.from("attendance").select("student_id").eq("service_date", day);
    const ids = new Set(((att.data ?? []) as { student_id: string }[]).map((x) => x.student_id));
    setPresent(att.error || ids.size === 0 ? null : ids);
  };
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  appliedRef.current = applied;

  // Sundays ticked before each tap gave its point: give the points the ticks
  // are owed in one go. Shown only while ticks outnumber points given.
  const giveMissing = async (team: Team, n: number) => {
    if (n <= 0 || giving.current.has(team.id)) return;
    giving.current.add(team.id);
    try {
      if (await changeScore(team.id, n)) showToast(`${team.name} +${n} for the verse`, { undo: () => bumpRef.current(team.id, -n, true) });
      else say("Couldn't change the score. Check you're signed in and try again.");
    } finally { giving.current.delete(team.id); }
  };

  const changeScore = async (teamId: string, delta: number): Promise<boolean> => {
    if (!(await safeAddPoints({ p_team_id: teamId, p_points: delta, p_reason: REASON, p_itinerary_id: id }))) return false;
    notifyTeamsChanged();
    setApplied((a) => ({ ...a, [teamId]: (a[teamId] ?? 0) + delta }));
    setTeams((ts) => ts.map((x) => (x.id === teamId ? { ...x, total_score: x.total_score + delta } : x)));
    return true;
  };

  // Show the tap at once, save it, then give (or take back) the team's point.
  // One save per kid at a time, so a double tap can't give two points.
  const toggle = async (s: Student, fromUndo = false): Promise<void> => {
    if (tapping.current.has(s.id)) return;
    tapping.current.add(s.id);
    try {
      const wasDone = doneRef.current.has(s.id);
      const flip = (on: boolean) => setDone((prev) => {
        const next = new Set(prev);
        if (on) next.add(s.id); else next.delete(s.id);
        return next;
      });
      flip(!wasDone);
      const { error } = practice ? { error: null } : wasDone
        ? await supabase.from("memory_verse_recites").delete().eq("itinerary_id", id).eq("student_id", s.id)
        : await supabase.from("memory_verse_recites").upsert(
          // One row per kid per Sunday: a kid who said it in an earlier run too gets it re-dated to this one.
          { itinerary_id: id, student_id: s.id, success: true, created_at: new Date().toISOString() }, { onConflict: "itinerary_id,student_id" });
      if (error) { flip(wasDone); say("Couldn't save that tap. Try again."); return; }
      const team = s.team_id ? teamsRef.current.find((t) => t.id === s.team_id) : undefined;
      // Unticking only takes back a point the team actually got: Sundays
      // ticked before per-tap points (no Sync pressed) have ticks but no points.
      let scored = !!team && (!wasDone || (appliedRef.current[team.id] ?? 0) > 0);
      if (team && scored && !(await changeScore(team.id, wasDone ? -1 : 1))) {
        scored = false;
        say(`Saved ${s.name}'s check mark, but the score didn't change. Use the ±1 buttons to fix it.`);
      }
      if (!fromUndo) {
        const pts = scored && team ? ` · ${team.name} ${wasDone ? "−1" : "+1"}` : "";
        showToast(`${s.name} ${wasDone ? "unticked" : "said the verse"}${pts}`, { undo: () => toggleRef.current(s, true) });
      }
    } finally { tapping.current.delete(s.id); }
  };
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;

  // Fix-ups that don't belong to one kid (an extra kid we forgot to enter).
  const bump = async (teamId: string, delta: number, fromUndo = false): Promise<void> => {
    // One change per team at a time: a double tap used to apply twice from
    // the same starting count (−1 twice past the 0 floor).
    if (bumping.current.has(teamId)) return;
    if ((applied[teamId] ?? 0) + delta < 0) return;
    bumping.current.add(teamId);
    let ok = false;
    try { ok = await changeScore(teamId, delta); } finally { bumping.current.delete(teamId); }
    const team = teamsRef.current.find((t) => t.id === teamId);
    if (ok && !fromUndo) showToast(`${team?.name ?? "Team"} ${delta > 0 ? "+" : "−"}${Math.abs(delta)}`, { undo: () => bumpRef.current(teamId, -delta, true) });
    else if (!ok) say("Couldn't change the score. Check you're signed in and try again.");
  };
  const bumpRef = useRef(bump);
  bumpRef.current = bump;

  if (failed && !it) return (
    <div className="space-y-4">
      <PageHeader title="Memory Verse Check" backHref="/plans" backLabel="Plans" />
      <p role="alert" className="card p-4 text-sm text-muted">
        {failed === "missing" ? "This Sunday isn't here any more. It may have been deleted." : "Couldn't load it. Check your connection and try again."}
      </p>
    </div>
  );
  if (!it) return <PageSkeleton />;

  // Kids shown up front: checked in, or already ticked (so a tick never hides).
  const upFront = (s: Student) => !present || present.has(s.id) || done.has(s.id);
  const teamIds = new Set(teams.map((t) => t.id));
  const noTeam = students.filter((s) => !s.team_id || !teamIds.has(s.team_id));
  const groups: { key: string; team: Team | null; kids: Student[] }[] = [
    ...teams.map((t) => ({ key: t.id, team: t, kids: students.filter((s) => s.team_id === t.id) })),
    ...(noTeam.length ? [{ key: "none", team: null, kids: noTeam }] : []),
  ];

  const kidButton = (s: Student) => (
    <li key={s.id}>
      <button type="button" onClick={() => toggle(s)} aria-pressed={done.has(s.id)}
        className={"w-full flex items-center gap-3 min-h-[52px] px-3 rounded-xl text-left text-base border active:scale-[.99] transition " +
          (done.has(s.id) ? "bg-green-700/40 border-green-500" : "bg-ink border-line2")}>
        <span aria-hidden className={"shrink-0 flex items-center justify-center w-6 h-6 rounded-full border-2 " +
          (done.has(s.id) ? "bg-green-500 border-green-500 text-ink" : "border-line3")}>
          {done.has(s.id) && <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M3 8.5l3.2 3L13 4.5" /></svg>}
        </span>
        <span className="min-w-0 break-words">{s.name}</span>
      </button>
    </li>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="Memory Verse Check" backHref={`/itineraries/${id}/lead`} backLabel="Leader"
        subtitle="Tap each kid who says the verse. Their team gets the point right away; tap again to take it back." />

      {it.memory_verse && (
        <div className="card p-4 border-yellow-600">
          <div className="text-xs text-yellow-500">This week&apos;s verse</div>
          <div className="italic mt-1 whitespace-pre-line text-lg">{it.memory_verse}</div>
        </div>
      )}

      {flash && <p role="alert" className="text-sm rounded-2xl border border-line3 bg-raised2 px-4 py-2">{flash}</p>}
      {can("checkin") && !present && (
        <p className="text-xs text-muted">Nobody&apos;s checked in for this Sunday yet, so everyone on the roster is listed.</p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {groups.map(({ key, team, kids }) => {
          const front = kids.filter(upFront);
          const rest = kids.filter((s) => !upFront(s));
          const count = kids.filter((s) => done.has(s.id)).length;
          const unfolded = open.has(key);
          if (!team && front.length === 0 && rest.length === 0) return null;
          return (
            <div key={key} className="card p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold min-w-0 break-words">{team ? `${team.icon ?? ""} ${team.name}`.trim() : "No team"}</div>
                <div className="text-2xl font-mono shrink-0" aria-label={`${count} said the verse`}>{count}</div>
              </div>
              {team ? (
                <div className="flex items-center gap-2 mt-2">
                  <div className="text-xs text-muted flex-1">Points this Sunday: <span className="font-mono text-cream">{applied[team.id] ?? 0}</span></div>
                  <button type="button" onClick={() => bump(team.id, -1)} className="btn btn-ghost !px-4" aria-label={`${team.name} minus 1`}>−1</button>
                  <button type="button" onClick={() => bump(team.id, +1)} className="btn btn-ghost !px-4" aria-label={`${team.name} plus 1`}>+1</button>
                </div>
              ) : (
                <p className="text-xs text-muted mt-1">Not on a team, so no points. Assign them on Teams → Roster.</p>
              )}
              {team && count > (applied[team.id] ?? 0) && (
                <button type="button" onClick={() => giveMissing(team, count - (applied[team.id] ?? 0))}
                  className="btn btn-primary w-full mt-2">
                  Give the missing {count - (applied[team.id] ?? 0)} point{count - (applied[team.id] ?? 0) === 1 ? "" : "s"}
                </button>
              )}
              <ul className="mt-2 space-y-1">
                {front.map(kidButton)}
                {front.length === 0 && <li className="text-xs text-muted py-2">Nobody from this team is checked in.</li>}
              </ul>
              {rest.length > 0 && (
                <>
                  <button type="button" aria-expanded={unfolded}
                    onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(key)) n.delete(key); else n.add(key); return n; })}
                    className="flex items-center gap-2 min-h-[44px] text-sm font-semibold text-muted hover:text-cream">
                    <span aria-hidden className={"transition-transform " + (unfolded ? "rotate-90" : "")}>›</span>
                    Not checked in ({rest.length})
                  </button>
                  {unfolded && <ul className="space-y-1 opacity-80">{rest.map(kidButton)}</ul>}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
