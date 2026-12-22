"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useMe, displayName } from "@/lib/me";
import { todayLocal } from "@/lib/dates";
import type { Student, Team } from "@/lib/types";
import { useTeams } from "@/components/ScoreBar";
import { showToast } from "@/components/Toast";
import PageHeader from "@/components/PageHeader";
import DateInput from "@/components/DateInput";
import { ToolsTabs } from "@/components/nav/SectionTabs";
import SetupNote from "@/components/leader/SetupNote";
import {
  addDays, ago, birthdayThisWeek, driftingAway, niceDate, notSetUp, MISSED,
  type Attendance, type StudentCare,
} from "@/lib/leader";

const HISTORY_DAYS = 120;   // how far back to read check-ins (first-timers, "haven't seen")
const FOLLOW_UP_DAYS = 56;  // first-timers stay on the follow-up list this long

// "random" picks one of the teams with the fewest kids, so new kids even the
// teams out instead of all landing on one by chance.
type TeamChoice = "random" | "none" | string;
function pickTeam(choice: TeamChoice, teams: Team[], students: Student[]): string | null {
  if (choice === "none" || teams.length === 0) return null;
  if (choice !== "random") return teams.some((t) => t.id === choice) ? choice : null;
  const size = new Map(teams.map((t) => [t.id, 0]));
  for (const s of students) if (s.team_id && size.has(s.team_id)) size.set(s.team_id, size.get(s.team_id)! + 1);
  const least = Math.min(...size.values());
  const smallest = teams.filter((t) => size.get(t.id) === least);
  return smallest[Math.floor(Math.random() * smallest.length)].id;
}

// Check-in: tap each kid as they arrive. Two phones at the door see each
// other's taps. New kids are added here as first-timers, and the lists below
// say who needs a hello this week and who we haven't seen in a while.
export default function CheckinPage() {
  const { profile, can } = useMe();
  const care = can("care");
  const [date, setDate] = useState(todayLocal());
  const [students, setStudents] = useState<Student[]>([]);
  const [rows, setRows] = useState<Attendance[]>([]);
  const [cares, setCares] = useState<Record<string, StudentCare>>({});
  const [state, setState] = useState<"loading" | "ok" | "setup" | "error">("loading");
  const [find, setFind] = useState("");
  const [adding, setAdding] = useState(false);
  const [showHere, setShowHere] = useState(false); // "Here (N)" starts folded away
  const [teamList] = useTeams();
  const teams = teamList ?? [];
  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  // Kids whose tap is still saving. Per kid: one busy flag for the whole list
  // silently dropped every other tap while a save was in flight, so at a busy
  // door the second and third kids never got checked in.
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const addingKid = useRef(false); // a double tap on "Add" made the kid twice
  const [flash, setFlash] = useState("");

  const loadAttendance = useCallback(async () => {
    const { data, error } = await supabase.from("attendance").select("*")
      .gte("service_date", addDays(date, -HISTORY_DAYS)).lte("service_date", addDays(date, 7));
    if (error) return error;
    setRows((data ?? []) as Attendance[]);
    return null;
  }, [date]);

  const load = useCallback(async () => {
    const [s, aErr, c] = await Promise.all([
      supabase.from("students").select("id, name, team_id").order("name"),
      loadAttendance(),
      care ? supabase.from("student_care").select("*") : Promise.resolve({ data: [], error: null }),
    ]);
    const err = aErr ?? s.error ?? (c.error && !notSetUp(c.error.code) ? c.error : null);
    if (err) { setState(notSetUp(err.code) ? "setup" : "error"); return; }
    setStudents((s.data ?? []) as Student[]);
    setCares(Object.fromEntries(((c.data ?? []) as StudentCare[]).map((x) => [x.student_id, x])));
    setState("ok");
  }, [loadAttendance, care]);

  useEffect(() => { load(); }, [load]);

  // Live: another leader's taps show up here.
  useEffect(() => {
    const channel = supabase.channel("attendance:checkin")
      .on("postgres_changes", { event: "*", schema: "public", table: "attendance" }, () => { loadAttendance(); })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [loadAttendance]);

  const say = (msg: string) => { setFlash(msg); setTimeout(() => setFlash(""), 4000); };
  const reload = useRef(loadAttendance);
  reload.current = loadAttendance;

  const here = useMemo(() => new Map(rows.filter((r) => r.service_date === date).map((r) => [r.student_id, r])), [rows, date]);
  const firstTimersToday = [...here.values()].filter((r) => r.first_visit).length;
  const nameOf = useMemo(() => new Map(students.map((s) => [s.id, s.name])), [students]);

  async function toggle(s: Student) {
    if (busy.has(s.id)) return;
    setBusy((b) => new Set(b).add(s.id));
    const row = here.get(s.id);
    const day = date;
    let ok = true;
    if (row) {
      setRows((rs) => rs.filter((r) => r.id !== row.id));
      const { error } = await supabase.from("attendance").delete().eq("id", row.id);
      if (error) { ok = false; say(`Couldn't undo ${s.name}. Try again.`); }
    } else {
      const { data, error } = await supabase.from("attendance")
        .insert({ student_id: s.id, service_date: day }).select().single();
      if (error && error.code !== "23505") { ok = false; say(`Couldn't check in ${s.name}. Try again.`); }
      if (data) setRows((rs) => [...rs.filter((r) => r.id !== data.id), data as Attendance]);
    }
    await loadAttendance();
    setBusy((b) => { const n = new Set(b); n.delete(s.id); return n; });
    // A checked-in kid folds away under "Here", so offer the way back.
    if (ok) showToast(row ? `${s.name} unchecked` : `${s.name} checked in`, { undo: () => setPresent(s, !!row, day, row) });
  }

  // Undo from the toast: put the kid's check-in for that day back as it was.
  // An accidental un-check is undone by putting the deleted row back whole,
  // so "First time" and any follow-up note come back with it.
  // (Reads the latest list through a ref; the date on screen may have moved.)
  async function setPresent(s: Student, on: boolean, day: string, was?: Attendance) {
    const { error } = on
      ? await supabase.from("attendance").insert((was ?? { student_id: s.id, service_date: day }) as Partial<Attendance>)
      : await supabase.from("attendance").delete().eq("student_id", s.id).eq("service_date", day);
    if (error && error.code !== "23505") say(`Couldn't undo ${s.name}. Try again.`);
    await reload.current();
  }

  async function addKid(name: string, firstVisit: boolean, team: TeamChoice = "random"): Promise<boolean> {
    const clean = name.trim().replace(/\s+/g, " ");
    if (!clean || addingKid.current) return false;
    if (students.some((s) => s.name.toLowerCase() === clean.toLowerCase())) {
      say(`${clean} is already on the list.`);
      setFind(clean);
      return false;
    }
    addingKid.current = true;
    const team_id = pickTeam(team, teams, students);
    const { data, error } = await supabase.from("students").insert({ name: clean, team_id }).select("id, name, team_id").single();
    addingKid.current = false;
    if (error || !data) { say("Couldn't add them. Try again."); return false; }
    setStudents((ss) => [...ss, data as Student].sort((a, b) => a.name.localeCompare(b.name)));
    const { error: aErr } = await supabase.from("attendance")
      .insert({ student_id: data.id, service_date: date, first_visit: firstVisit });
    if (aErr) say(`Added ${clean}, but couldn't check them in. Tap their name.`);
    else {
      const t = team_id ? teamById.get(team_id) : null;
      const onTeam = t ? ` They're on ${t.icon ? t.icon + " " : ""}${t.name}.` : "";
      say((firstVisit ? `Welcome, ${clean}! They're on the follow-up list.` : `${clean} added and checked in.`) + onTeam);
    }
    setFind("");
    await loadAttendance();
    return true;
  }

  const q = find.trim().toLowerCase();
  const shown = q ? students.filter((s) => s.name.toLowerCase().includes(q)) : students;
  // Who's left to arrive comes first; kids already here fold away below.
  // While searching, every match shows in one list (so a tap can be undone).
  const notHere = q ? shown : shown.filter((s) => !here.has(s.id));
  const hereShown = q ? [] : shown.filter((s) => here.has(s.id));
  const noTeam = teams.length > 0 ? students.filter((s) => !s.team_id || !teamById.has(s.team_id)).length : 0;
  const isToday = date === todayLocal();

  const kidRow = (s: Student) => {
    const row = here.get(s.id);
    const c = cares[s.id];
    const bday = c && birthdayThisWeek(c, date);
    const team = s.team_id ? teamById.get(s.team_id) : undefined;
    return (
      <li key={s.id} className="flex items-stretch gap-1.5">
        <button type="button" onClick={() => toggle(s)} aria-pressed={!!row} disabled={busy.has(s.id)}
          className={"flex-1 min-w-0 flex items-center gap-3 min-h-[52px] px-4 rounded-2xl border text-left active:scale-[.99] transition " +
            (row ? "bg-cream text-ink border-cream" : "bg-raised border-line2 text-cream")}>
          <span aria-hidden className={"shrink-0 flex items-center justify-center w-6 h-6 rounded-full border-2 " +
            (row ? "bg-ink border-ink text-cream" : "border-line3")}>
            {row && <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M3 8.5l3.2 3L13 4.5" /></svg>}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block font-semibold truncate">{s.name}{bday && <span className="ml-1.5" aria-label="birthday this week">🎂</span>}</span>
            {(c?.allergies.trim() || row?.first_visit) && (
              <span className="flex flex-wrap gap-1 mt-0.5">
                {row?.first_visit && <span className={"text-[11px] rounded-full px-2 border " + (row ? "border-ink" : "border-line3")}>First time</span>}
                {c?.allergies.trim() && (
                  <span className="text-[11px] rounded-full px-2 bg-red-600 text-white truncate max-w-full">Allergy: {c.allergies.trim()}</span>
                )}
              </span>
            )}
          </span>
          {teams.length > 0 && <TeamDot team={team} on={!!row} />}
        </button>
        {care && (
          <Link href={`/kids/${s.id}`} aria-label={`About ${s.name}`}
            className="shrink-0 flex items-center justify-center w-12 rounded-2xl border border-line2 bg-raised text-muted hover:text-cream">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
          </Link>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <ToolsTabs />
        <PageHeader title="Check-in" subtitle="Tap each kid as they come in. Tap again to undo." />
      </div>

      <div className="flex items-center gap-2">
        <button type="button" className="btn btn-ghost px-3 shrink-0" aria-label="A week earlier" onClick={() => setDate(addDays(date, -7))}>‹</button>
        <DateInput value={date} onChange={(v) => v && setDate(v)} className="text-center" />
        <button type="button" className="btn btn-ghost px-3 shrink-0" aria-label="A week later" onClick={() => setDate(addDays(date, 7))}>›</button>
      </div>
      {!isToday && (
        <button type="button" className="text-sm text-muted underline -mt-2" onClick={() => setDate(todayLocal())}>Back to today</button>
      )}

      {state === "setup" ? <SetupNote what="Check-in" /> :
       state === "error" ? <p role="alert" className="card p-4 text-sm text-red-400">Couldn&apos;t load check-in. Check your connection and try again.</p> :
       state === "loading" ? <p className="text-sm text-muted">Loading…</p> : (
        <>
          <section className="rounded-[24px] bg-cream text-ink px-4 py-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-4xl font-semibold tabular-nums leading-none">{here.size}</div>
              <div className="text-sm text-muted-ink mt-1">
                here {isToday ? "today" : `on ${niceDate(date)}`}
                {firstTimersToday > 0 && ` · ${firstTimersToday} first time${firstTimersToday === 1 ? "" : "s"}`}
              </div>
            </div>
            <button type="button" onClick={() => setAdding((v) => !v)}
              className="shrink-0 flex items-center justify-center h-11 px-5 rounded-full bg-ink text-cream font-semibold active:scale-[.98] transition-transform">
              {adding ? "Close" : "+ New kid"}
            </button>
          </section>

          {flash && <p role="status" className="text-sm rounded-2xl border border-line3 bg-raised2 px-4 py-2">{flash}</p>}

          {adding && <NewKid initial={find} teams={teams} onAdd={async (n, f, t) => { if (await addKid(n, f, t)) setAdding(false); }} />}

          {noTeam > 0 && (
            <Link href="/teams?tab=roster" className="flex items-center justify-between gap-3 rounded-2xl border border-line3 bg-raised2 px-4 min-h-[44px] text-sm">
              <span>{noTeam} kid{noTeam === 1 ? "" : "s"} without a team</span>
              <span className="font-semibold underline underline-offset-4 shrink-0">Assign</span>
            </Link>
          )}

          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a kid"
            aria-label="Find a kid" autoComplete="off" />

          {students.length === 0 ? (
            <p className="card p-4 text-sm text-muted">No kids on the roster yet. Add the first one with + New kid.</p>
          ) : (
            <>
              <ul className="space-y-1.5" aria-label={q ? "Kids" : "Not here yet"}>
                {notHere.map(kidRow)}
                {!q && notHere.length === 0 && (
                  <li className="card p-4 text-sm text-muted">Everyone on the roster is here.</li>
                )}
                {q && shown.length === 0 && (
                  <li>
                    <button type="button" className="btn btn-ghost w-full" onClick={() => addKid(find, true)}>
                      + Add “{find.trim()}” as a first-timer
                    </button>
                  </li>
                )}
              </ul>
              {hereShown.length > 0 && (
                <section className="space-y-1.5">
                  <button type="button" onClick={() => setShowHere((v) => !v)} aria-expanded={showHere}
                    className="flex items-center gap-2 min-h-[44px] text-sm font-semibold text-muted hover:text-cream">
                    <span aria-hidden className={"transition-transform " + (showHere ? "rotate-90" : "")}>›</span>
                    Here ({hereShown.length})
                  </button>
                  {showHere && <ul className="space-y-1.5" aria-label="Here">{hereShown.map(kidRow)}</ul>}
                </section>
              )}
            </>
          )}

          <FollowUps rows={rows} date={date} nameOf={nameOf} who={displayName(profile)} onChange={loadAttendance} />
          <Drifting rows={rows} date={date} nameOf={nameOf} />
        </>
      )}
    </div>
  );
}

function NewKid({ initial, teams, onAdd }: {
  initial: string; teams: Team[]; onAdd: (name: string, firstVisit: boolean, team: TeamChoice) => void;
}) {
  const [name, setName] = useState(initial);
  const [first, setFirst] = useState(true);
  const [team, setTeam] = useState<TeamChoice>("random");
  const [saving, setSaving] = useState(false);
  const submit = async () => { if (!name.trim() || saving) return; setSaving(true); await onAdd(name, first, team); setSaving(false); };
  return (
    <form className="card p-4 space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div>
        <label htmlFor="new-kid">Name</label>
        <input id="new-kid" value={name} onChange={(e) => setName(e.target.value)} placeholder="First name and last initial"
          autoFocus autoComplete="off" maxLength={60} />
      </div>
      <label className="flex items-center gap-3 text-sm text-cream mb-0 min-h-[44px]">
        <input type="checkbox" checked={first} onChange={(e) => setFirst(e.target.checked)} className="w-5 h-5 min-h-0 p-0 accent-[#F6F4EE]" />
        First time here (adds them to the follow-up list)
      </label>
      {teams.length > 0 && (
        <div>
          <label htmlFor="new-kid-team">Team</label>
          <select id="new-kid-team" value={team} onChange={(e) => setTeam(e.target.value)}>
            <option value="random">🎲 Random (evens out the teams)</option>
            {teams.map((t) => <option key={t.id} value={t.id}>{t.icon ? `${t.icon} ` : ""}{t.name}</option>)}
            <option value="none">No team yet</option>
          </select>
        </div>
      )}
      <button type="submit" className="btn btn-primary w-full" disabled={!name.trim() || saving}>
        {saving ? "Adding…" : "Add and check in"}
      </button>
    </form>
  );
}

// The kid's team at the end of their row: the mascot in a small circle, or a
// dashed empty circle when they're not on a team yet.
function TeamDot({ team, on }: { team: Team | undefined; on: boolean }) {
  if (!team) return (
    <span role="img" aria-label="No team" title="No team"
      className={"shrink-0 w-7 h-7 rounded-full border-2 border-dashed " + (on ? "border-ink/40" : "border-line3")} />
  );
  return (
    <span role="img" aria-label={`Team ${team.name}`} title={team.name}
      className={"shrink-0 flex items-center justify-center w-7 h-7 rounded-full text-sm leading-none " + (on ? "bg-ink/10" : "bg-raised2 border border-line3")}>
      {team.icon || team.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

// First-timers from the last 8 weeks. Open ones first; done ones fold away.
function FollowUps({ rows, date, nameOf, who, onChange }: {
  rows: Attendance[]; date: string; nameOf: Map<string, string>; who: string; onChange: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState("");
  const since = addDays(date, -FOLLOW_UP_DAYS);
  const firsts = rows.filter((r) => r.first_visit && r.service_date >= since && r.service_date <= date && nameOf.has(r.student_id))
    .sort((a, b) => b.service_date.localeCompare(a.service_date));
  const todo = firsts.filter((r) => !r.follow_up_done_at);
  const done = firsts.filter((r) => r.follow_up_done_at);
  if (firsts.length === 0) return null;

  async function save(r: Attendance, doneNow: boolean) {
    setError("");
    const { error } = await supabase.from("attendance").update(doneNow
      ? { follow_up_done_at: new Date().toISOString(), follow_up_by_name: who.slice(0, 80), follow_up_note: note.trim().slice(0, 500) }
      : { follow_up_done_at: null, follow_up_by_name: "", follow_up_note: "" }).eq("id", r.id);
    if (error) { setError("Couldn't save. Try again."); return; }
    setOpen(null); setNote(""); onChange();
  }

  return (
    <section className="space-y-2">
      <div>
        <h2>First-timers</h2>
        <p className="text-xs text-muted">
          {todo.length === 0 ? "Everyone new has had a hello." : `${todo.length} still need${todo.length === 1 ? "s" : ""} a hello this week.`}
        </p>
      </div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {todo.length > 0 && <ul className="card divide-y divide-line2">
        {todo.map((r) => (
          <li key={r.id} className="px-4 py-3 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold truncate">{nameOf.get(r.student_id)}</div>
                <div className="text-xs text-muted">First came {niceDate(r.service_date)}</div>
              </div>
              {open !== r.id && (
                <button type="button" className="btn btn-ghost shrink-0" onClick={() => { setOpen(r.id); setNote(""); }}>Followed up</button>
              )}
            </div>
            {open === r.id && (
              <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); save(r, true); }}>
                <label htmlFor={`fu-${r.id}`}>How? (optional)</label>
                <input id={`fu-${r.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500}
                  placeholder="e.g. Said hi at pickup, invited to the lock-in" autoFocus />
                <div className="flex gap-2">
                  <button type="submit" className="btn btn-primary flex-1">Save</button>
                  <button type="button" className="btn btn-ghost flex-1" onClick={() => setOpen(null)}>Cancel</button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>}
      {done.length > 0 && (
        <>
          <button type="button" className="text-sm font-semibold text-muted underline" onClick={() => setShowDone((v) => !v)}>
            {showDone ? "Hide" : "Show"} followed up ({done.length})
          </button>
          {showDone && (
            <ul className="card divide-y divide-line2">
              {done.map((r) => (
                <li key={r.id} className="px-4 py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{nameOf.get(r.student_id)}</div>
                    <div className="text-xs text-muted">
                      First came {niceDate(r.service_date)} · ✓ {r.follow_up_by_name || "someone"}, {ago(r.follow_up_done_at!)}
                    </div>
                    {r.follow_up_note && <div className="text-sm text-soft mt-1">{r.follow_up_note}</div>}
                  </div>
                  <button type="button" className="text-xs text-muted underline shrink-0 min-h-[44px]" onClick={() => save(r, false)}>Undo</button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

// Regulars who've missed the last few check-in days.
function Drifting({ rows, date, nameOf }: { rows: Attendance[]; date: string; nameOf: Map<string, string> }) {
  const list = driftingAway(rows, date).filter((d) => nameOf.has(d.student_id));
  if (list.length === 0) return null;
  return (
    <section className="space-y-2">
      <div>
        <h2>Haven&apos;t seen lately</h2>
        <p className="text-xs text-muted">Came at least twice, then missed the last {MISSED} Sundays. A quick “we miss you” goes a long way.</p>
      </div>
      <ul className="card divide-y divide-line2">
        {list.map((d) => (
          <li key={d.student_id} className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="font-semibold truncate">{nameOf.get(d.student_id)}</span>
            <span className="text-xs text-muted shrink-0">Last here {niceDate(d.last)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
