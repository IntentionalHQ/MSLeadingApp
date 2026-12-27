"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { supabase, safeUpdate } from "@/lib/supabase";
import type { Itinerary, Section } from "@/lib/types";
import { SECTION_LABEL } from "@/lib/types";
import { gameLabel, gameRoutePath } from "@/lib/games";
import { buildTimeline, totalMinutes } from "@/lib/schedule";
import { formatClock, parseClock } from "@/lib/dates";
import VerticalPager from "@/components/VerticalPager";
import PageHeader from "@/components/PageHeader";
import LoadFailed, { loadFail, type LoadFail } from "@/components/LoadFailed";
import AutoTextarea from "@/components/AutoTextarea";
import SaveIndicator from "@/components/outline/SaveIndicator";
import { useSaveState } from "@/components/outline/useBlurSave";
import { readLeading, setLeading } from "@/components/nav/LeadingStrip";
import { gamePlayedText, loadRecap, saveRecap, saveRecapNotes, type Recap } from "@/lib/recap";
import { PRACTICE_SECTIONS, PRACTICE_SUNDAY, isPracticeId } from "@/lib/practice";

// Practice Sunday progress, kept for this browser tab only (sessionStorage) so
// coming back from the practice game picks up where you were. Never stored.
const PRACTICE_KEY = "msl-practice-run";
type PracticeRun = { led_at: string | null; done: Record<string, string> }; // section id → completed_at
function readPracticeRun(): PracticeRun {
  try { return JSON.parse(sessionStorage.getItem(PRACTICE_KEY) ?? "null") ?? { led_at: null, done: {} }; }
  catch { return { led_at: null, done: {} }; }
}

const SIX_HOURS = 6 * 60 * 60 * 1000;

// The main thing to tap in a section (play the game, present the cards, open
// verse check). It sits right under the timer and in the bottom bar, so it's
// never below the fold mid-lesson.
type Action = { href: string; label: string; primary: boolean };

export default function LeaderModePage() {
  const { id } = useParams<{ id: string }>();
  const { state: saveState, track } = useSaveState();
  const [it, setIt] = useState<Itinerary | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const outline = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [gateDismissed, setGateDismissed] = useState(false);
  const [editingField, setEditingField] = useState<"script" | "discussion_questions" | null>(null);
  const [noteOpenFor, setNoteOpenFor] = useState<string | null>(null); // section whose empty note box was opened

  const [failed, setFailed] = useState<LoadFail>("");
  const practice = isPracticeId(id);
  const load = async () => {
    if (practice) {
      const run = readPracticeRun();
      setIt({ ...PRACTICE_SUNDAY, led_at: run.led_at });
      setSections(PRACTICE_SECTIONS.map((s) => (run.done[s.id] ? { ...s, completed: true, completed_at: run.done[s.id] } : { ...s })));
      return;
    }
    // Both reads at once (they used to wait for each other).
    const [{ data: it, error }, { data: secs, error: secErr }] = await Promise.all([
      supabase.from("itineraries").select("*").eq("id", id).maybeSingle(),
      supabase.from("itinerary_sections").select("*").eq("itinerary_id", id).order("position"),
    ]);
    const fail = loadFail(error || secErr, it && !secErr ? it : null);
    setFailed(fail);
    if (fail) return; // gone or offline: say so instead of "Loading…" for good
    setIt(it as any); setSections((secs ?? []) as any);
  };
  useEffect(() => { load(); }, [id]);

  // Practice: remember progress in this tab (see PracticeRun). Nothing goes to the database.
  useEffect(() => {
    if (!practice || !it) return;
    const done: Record<string, string> = {};
    for (const s of sections) if (s.completed && s.completed_at) done[s.id] = s.completed_at;
    try { sessionStorage.setItem(PRACTICE_KEY, JSON.stringify({ led_at: it.led_at, done })); } catch { /* ignore */ }
  }, [practice, it, sections]);

  // That week's big idea from the sermon series, for the Bible Reading
  // section. Quietly nothing if there's no series week or it can't be read.
  const [bigIdea, setBigIdea] = useState("");
  const sundayDate = it?.scheduled_date ?? null;
  useEffect(() => {
    if (!sundayDate) return;
    let live = true;
    supabase.from("sermon_weeks").select("big_idea").eq("week_date", sundayDate).limit(1)
      .then(({ data, error }) => { if (live && !error) setBigIdea(((data?.[0] as { big_idea?: string } | undefined)?.big_idea ?? "").trim()); }, () => {});
    return () => { live = false; };
  }, [sundayDate]);
  // The clocks tick in <Tick> below, so only they re-render each second
  // (this whole page, notes and editors included, used to).

  // Safari can pan the visual viewport when a note opens the keyboard.
  // Follow that viewport, leaving pinch zoom under the browser's control.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const fit = () => {
      if (viewport.scale !== 1) return;
      root.style.setProperty("--lesson-height", viewport.height + "px");
      root.style.setProperty("--lesson-top", viewport.offsetTop + "px");
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
      root.style.removeProperty("--lesson-height");
      root.style.removeProperty("--lesson-top");
    };
  }, []);

  // Screen wake lock while leading.
  useEffect(() => {
    // alive: a lock granted after we left must be let go at once, or the
    // screen stays awake on whatever page comes next.
    let lock: any = null, alive = true;
    const grab = async () => { try { const l = await (navigator as any).wakeLock?.request("screen"); if (alive) lock = l; else l?.release?.(); } catch {} };
    grab();
    const onVis = () => { if (document.visibilityState === "visible") grab(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; lock?.release?.(); document.removeEventListener("visibilitychange", onVis); };
  }, []);

  const currentIdx = sections.findIndex((s) => !s.completed);
  const current = currentIdx >= 0 ? sections[currentIdx] : null;
  const totalSecs = sections.length;
  const doneSecs = sections.filter((s) => s.completed).length;
  const done = totalSecs > 0 && currentIdx === -1;

  // The strip that brings you back here from any screen (LeadingStrip): what
  // is being led and when this section's time is up. Cleared once finished.
  const ledMsNow = it?.led_at ? Date.parse(it.led_at) : null;
  // Running = started in the last 6 hours. An old Sunday left unfinished (the
  // last Next is often never tapped) isn't "being led" when opened later, so
  // it no longer brings the strip back as "10,082:15 over".
  const runningNow = !!it && !done && !!current && ledMsNow != null && Date.now() - ledMsNow <= SIX_HOURS;
  const prevDoneAtNow = currentIdx > 0 ? sections[currentIdx - 1]?.completed_at : null;
  useEffect(() => {
    if (!it || practice) return; // a practice run never shows the Resume strip
    if (runningNow && current) {
      const start = Math.max(ledMsNow ?? Date.now(), prevDoneAtNow ? Date.parse(prevDoneAtNow) : 0);
      const mins = current.duration_minutes ?? 0;
      setLeading({ id, title: it.title, section: current.title, endsAt: mins ? start + mins * 60000 : null, ledAt: ledMsNow });
    } else if (readLeading()?.id === id) {
      setLeading(null);
    }
  }, [it, id, runningNow, current?.id, current?.title, current?.duration_minutes, ledMsNow, prevDoneAtNow]);

  // The recap saves itself when the last section is done on this screen (no
  // separate step); finishing again after reopening a section saves it again
  // with the latest points. Opening an already finished Sunday later never
  // saves one: its points would be today's, not that Sunday's.
  const [recap, setRecap] = useState<Recap | null>(null);
  const [recapState, setRecapState] = useState<"" | "saving" | "saved" | "error" | "none">("");
  const [recapNotes, setRecapNotes] = useState("");
  const justFinished = useRef(false);
  // One full save at a time: the notes timer and the box losing focus could
  // both start one before the first had an id, and insert the recap twice.
  const recapSaving = useRef(false);
  const saveFullRecap = async (r: Recap, notes?: string) => {
    if (recapSaving.current) return;
    recapSaving.current = true;
    setRecapState("saving");
    const res = await saveRecap(r, notes ?? r.notes, { refreshScores: true });
    recapSaving.current = false;
    if (res.error) { setRecap(r); setRecapState("error"); return; }
    setRecap({ ...r, summaryId: res.id, notes: notes ?? r.notes });
    setRecapState("saved");
  };
  useEffect(() => {
    if (!done || practice) { setRecap(null); setRecapState(""); return; } // practice: no recap is saved
    let live = true;
    (async () => {
      setRecapState("saving");
      const out = await loadRecap(id);
      if (!live) return;
      // Only a Sunday just finished here offers Try again (anything else would save today's numbers).
      if ("fail" in out) { setRecapState(justFinished.current ? "error" : ""); return; }
      setRecapNotes(out.recap.notes);
      if (!justFinished.current) {
        if (out.recap.summaryId) { setRecap(out.recap); setRecapState("saved"); }
        else setRecapState("none"); // finished before, never saved: Summary can add one
        return;
      }
      justFinished.current = false;
      await saveFullRecap(out.recap);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, id]);
  // "How did it go?" saves as you type (a moment after you stop).
  const notesTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveNotes = async (text: string) => {
    if (!recap) return;
    if (notesTimer.current) { clearTimeout(notesTimer.current); notesTimer.current = null; }
    if (!recap.summaryId) { await saveFullRecap(recap, text); return; }
    setRecapState("saving");
    const { error } = await saveRecapNotes(recap.summaryId, text);
    setRecapState(error ? "error" : "saved");
    if (!error) setRecap((r) => (r ? { ...r, notes: text } : r));
  };
  const typeNotes = (text: string) => {
    setRecapNotes(text);
    if (notesTimer.current) clearTimeout(notesTimer.current);
    notesTimer.current = setTimeout(() => saveNotes(text), 900);
  };

  // Lead-mode progress survives bad church Wi-Fi: a lost connection queues
  // the write (lib/offline) and the save indicator shows a refusal. These
  // used to be plain updates with the result ignored.
  const persist = (table: string, values: Record<string, unknown>, match: Record<string, unknown>) =>
    track(safeUpdate(table, values, match).then(() => ({ error: null }), (error) => ({ error })));

  const setLedNow = async () => {
    const iso = new Date().toISOString();
    setIt((p) => (p ? { ...p, led_at: iso } : p));
    await persist("itineraries", { led_at: iso }, { id });
  };

  // The group clock starts when the leader taps Start group, not when the page
  // opens: looking the plan over on Saturday (or at 9:00 for a 10:30 group)
  // used to start the clock and leave every timer red by the real start.

  const restart = async () => {
    const scope = practice ? "this practice run" : "this Sunday for all leaders";
    if (!window.confirm(`Restart Sunday? This resets section progress and the clock for ${scope}. Lesson edits, notes and scores stay unchanged.`)) return;
    setPreview(null);
    setEditingField(null);
    setNoteOpenFor(null);
    justFinished.current = false;
    document.querySelector(".app-shell")?.scrollTo(0, 0);
    window.scrollTo(0, 0);
    const iso = new Date().toISOString();
    setSections((prev) => prev.map((s) => ({ ...s, completed: false, completed_at: null })));
    setIt((p) => (p ? { ...p, led_at: iso } : p));
    setGateDismissed(true);
    if (practice) return; // sessionStorage effect owns the practice run
    await persist("itinerary_sections", { completed: false, completed_at: null }, { itinerary_id: id });
    await persist("itineraries", { led_at: iso }, { id });
  };

  const advance = async () => {
    if (!current) return;
    if (currentIdx === totalSecs - 1) justFinished.current = true; // the last one: save the recap
    // The "partway through" question is for opening the page mid-Sunday, not
    // for the leader who just tapped Next (it used to pop up after section 1).
    setGateDismissed(true);
    const iso = new Date().toISOString();
    setPreview(null);
    setEditingField(null);
    setSections((prev) => prev.map((s) => (s.id === current.id ? { ...s, completed: true, completed_at: iso } : s)));
    await persist("itinerary_sections", { completed: true, completed_at: iso }, { id: current.id });
  };

  const previous = async () => {
    const lastDone = [...sections].reverse().find((s) => s.completed);
    if (!lastDone) return;
    setPreview(null);
    setEditingField(null);
    setSections((prev) => prev.map((s) => (s.id === lastDone.id ? { ...s, completed: false, completed_at: null } : s)));
    await persist("itinerary_sections", { completed: false, completed_at: null }, { id: lastDone.id });
  };

  // Saves to a given section (not "whichever is current"): a field still being
  // typed in when Next is tapped saves as it leaves (AutoTextarea saveOnLeave),
  // after the current section has already moved on.
  const patchSection = (sid: string, patch: Partial<Section>) => {
    setSections((prev) => prev.map((s) => (s.id === sid ? { ...s, ...patch } : s)));
    if (practice) return; // practice: change it on screen only
    return track(supabase.from("itinerary_sections").update(patch).eq("id", sid));
  };

  const fmt = (secs: number) => {
    const s = Math.max(0, secs);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  };

  if (!it && failed) return <LoadFailed kind={failed} what="Sunday" />;
  if (!it) return <div className="card p-4">Loading…</div>;

  const timeline = buildTimeline(it.start_time, sections);

  const ledAtMs = it.led_at ? Date.parse(it.led_at) : null;
  // "You're partway through": only for progress left from an earlier run (no
  // group start in the last 6 hours). Coming back from a game, verse check or
  // cue cards mid-Sunday used to ask every time.
  const showGate = doneSecs > 0 && !done && !gateDismissed && (ledAtMs == null || Date.now() - ledAtMs > SIX_HOURS);
  // Not started yet: nothing done, and no group start from the last 6 hours
  // (an older one is last week's run).
  const notStarted = !done && doneSecs === 0 && totalSecs > 0 && (ledAtMs == null || Date.now() - ledAtMs > SIX_HOURS);
  const prevDoneAt = currentIdx > 0 ? sections[currentIdx - 1]?.completed_at : null;
  const targetSecs = (current?.duration_minutes ?? 0) * 60;
  const curRow = currentIdx >= 0 ? timeline[currentIdx] : null;
  // Cue cards started from here count from when this section began. Before the
  // group has started (no led_at) the presenter just starts its clock on open.
  const sinceParam = ledAtMs == null ? "" : `&since=${Math.max(ledAtMs, prevDoneAt ? Date.parse(prevDoneAt) : ledAtMs)}`;

  // Everything that depends on the time right now, for <Tick>.
  const clock = (now: number) => {
    const ledMs = ledAtMs ?? now;
    const groupElapsed = Math.floor((now - ledMs) / 1000);
    const sectionStartMs = Math.max(ledMs, prevDoneAt ? Date.parse(prevDoneAt) : ledMs);
    const sectionElapsed = Math.max(0, Math.floor((now - sectionStartMs) / 1000));
    const remaining = targetSecs - sectionElapsed;
    const timerClass =
      targetSecs === 0 ? "text-muted" :
      remaining < 0 ? "text-red-400" :
      remaining <= 60 ? "text-amber-400" : "text-cream";
    const nowMinutes = new Date(now).getHours() * 60 + new Date(now).getMinutes();
    const runningLate = curRow && curRow.endMin != null && nowMinutes > curRow.endMin + 2;
    return { groupElapsed, sectionElapsed, remaining, timerClass, runningLate };
  };

  // Browsing never changes completion timestamps or the running clock.
  const index = preview ?? currentIdx;
  const view = sections[index];
  const row = timeline[index];
  const browse = (page: number) => {
    setEditingField(null);
    setPreview(page === currentIdx ? null : page);
  };

  // This section's main button, plus any smaller ones that go with it.
  const since = index === currentIdx ? sinceParam : "";
  const back = encodeURIComponent(`/itineraries/${id}/lead`);
  let action: Action | null = null;
  const extras: { href: string; label: string }[] = [];
  if (view?.section_type === "memory_verse_check") {
    action = { href: `/itineraries/${id}/verse`, label: "✅ Open verse check", primary: true };
  } else if (view?.section_type === "cue_cards") {
    if (view.cue_deck_id) {
      const deck = `/cards/${view.cue_deck_id}/present?back=${back}${since}&plan=${view.duration_minutes ?? 0}`;
      action = { href: deck, label: "🃏 Present cards", primary: true };
      extras.push({ href: `/cards/${view.cue_deck_id}/present?view=outline&back=${back}${since}&plan=${view.duration_minutes ?? 0}`, label: "📄 Review outline" });
    } else {
      action = { href: `/itineraries/${id}/edit`, label: "🃏 No deck linked · pick one in the outline", primary: false };
    }
  } else if (view?.section_type === "group_game") {
    if (view.chosen_game && view.chosen_game !== "pick_at_time") {
      action = { href: gameRoutePath(id, view.chosen_game), label: `🎮 Play ${gameLabel(view.chosen_game)}`, primary: true };
      if (!practice) extras.push({ href: `/itineraries/${id}/games`, label: "Change game" });
    } else {
      action = { href: `/itineraries/${id}/games`, label: "🎮 Choose a game", primary: true };
    }
  } else if (view?.section_type === "score_recording") {
    action = { href: `/itineraries/${id}/summary`, label: "📝 Record summary", primary: false };
  }

  const total = totalMinutes(sections);
  const plannedStart = parseClock(it.start_time);
  const noteOpen = view && (!!view.notes || noteOpenFor === view.id);

  if (current && !showGate && !notStarted) {
    return (
      <div data-live-lesson className="flex min-h-[13rem] flex-1 flex-col gap-2">
        <header className="shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm text-muted min-h-[44px]">
            <Link className="py-3 text-cream" href={practice ? "/" : `/itineraries/${id}/edit`}>
              {practice ? "← Home" : "← Edit plan"}
            </Link>
            <span className="min-w-0 flex-1 truncate">{it.title}</span>
            <button type="button" onClick={restart} className="min-h-[44px] underline underline-offset-4">Restart Sunday</button>
            <SaveIndicator state={saveState} />
            <Tick>{now => <span className="tabular-nums">Group {fmt(clock(now).groupElapsed)}</span>}</Tick>
          </div>
          <div className="h-1 rounded-full bg-line2 overflow-hidden">
            <div className="h-full bg-cream" style={{ width: `${100 * (index + 1) / totalSecs}%` }} />
          </div>
          <div className="flex items-center justify-between gap-2 pt-2">
            <div className="min-w-0" aria-live="polite">
              <div className="text-xs text-muted">
                {index + 1} / {totalSecs} · {row.startMin != null && formatClock(row.startMin) + " · "}
                {view.duration_minutes ?? 0} min
              </div>
              <h1 className="leading-tight break-words">{view.title || SECTION_LABEL[view.section_type]}</h1>
            </div>
            <Tick>{now => {
              const { sectionElapsed, remaining, timerClass, runningLate } = clock(now);
              return (
                <div className="text-right shrink-0 max-w-[45%]">
                  <div className="text-xs text-muted truncate">{index === currentIdx ?
                    (runningLate ? "Running late" : !targetSecs ? "Elapsed" : remaining < 0 ? "Over" : "Left") :
                    "Live · " + current.title}</div>
                  <div className={`font-mono text-2xl font-bold ${timerClass}`}>
                    {targetSecs === 0 ? fmt(sectionElapsed) : `${remaining < 0 ? "-" : ""}${fmt(Math.abs(remaining))}`}
                  </div>
                </div>
              );
            }}</Tick>
          </div>
        </header>

        <VerticalPager key={it.led_at} index={index} count={totalSecs} label={view.title || SECTION_LABEL[view.section_type]} onChange={browse}>
          <div className="text-xs uppercase text-muted mb-2">{SECTION_LABEL[view.section_type]} · {view.completed ? "Complete" : index === currentIdx ? "Leading" : "Preview"}</div>

          {action && (
            <div className="flex flex-col gap-2">
              <Link href={action.href} className={`btn btn-lg ${action.primary ? "btn-primary" : "btn-ghost"}`}>{action.label}</Link>
              {extras.map((x) => <Link key={x.href} href={x.href} className="btn btn-ghost">{x.label}</Link>)}
            </div>
          )}

          {view.section_type === "memory_verse" && it.memory_verse && (
            <div className="mt-3 p-3 rounded bg-ink border border-yellow-600">
              <div className="text-xs text-yellow-500">This week's verse</div>
              <div className="italic text-lg mt-1 whitespace-pre-line">{it.memory_verse}</div>
            </div>
          )}
          {view.section_type === "bible_reading" && it.bible_passage && (
            <div className="mt-3 p-3 rounded bg-ink border border-cream">
              <div className="text-xs text-cream">Read together</div>
              <div className="text-lg font-semibold mt-1">{it.bible_passage}</div>
              {it.lesson_title && <div className="text-sm text-muted mt-1">Lesson: {it.lesson_title}</div>}
              {bigIdea && <div className="text-sm mt-2"><span className="text-muted">Big idea:</span> {bigIdea}</div>}
            </div>
          )}

          {view.instructions && <div className="mt-3"><div className="text-xs text-muted">Instructions</div><div className="whitespace-pre-line">{view.instructions}</div></div>}

          {/* Devotional: the glance-down notes are the main thing on screen */}
          {view.section_type === "devotional" && view.notes && (
            <div className="mt-3 p-3 rounded bg-ink border border-amber-600">
              <div className="text-xs text-amber-400">Glance notes</div>
              <div className="whitespace-pre-line mt-1 text-lg leading-relaxed">{view.notes}</div>
            </div>
          )}

          {/* Script: only when there's something to say (add one in the outline) */}
          {(view.script || editingField === "script") && (
            <div className="mt-3 p-3 rounded bg-ink border border-line2">
              <div className="flex items-center justify-between">
                <div className="text-xs text-muted">Say</div>
                {editingField === "script"
                  ? <SaveIndicator state={saveState} />
                  : <button className="text-xs text-muted underline" onClick={() => setEditingField("script")}>Edit</button>}
              </div>
              {editingField === "script" ? (
                <div className="mt-1 space-y-2">
                  <AutoTextarea key={view.id} saveOnLeave rows={4} defaultValue={view.script ?? ""}
                    onBlur={(e) => patchSection(view.id, { script: e.target.value || null })} />
                  <button className="btn btn-ghost" onClick={() => setEditingField(null)}>Done</button>
                </div>
              ) : (
                <div className="italic whitespace-pre-line mt-1">{view.script}</div>
              )}
            </div>
          )}

          {/* Discussion: only when there are questions */}
          {(view.discussion_questions || editingField === "discussion_questions") && (
            <div className="mt-3">
              <div className="flex items-center justify-between">
                <div className="text-xs text-muted">Discussion</div>
                {editingField === "discussion_questions"
                  ? <SaveIndicator state={saveState} />
                  : <button className="text-xs text-muted underline" onClick={() => setEditingField("discussion_questions")}>Edit</button>}
              </div>
              {editingField === "discussion_questions" ? (
                <div className="mt-1 space-y-2">
                  <AutoTextarea key={view.id} saveOnLeave rows={4} defaultValue={view.discussion_questions ?? ""}
                    onBlur={(e) => patchSection(view.id, { discussion_questions: e.target.value || null })} />
                  <button className="btn btn-ghost" onClick={() => setEditingField(null)}>Done</button>
                </div>
              ) : (
                <div className="whitespace-pre-line mt-1">{view.discussion_questions}</div>
              )}
            </div>
          )}

          {/* Notes: closed until asked for, so a stray tap can't pop the keyboard up mid-lesson */}
          <div className="mt-3">
            {noteOpen ? (
              <>
                <div className="text-xs text-muted">Notes (visible here while leading)</div>
                <AutoTextarea
                  key={view.id}
                  saveOnLeave
                  rows={2}
                  autoFocus={!view.notes}
                  defaultValue={view.notes ?? ""}
                  placeholder="Anything to remember for this section this week…"
                  onBlur={(e) => patchSection(view.id, { notes: e.target.value || null })}
                />
              </>
            ) : (
              <button type="button" className="text-sm text-muted underline min-h-[44px]" onClick={() => setNoteOpenFor(view.id)}>
                + Add a note
              </button>
            )}
          </div>
        </VerticalPager>

        <footer className="flex gap-2">
          <button className="btn btn-ghost" aria-haspopup="dialog" onClick={() => outline.current?.showModal()}>☰ Outline</button>
          {index === currentIdx ? (
            <button className="btn btn-primary flex-1" onClick={advance}>
              {index === totalSecs - 1 ? "Finish group" : "Complete section"}
            </button>
          ) : (
            <button className="btn btn-primary flex-1" onClick={() => browse(currentIdx)}>Back to live</button>
          )}
        </footer>
        <dialog ref={outline} aria-label="Lesson outline" className="m-auto w-11/12 max-w-lg max-h-[80dvh] overflow-y-auto overscroll-contain rounded-[20px] bg-ink text-cream p-4 backdrop:bg-black/70">
          <div className="flex justify-between items-center">
            <h2>Outline · {doneSecs}/{totalSecs} done</h2>
            <button className="btn btn-ghost" onClick={() => outline.current?.close()}>Close</button>
          </div>
          {timeline.map(({ section, startMin }, i) => (
            <button key={section.id} aria-current={index === i ? "page" : undefined}
              className={`w-full text-left flex items-center gap-3 py-4 border-b border-line2 ${index === i ? "font-bold" : "text-muted"}`}
              onClick={() => { outline.current?.close(); browse(i); }}>
              <span>{section.completed ? "✓" : i + 1}</span>
              <span className="flex-1">{section.title || SECTION_LABEL[section.section_type]}{i === currentIdx && " · Live"}</span>
              {startMin != null && <span className="text-sm">{formatClock(startMin)}</span>}
            </button>
          ))}
          {doneSecs > 0 && <button className="btn btn-ghost mt-3" onClick={() => { outline.current?.close(); previous(); }}>Reopen last section</button>}
        </dialog>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-24">
      <PageHeader
        title={it.title}
        subtitle={notStarted
          ? `${totalSecs} section${totalSecs === 1 ? "" : "s"} · not started`
          : <Tick>{(now) => `${doneSecs}/${totalSecs} · Group ${fmt(clock(now).groupElapsed)}`}</Tick>}
        backHref={practice ? "/" : `/itineraries/${id}/edit`}
        backLabel={practice ? "Home" : "Outline"}
      />
      <div className="w-full bg-line2 rounded-full h-2 overflow-hidden">
        <div className="bg-cream h-2" style={{ width: `${totalSecs ? (doneSecs / totalSecs) * 100 : 0}%` }} />
      </div>

      {totalSecs === 0 ? (
        <div className="card p-4 space-y-3">
          <p>This Sunday has no sections yet.</p>
          <Link href={`/itineraries/${id}/edit`} className="btn btn-primary">Plan it in the outline</Link>
        </div>
      ) : done ? (
        <div className="space-y-3">
          <div className="card p-5 space-y-3">
            <div className="text-center">
              <h1>🎉 Group Complete</h1>
              {practice && (
                <p className="text-sm mt-2">That's a whole Sunday. On a real one, the recap (lesson, game, winner and points) saves itself right here.</p>
              )}
              <p className="text-sm text-muted mt-1" role="status">
                {recapState === "saving" ? "Saving the recap…"
                  : recapState === "saved" ? "Recap saved to History ✓"
                  : recapState === "error" ? "Couldn't save the recap yet."
                  : recapState === "none" ? "No recap was saved for this Sunday. Add one from Open summary." : ""}
              </p>
              {recapState === "error" && (
                <button type="button" className="btn btn-primary mt-2"
                  onClick={async () => {
                    if (recap) { await saveFullRecap(recap, recapNotes); return; }
                    const out = await loadRecap(id);
                    if ("fail" in out) { setRecapState("error"); return; }
                    await saveFullRecap(out.recap, recapNotes || out.recap.notes);
                  }}>
                  Try again
                </button>
              )}
            </div>
            {recap && (
              <div className="text-sm space-y-1 border-t border-line2 pt-3">
                <div><span className="text-muted">Lesson:</span> {recap.it.lesson_title ?? "—"}{recap.it.bible_passage ? ` · ${recap.it.bible_passage}` : ""}</div>
                <div><span className="text-muted">Game:</span> {gamePlayedText(recap) ?? "—"}</div>
                <div><span className="text-muted">Winner:</span> {recap.winnerId ? recap.teams.find((t) => t.id === recap.winnerId)?.name ?? "?" : "—"}</div>
                {recap.teams.length > 0 && (
                  <div><span className="text-muted">Points today:</span> {recap.teams.map((t) => `${t.name} ${recap.pointsEarned[t.id] ?? 0}`).join(" · ")}</div>
                )}
              </div>
            )}
            {recap && (
              <div>
                <label htmlFor="recap-notes">How did it go?</label>
                <AutoTextarea id="recap-notes" saveOnLeave rows={3} value={recapNotes}
                  placeholder="Anything to remember about today (optional)"
                  onChange={(e) => typeNotes(e.target.value)}
                  onBlur={(e) => { if (e.target.value !== recap.notes) saveNotes(e.target.value); }} />
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2 justify-center">
            <button onClick={previous} className="btn btn-ghost">← Reopen last section</button>
            <button onClick={restart} className="btn btn-ghost">Restart Sunday</button>
            {!practice && <Link href={`/itineraries/${id}/summary`} className="btn btn-ghost">Open summary</Link>}
            <Link href="/" className="btn btn-primary">Done</Link>
          </div>
        </div>
      ) : notStarted ? (
        <div className="card p-5 space-y-4">
          <div>
            <div className="text-xs uppercase text-muted">Ready to start</div>
            <div className="text-2xl font-bold mt-1">
              {totalSecs} section{totalSecs === 1 ? "" : "s"} · {total} min
            </div>
            <div className="text-sm text-muted mt-1">
              {plannedStart != null
                ? <>Planned {formatClock(plannedStart)} – {formatClock(plannedStart + total)}</>
                : <Tick>{(now) => {
                    const d = new Date(now);
                    return <>Finishes about {formatClock(d.getHours() * 60 + d.getMinutes() + total)} if you start now</>;
                  }}</Tick>}
            </div>
          </div>
          <button onClick={() => { setGateDismissed(true); setLedNow(); }} className="btn btn-primary btn-lg w-full">▶ Start group</button>
          <p className="text-xs text-muted">The clock starts when you tap Start, so you can look the plan over first.</p>
        </div>
      ) : showGate ? (
        <div className="card p-6 space-y-3">
          <div className="text-lg">You're partway through this Sunday ({doneSecs} of {totalSecs} done).</div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => { if (ledAtMs == null || Date.now() - ledAtMs > SIX_HOURS) setLedNow(); setGateDismissed(true); }} className="btn btn-primary btn-lg">Resume</button>
            <button onClick={restart} className="btn btn-ghost btn-lg">Restart Sunday</button>
          </div>
        </div>
      ) : null}

      {notStarted && (
        <div className="card p-4">
          <h2>The plan</h2>
          <ol className="mt-2 space-y-1 text-sm">
            {timeline.map(({ section, startMin }) => (
              <li key={section.id} className="flex justify-between gap-2">
                <span className="truncate">{section.title}</span>
                <span className="text-muted font-mono tabular-nums shrink-0">
                  {startMin != null && <span>{formatClock(startMin)} · </span>}{section.duration_minutes ?? 0} min
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

    </div>
  );
}

// Re-renders only its own output once a second (the Lead page's clocks).
function Tick({ children }: { children: (now: number) => React.ReactNode }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return <>{children(now)}</>;
}
