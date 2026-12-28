"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { supabase, safeUpdate } from "@/lib/supabase";
import { onPendingChange, pendingCount } from "@/lib/offline";
import type { Itinerary, Section } from "@/lib/types";
import { SECTION_LABEL } from "@/lib/types";
import { buildTimeline, totalMinutes } from "@/lib/schedule";
import { formatClock, parseClock } from "@/lib/dates";
import PageHeader from "@/components/PageHeader";
import LoadFailed, { loadFail, type LoadFail } from "@/components/LoadFailed";
import AutoTextarea from "@/components/AutoTextarea";
import SaveIndicator from "@/components/outline/SaveIndicator";
import { showToast } from "@/components/Toast";
import { useSaveState, useSerialWrites } from "@/components/outline/useBlurSave";
import OutlineSheet from "@/components/lead/OutlineSheet";
import SectionPage from "@/components/lead/SectionPage";
import StartOver from "@/components/lead/StartOver";
import SwipePager from "@/components/lead/SwipePager";
import { applyRun, moveTo, positionOf, readRun, startOf, writeRun, type Stays } from "@/components/lead/position";
import { readLeading, setLeading } from "@/components/nav/LeadingStrip";
import { gamePlayedText, loadRecap, saveRecap, saveRecapNotes, type Recap } from "@/lib/recap";
import { PRACTICE_SECTIONS, PRACTICE_SUNDAY, isPracticeId } from "@/lib/practice";

const SIX_HOURS = 6 * 60 * 60 * 1000;

// Finish sits where Next was a moment ago, so a quick run of taps must not end the group.
const FINISH_GUARD_MS = 700;

// Moves still on their way to the database. Outlives this page, so popping
// into a game and straight back doesn't read the old position.
let sending = 0;

export default function LeaderModePage() {
  const { id } = useParams<{ id: string }>();
  const { state: saveState, track } = useSaveState();
  const [it, setIt] = useState<Itinerary | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [gateDismissed, setGateDismissed] = useState(false);
  const serial = useSerialWrites(); // moves are saved in the order they were made
  const stays = useRef<Stays>({});  // when each section was on screen, this run (lead/position)
  const unsent = useRef(false);     // some of this phone's moves are waiting for a connection
  const movedAt = useRef(0);

  const [failed, setFailed] = useState<LoadFail>("");
  const practice = isPracticeId(id);
  const load = async () => {
    if (practice) {
      const run = readRun(id);
      stays.current = run?.stays ?? {};
      setIt({ ...PRACTICE_SUNDAY, led_at: run?.ledAt ?? null });
      setSections(run ? applyRun(PRACTICE_SECTIONS, run) : PRACTICE_SECTIONS);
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
    // Moves made here that haven't reached the database yet beat what it says,
    // unless they're from an old run or another phone has started over since.
    const run = readRun(id);
    const ledHere = ms(run?.ledAt ?? null) ?? 0, ledThere = ms((it as Itinerary).led_at) ?? 0;
    const ours = !!run && (sending > 0 || !!run.unsent) && ledThere <= ledHere && Date.now() - ledHere <= SIX_HOURS;
    unsent.current = ours && !!run.unsent;
    const ledAt = ours ? run.ledAt : (it as Itinerary).led_at;
    // Remembered times only mean something within the run they came from.
    stays.current = run && ms(run.ledAt) === ms(ledAt) ? run.stays : {};
    setIt({ ...(it as Itinerary), led_at: ledAt });
    setSections(ours ? applyRun((secs ?? []) as Section[], run) : (secs ?? []) as Section[]);
  };
  useEffect(() => { load(); }, [id]);

  // Remember this run in this tab: all of it for practice, and for a real
  // Sunday what the database doesn't keep (see lead/position).
  const ledAtNow = it?.led_at ?? null;
  const loaded = !!it;
  useEffect(() => {
    if (loaded) writeRun(id, sections, ledAtNow, stays.current, unsent.current);
  }, [loaded, id, sections, ledAtNow]);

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

  // The section on screen is the section being led: the first one not completed.
  const index = positionOf(sections);
  const current: Section | undefined = sections[index];
  const totalSecs = sections.length;
  const done = totalSecs > 0 && !current;

  // The strip that brings you back here from any screen (LeadingStrip): what
  // is being led and when this section's time is up. Cleared once finished.
  const ledMsNow = it?.led_at ? Date.parse(it.led_at) : null;
  // Running = started in the last 6 hours. An old Sunday left unfinished (the
  // last Finish is often never tapped) isn't "being led" when opened later, so
  // it no longer brings the strip back as "10,082:15 over".
  const runningNow = !!it && !done && !!current && ledMsNow != null && Date.now() - ledMsNow <= SIX_HOURS;
  // When this section began (null before the group has started).
  const startedAt = ledMsNow == null ? null : startOf(sections, index, ledMsNow);
  useEffect(() => {
    if (!it || practice) return; // a practice run never shows the Resume strip
    if (runningNow && current) {
      const mins = current.duration_minutes ?? 0;
      setLeading({ id, title: it.title, section: current.title, endsAt: mins && startedAt != null ? startedAt + mins * 60000 : null, ledAt: ledMsNow });
    } else if (readLeading()?.id === id) {
      setLeading(null);
    }
  }, [it, id, runningNow, current?.id, current?.title, current?.duration_minutes, ledMsNow, startedAt]);

  // The recap saves itself when the last section is done on this screen (no
  // separate step); finishing again after reopening a section saves it again
  // with the latest points. Opening an already finished Sunday later never
  // saves one: its points would be today's, not that Sunday's. Each run of a
  // Sunday has its own recap (lib/recap).
  const [recap, setRecap] = useState<Recap | null>(null);
  const [recapState, setRecapState] = useState<"" | "saving" | "saved" | "error" | "kept" | "none">("");
  const [recapNotes, setRecapNotes] = useState("");
  const justFinished = useRef(false);
  // One full save at a time: the notes timer and the box losing focus could
  // both start one before the first had an id, and insert the recap twice.
  const recapSaving = useRef(false);
  const finishedAt = done ? sections[totalSecs - 1].completed_at : null;
  // `live` says whether this screen still shows that recap: leaving, or
  // starting over, straight after Finish must not lose it.
  const saveFullRecap = async (r: Recap, notes?: string, live: () => boolean = () => true) => {
    if (recapSaving.current) return;
    recapSaving.current = true;
    if (live()) setRecapState("saving");
    const res = await saveRecap(r, notes ?? r.notes, { refreshScores: true, finishedAt });
    recapSaving.current = false;
    if (!live()) return;
    if (res.error) { setRecap(res.kept ? null : r); setRecapState(res.kept ? "kept" : "error"); return; }
    setRecap({ ...r, summaryId: res.id, notes: notes ?? r.notes });
    setRecapState("saved");
  };
  useEffect(() => {
    setRecap(null); setRecapState(""); setRecapNotes("");
    if (!done || practice) return; // practice: no recap is saved
    let live = true;
    (async () => {
      const finishing = justFinished.current;
      justFinished.current = false;
      setRecapState("saving");
      const out = await loadRecap(id, { ledAt: ledAtNow });
      // Only a Sunday just finished here offers Try again (anything else would save today's numbers).
      if ("fail" in out) { if (live) setRecapState(finishing ? "error" : ""); return; }
      if (live) setRecapNotes(out.recap.notes);
      if (finishing) { await saveFullRecap(out.recap, undefined, () => live); return; }
      if (!live) return;
      if (out.recap.summaryId) { setRecap(out.recap); setRecapState("saved"); }
      else setRecapState("none"); // finished before, never saved: Summary can add one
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
  // Saves go out one move at a time, in order. One that had to be queued can
  // be replayed after a newer one that got straight through, so once the queue
  // is empty the whole position is sent again (resend).
  const send = (writes: () => Promise<void>[]) => {
    if (practice) return;
    sending++;
    track(serial(async () => {
      try {
        await Promise.all(writes());
        if ((await pendingCount().catch(() => 0)) > 0) { unsent.current = true; remember.current(); }
        return { error: null };
      } catch (error) { return { error }; }
      finally { sending--; resend.current(); }
    }));
  };
  const saveSection = (s: Section) => safeUpdate("itinerary_sections", { completed: s.completed, completed_at: s.completed_at }, { id: s.id });
  const saveLedAt = (iso: string) => safeUpdate("itineraries", { led_at: iso }, { id });

  const remember = useRef(() => {});
  remember.current = () => { if (it) writeRun(id, sections, it.led_at, stays.current, unsent.current); };
  const resend = useRef(async () => {});
  resend.current = async () => {
    if (!unsent.current || sending > 0 || !it || (await pendingCount().catch(() => 1)) > 0 || !unsent.current) return;
    unsent.current = false;
    remember.current();
    send(() => [...sections.map(saveSection), ...(it.led_at ? [saveLedAt(it.led_at)] : [])]);
  };
  useEffect(() => {
    const stop = onPendingChange(() => { resend.current(); });
    return () => { stop(); };
  }, []);
  useEffect(() => { resend.current(); }, [loaded]); // the queue may have gone out while we were away

  const setLedNow = () => {
    const iso = new Date().toISOString();
    stays.current = {};
    setIt((p) => (p ? { ...p, led_at: iso } : p));
    send(() => [saveLedAt(iso)]);
  };

  // The group clock starts when the leader taps Start group, not when the page
  // opens: looking the plan over on Saturday (or at 9:00 for a 10:30 group)
  // used to start the clock and leave every timer red by the real start.

  // A box still being typed in saves before the page moves on.
  const leaveField = () => (document.activeElement as HTMLElement | null)?.blur?.();

  // Starting over from the last step without tapping Finish: that group is
  // done too, so its recap saves all the same.
  const onLast = !!current && index === totalSecs - 1;
  const saveRunBefore = async (finishedAt: string) => {
    const out = await loadRecap(id, { ledAt: ledAtNow });
    const res = "fail" in out ? { error: out.fail } : await saveRecap(out.recap, out.recap.notes, { refreshScores: true, finishedAt });
    if (res.error) showToast("The last group's recap couldn't be saved.");
  };

  /** Start from the top: section 1, a fresh clock. Plan edits, notes, scores and saved recaps stay. */
  const restart = () => {
    leaveField();
    stays.current = {};
    const now = Date.now();
    if (onLast && !practice) saveRunBefore(new Date(now).toISOString());
    const iso = new Date(now + 1).toISOString(); // just after that run's recap, so the two never mix
    setSections((prev) => prev.map((s) => ({ ...s, completed: false, completed_at: null })));
    setIt((p) => (p ? { ...p, led_at: iso } : p));
    setGateDismissed(true);
    send(() => [safeUpdate("itinerary_sections", { completed: false, completed_at: null }, { itinerary_id: id }), saveLedAt(iso)]);
  };

  /** The one way to move: puts the group on section `to` (totalSecs = finished). */
  const goTo = (to: number) => {
    if (to === index || to < 0 || to > totalSecs) return;
    leaveField();
    const now = Date.now();
    const move = moveTo(sections, to, stays.current, ledMsNow ?? now, now);
    stays.current = move.stays;
    movedAt.current = now;
    // The "partway through" question is for opening the page mid-Sunday, not
    // for a leader already moving through it.
    setGateDismissed(true);
    // Merged by id: a note that just saved on the way out must not be undone.
    const at = new Map(move.changed.map((s) => [s.id, s]));
    setSections((prev) => prev.map((s) => {
      const m = at.get(s.id);
      return m ? { ...s, completed: m.completed, completed_at: m.completed_at } : s;
    }));
    send(() => move.changed.map(saveSection));
  };

  // Only ever from the button: finishing saves the recap.
  const finish = () => {
    if (Date.now() - movedAt.current < FINISH_GUARD_MS) return;
    justFinished.current = true;
    goTo(totalSecs);
  };

  // Saves to a given section (not "whichever is current"): a field still being
  // typed in when the screen changes saves as it leaves (AutoTextarea saveOnLeave),
  // after the group has already moved on.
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
  const longAgo = ledMsNow == null || Date.now() - ledMsNow > SIX_HOURS;
  // "You're partway through": only for progress left from an earlier run (no
  // group start in the last 6 hours). Coming back from a game, verse check or
  // cue cards mid-Sunday used to ask every time.
  const showGate = index > 0 && !done && !gateDismissed && longAgo;
  // Not started yet: nothing done, and no group start from the last 6 hours
  // (an older one is last week's run).
  const notStarted = !done && index === 0 && totalSecs > 0 && longAgo;
  const targetSecs = (current?.duration_minutes ?? 0) * 60;
  const row = timeline[index];

  // Everything that depends on the time right now, for <Tick>.
  const clock = (now: number) => {
    const groupElapsed = Math.floor((now - (ledMsNow ?? now)) / 1000);
    const sectionElapsed = Math.max(0, Math.floor((now - (startedAt ?? now)) / 1000));
    const remaining = targetSecs - sectionElapsed;
    const timerClass =
      targetSecs === 0 ? "text-muted" :
      remaining < 0 ? "text-red-400" :
      remaining <= 60 ? "text-amber-400" : "text-cream";
    const nowMinutes = new Date(now).getHours() * 60 + new Date(now).getMinutes();
    const runningLate = !!row && row.endMin != null && nowMinutes > row.endMin + 2;
    return { groupElapsed, sectionElapsed, remaining, timerClass, runningLate };
  };

  const total = totalMinutes(sections);
  const plannedStart = parseClock(it.start_time);
  const nameOf = (s: Section) => s.title || SECTION_LABEL[s.section_type];

  if (current && !showGate && !notStarted) {
    const next = sections[index + 1];
    return (
      <div data-live-lesson className="flex min-h-[13rem] flex-1 flex-col gap-2">
        <header className="shrink-0">
          <div className="flex items-center justify-between gap-2">
            <Link className="inline-flex items-center min-h-[44px] pr-2 text-sm text-cream" href={practice ? "/" : `/itineraries/${id}/edit`}>
              {practice ? "← Home" : "← Edit plan"}
            </Link>
            {saveState === "error" && <SaveIndicator state={saveState} />}
            <StartOver practice={practice} onConfirm={restart} className="btn btn-ghost !px-4 !py-2 text-sm"
              note={onLast && !practice ? "This group's recap saves first." : undefined} />
          </div>
          <div className="flex items-end justify-between gap-2 pt-1">
            <div className="min-w-0 text-sm text-muted">
              <div className="text-cream font-semibold">Step {index + 1} of {totalSecs}</div>
              <div className="tabular-nums">
                {row.startMin != null && `${formatClock(row.startMin)} · `}<Tick>{(now) => <>Group {fmt(clock(now).groupElapsed)}</>}</Tick>
              </div>
            </div>
            <Tick>{(now) => {
              const { sectionElapsed, remaining, timerClass, runningLate } = clock(now);
              return (
                <div className="flex items-baseline gap-2 shrink-0">
                  <span className="text-xs text-muted">
                    {!targetSecs ? "Elapsed" : remaining < 0 ? "Over by" : runningLate ? "Running late" : "Time left"}
                  </span>
                  <span className={`font-mono text-3xl leading-none font-bold ${timerClass}`}>{fmt(targetSecs ? Math.abs(remaining) : sectionElapsed)}</span>
                </div>
              );
            }}</Tick>
          </div>
          <div aria-hidden className="flex gap-1 mt-2">
            {sections.map((s, i) => <span key={s.id} className={`h-1 flex-1 rounded-full ${i <= index ? "bg-cream" : "bg-line3"}`} />)}
          </div>
          <p className="sr-only" aria-live="polite">Step {index + 1} of {totalSecs}: {nameOf(current)}</p>
        </header>

        <SwipePager key={it.led_at} index={index} count={totalSecs} label={nameOf(current)}
          onTurn={(dir) => goTo(index + dir)}
          pageKey={(i) => sections[i].id}
          renderPage={(i) => (
            <SectionPage it={it} section={sections[i]} startedAt={i === index ? startedAt : null}
              bigIdea={bigIdea} saveState={saveState} onPatch={patchSection} />
          )} />

        <footer className="flex items-stretch gap-2">
          <button type="button" className="btn btn-ghost !px-4 max-[359px]:!px-3" disabled={index === 0} onClick={() => goTo(index - 1)}><span aria-hidden>‹</span> Back</button>
          <OutlineSheet timeline={timeline} index={index} onPick={goTo} className="btn btn-ghost !px-4 max-[359px]:!px-3" />
          {next ? (
            <button type="button" className="btn btn-primary flex-1 min-w-0 !flex-col !gap-0 !px-3 !py-1.5 leading-tight" onClick={() => goTo(index + 1)}>
              <span>Next <span aria-hidden>›</span></span>
              <span className="w-full truncate text-center text-xs font-normal text-muted-ink">{nameOf(next)}</span>
            </button>
          ) : (
            <button type="button" className="btn btn-primary flex-1 min-w-0 !flex-col !gap-0 !px-3 !py-1.5 leading-tight" onClick={finish}>
              <span>Finish group</span>
              <span className="w-full truncate text-center text-xs font-normal text-muted-ink">{practice ? "Last step" : "Saves the recap"}</span>
            </button>
          )}
        </footer>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-24">
      <PageHeader
        title={it.title}
        subtitle={notStarted
          ? `${totalSecs} section${totalSecs === 1 ? "" : "s"} · not started`
          : <Tick>{(now) => `${index}/${totalSecs} done${longAgo ? "" : ` · Group ${fmt(clock(now).groupElapsed)}`}`}</Tick>}
        backHref={practice ? "/" : `/itineraries/${id}/edit`}
        backLabel={practice ? "Home" : "Outline"}
      />
      <div className="w-full bg-line2 rounded-full h-2 overflow-hidden">
        <div className="bg-cream h-2" style={{ width: `${totalSecs ? (index / totalSecs) * 100 : 0}%` }} />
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
                  : recapState === "kept" ? "This Sunday's earlier recap is safe in History. This run's couldn't be saved as well."
                  : recapState === "none" ? "No recap was saved for this Sunday. Add one from Open summary." : ""}
              </p>
              {recapState === "error" && (
                <button type="button" className="btn btn-primary mt-2"
                  onClick={async () => {
                    if (recap) { await saveFullRecap(recap, recapNotes); return; }
                    const out = await loadRecap(id, { ledAt: ledAtNow });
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
          <div className="flex flex-col gap-2">
            <StartOver practice={practice} onConfirm={restart} className="btn btn-ghost btn-lg"
              warning={recapState === "error" ? "The recap for the group you just finished hasn't saved. Cancel and tap Try again first to keep it." : undefined} />
            <p className="text-xs text-muted text-center">Leading this plan again today? Start from the top.{practice ? "" : " This recap stays in History."}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => goTo(totalSecs - 1)} className="btn btn-ghost flex-1 !px-3">← Last section</button>
              {!practice && <Link href={`/itineraries/${id}/summary`} className="btn btn-ghost flex-1 !px-3">Open summary</Link>}
            </div>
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
          <div className="text-lg">You're partway through this Sunday ({index} of {totalSecs} done).</div>
          <div className="flex flex-col gap-2">
            <button type="button" onClick={() => { setLedNow(); setGateDismissed(true); }} className="btn btn-primary btn-lg">
              Carry on at {current && nameOf(current)}
            </button>
            <StartOver practice={practice} onConfirm={restart} className="btn btn-ghost btn-lg" />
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

// Two spellings of the same moment (ours ends in Z, the database's in +00:00).
const ms = (iso: string | null) => (iso ? Date.parse(iso) : null);
