"use client";
// Leading a Sunday. Every phone turns its own pages; the clock comes from the
// plan's start times (lib/services), so there is nothing to start. Ending a
// service is the one thing shared: it saves the recap and moves everyone on.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { supabase, safeUpdate } from "@/lib/supabase";
import type { Itinerary, Section } from "@/lib/types";
import { SECTION_LABEL } from "@/lib/types";
import { buildTimeline, totalMinutes } from "@/lib/schedule";
import { formatClock } from "@/lib/dates";
import { momentAt, paceAt, sectionSpan, servicesOf, type Moment, type Service } from "@/lib/services";
import PageHeader from "@/components/PageHeader";
import LoadFailed, { loadFail, type LoadFail } from "@/components/LoadFailed";
import AutoTextarea from "@/components/AutoTextarea";
import AskFirst from "@/components/AskFirst";
import SaveIndicator from "@/components/outline/SaveIndicator";
import { showToast } from "@/components/Toast";
import { useSaveState } from "@/components/outline/useBlurSave";
import OutlineSheet from "@/components/lead/OutlineSheet";
import SectionPage from "@/components/lead/SectionPage";
import SwipePager from "@/components/lead/SwipePager";
import { practiceRun, readPlace, savePlace, savePractice, type PracticeRun } from "@/components/lead/place";
import { readLeading, setLeading } from "@/components/nav/LeadingStrip";
import {
  catchUp, endedHere, gamePlayedText, loadRecap, markEnded, reopenService, saveEnded, savedRecaps, saveRecap, saveRecapNotes,
  type Recap, type SavedRecap,
} from "@/lib/recap";
import { PRACTICE_SECTIONS, PRACTICE_SUNDAY, isPracticeId } from "@/lib/practice";

const CHECK_MS = 30_000; // how often to ask whether another phone ended the service
const LOOKING_AHEAD_MS = 30 * 60_000; // a page kept while preparing
const MOVED_ON_MS = 10 * 60_000;     // a page still open when the clock moved on: long enough to pop into a game and back

/** What a saved page belongs to: a service, before or during it. */
const placeOf = (m: Moment) => (m.service ? `${m.service.key}|${m.phase === "before" ? "before" : m.phase === "done" ? "done" : "on"}` : "none");

function practiceService(run: PracticeRun): Service {
  const auto = run.start + 6 * 60 * 60_000;
  return {
    key: "practice", label: "Practice", open: -Infinity, start: run.start, end: run.start + totalMinutes(PRACTICE_SECTIONS) * 60_000,
    auto, close: run.ended ?? auto, ended: run.ended !== null, recapId: null,
  };
}

export default function LeaderModePage() {
  const { id } = useParams<{ id: string }>();
  const practice = isPracticeId(id);
  const { state: saveState, track } = useSaveState();
  const [it, setIt] = useState<Itinerary | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [saved, setSaved] = useState<SavedRecap[]>([]);
  const [run, setRun] = useState<PracticeRun | null>(null);
  const [index, setIndex] = useState(0);       // the page on this phone
  const [now, setNow] = useState(() => Date.now()); // moves only when the clock changes service or phase; <Tick> does the seconds
  const [moved, setMoved] = useState(false);   // the clock moved on while a later page was open
  const [finished, setFinished] = useState<{ service: Service | null } | null>(null); // ended on this phone just now
  const [looking, setLooking] = useState(false); // reading the plan after it's all done
  const [settled, setSettled] = useState(""); // the place (placeOf) by which recaps nobody saved have been
  const [failed, setFailed] = useState<LoadFail>("");

  const servicesFor = (i: Itinerary, s: Section[], r: SavedRecap[]) =>
    (practice ? [practiceService(run ?? practiceRun())] : servicesOf(i, s, r, endedHere(id)));
  const services = it ? servicesFor(it, sections, saved) : [];
  const moment = momentAt(services, now);
  const { phase, service, prev, next } = moment;

  const latest = useRef({ it, sections, saved, services, moment, index });
  latest.current = { it, sections, saved, services, moment, index };

  // ---- Reading the plan ---------------------------------------------------
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const open = (i: Itinerary, s: Section[], r: SavedRecap[]) => {
    const at = Date.now();
    const m = momentAt(servicesFor(i, s, r), at);
    setIt(i); setSections(s); setSaved(r); setNow(at);
    setIndex(Math.min(readPlace(id, placeOf(m)), Math.max(0, s.length - 1)));
  };

  // Recaps nobody saved (no End tapped, or no connection when it was), then
  // note that Lead is open during this service. In that order: led_at is also
  // how the next phone knows the last service really ran.
  const settle = async (i: Itinerary, s: Section[], r: SavedRecap[]) => {
    const list = servicesOf(i, s, r, endedHere(id));
    if (await catchUp(i, list, r)) await check();
    if (!live.current) return;
    const m = momentAt(list, Date.now());
    setSettled(placeOf(m));
    if (m.service && (m.phase === "live" || m.phase === "over") && (!i.led_at || Date.parse(i.led_at) < m.service.start)) {
      const led_at = new Date().toISOString();
      setIt((p) => (p ? { ...p, led_at } : p));
      safeUpdate("itineraries", { led_at }, { id }).catch(() => {});
    }
  };

  useEffect(() => {
    let on = true;
    (async () => {
      if (practice) {
        setRun(practiceRun());
        open(PRACTICE_SUNDAY, PRACTICE_SECTIONS, []);
        return;
      }
      const [{ data: plan, error }, { data: secs, error: secErr }, { data: recaps }] = await Promise.all([
        supabase.from("itineraries").select("*").eq("id", id).maybeSingle(),
        supabase.from("itinerary_sections").select("*").eq("itinerary_id", id).order("position"),
        savedRecaps(id),
      ]);
      if (!on) return;
      const fail = loadFail(error || secErr, plan && !secErr ? plan : null);
      setFailed(fail);
      if (fail) return; // gone or offline: say so instead of "Loading…" for good
      const i = plan as Itinerary, s = (secs ?? []) as Section[], r = (recaps ?? []) as SavedRecap[];
      open(i, s, r);
      if (recaps) settle(i, s, r); else setSettled(placeOf(momentAt(servicesFor(i, s, r), Date.now())));
    })();
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Has another phone ended (or reopened) the service, or changed the times?
  const check = async () => {
    if (practice || !latest.current.it) return;
    const [{ data: plan }, { data: recaps }] = await Promise.all([
      supabase.from("itineraries").select("*").eq("id", id).maybeSingle(), savedRecaps(id),
    ]);
    if (!live.current) return;
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    if (plan) setIt((p) => (same(p, plan) ? p : (plan as Itinerary)));
    if (recaps) setSaved((p) => (same(p, recaps) ? p : (recaps as SavedRecap[])));
  };
  const checkRef = useRef(check);
  checkRef.current = check;

  useEffect(() => {
    // The clock: re-render the page only when it moves to another service or phase.
    const beat = () => {
      const t = Date.now(), m = momentAt(latest.current.services, t), was = latest.current.moment;
      if (m.phase !== was.phase || m.service?.key !== was.service?.key) setNow(t);
    };
    const tick = setInterval(beat, 1000);
    const poll = setInterval(() => { if (document.visibilityState === "visible") checkRef.current(); }, CHECK_MS);
    const onVis = () => { if (document.visibilityState === "visible") { beat(); checkRef.current(); } };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(tick); clearInterval(poll); document.removeEventListener("visibilitychange", onVis); };
  }, []);

  // The clock moved on with the plan open. The page stays put (somebody may
  // be reading from it), with a way back to page one.
  const loaded = !!it;
  const place = placeOf(moment);
  const lastPlace = useRef<string | null>(null);
  useEffect(() => {
    if (!loaded) return;
    const was = lastPlace.current;
    lastPlace.current = place;
    if (was === null || was === place) return;
    setMoved(latest.current.index > 0 && phase !== "done");
    savePlace(id, place, latest.current.index, MOVED_ON_MS);
    if (!finished) { setRecap(null); setRecapState(""); } // the last service's, not this one's
    const { it: i, sections: s, saved: r } = latest.current;
    if (!practice && i) settle(i, s, r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, place]);

  // That week's big idea from the sermon series, for the Bible Reading
  // section. Quietly nothing if there's no series week or it can't be read.
  const [bigIdea, setBigIdea] = useState("");
  const sundayDate = it?.scheduled_date ?? null;
  useEffect(() => {
    if (!sundayDate) return;
    let on = true;
    supabase.from("sermon_weeks").select("big_idea").eq("week_date", sundayDate).limit(1)
      .then(({ data, error }) => { if (on && !error) setBigIdea(((data?.[0] as { big_idea?: string } | undefined)?.big_idea ?? "").trim()); }, () => {});
    return () => { on = false; };
  }, [sundayDate]);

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

  const count = sections.length;
  const current: Section | undefined = sections[index];
  const running = phase === "live" || phase === "over";

  // The strip that brings you back here from any screen (LeadingStrip), while
  // a service is on. A practice run never shows it.
  useEffect(() => {
    if (!it || practice) return;
    if (running && service && current && !finished) {
      const span = sectionSpan(service, sections, index);
      setLeading({ id, title: it.title, section: current.title, endsAt: phase === "over" ? service.end : span.end > span.start ? span.end : null, until: service.auto });
    } else if (readLeading()?.id === id) {
      setLeading(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [it, id, running, phase, finished, service?.key, service?.end, service?.auto, index, sections]);

  // ---- Turning pages (this phone only) ------------------------------------
  // A box still being typed in saves before the page moves on.
  const leaveField = () => (document.activeElement as HTMLElement | null)?.blur?.();
  const goTo = (to: number) => {
    if (to === index || to < 0 || to >= count) return;
    leaveField();
    setMoved(false);
    setIndex(to);
    savePlace(id, place, to, phase === "before" ? LOOKING_AHEAD_MS : undefined);
  };

  // ---- Ending a service, and its recap ------------------------------------
  const [recap, setRecap] = useState<Recap | null>(null);
  const [recapState, setRecapState] = useState<"" | "saving" | "saved" | "error" | "none">("");
  const [recapNotes, setRecapNotes] = useState("");

  const save = async (key: string | null, notes?: string) => {
    setRecapState("saving");
    let out: { recap: Recap } | { error: unknown };
    if (key) out = await saveEnded(id, key);
    else { // no date or time on the plan: one recap for the day
      const got = await loadRecap(id, () => null);
      if ("fail" in got) out = { error: got.fail };
      else {
        const res = await saveRecap(got.recap, got.recap.notes, { endedAt: new Date().toISOString() });
        out = res.error ? { error: res.error } : { recap: { ...got.recap, summaryId: res.id } };
      }
    }
    if (!live.current) return;
    if ("error" in out) { setRecapState("error"); return; }
    setRecap(out.recap);
    setRecapState("saved");
    if (notes && out.recap.summaryId) saveNotes(notes, out.recap);
    else setRecapNotes(out.recap.notes);
    checkRef.current();
  };

  /** Ends the service on now, for everyone. */
  const endedOn = useRef(0); // the page it was ended from, for Undo
  const end = (after: "recap" | "next") => {
    leaveField();
    endedOn.current = index;
    if (service || practice) setIndex(0);
    if (practice) { setRun(savePractice({ ...(run ?? practiceRun()), ended: Date.now() })); setNow(Date.now()); setFinished({ service }); return; }
    setRecap(null); setRecapNotes("");
    if (service) markEnded(id, service);
    setNow(Date.now());
    if (after === "next") {
      const was = service;
      if (was) showToast(`${was.label} ended`, { undo: () => reopen(was, null) });
    } else setFinished({ service });
    save(service?.key ?? null);
  };

  const reopen = async (s: Service, recapId: string | null) => {
    const mine = recapId ?? latest.current.services.find((x) => x.key === s.key)?.recapId ?? null;
    const { error } = await reopenService(id, s, mine);
    if (error) { showToast("Couldn't undo that. Check your connection and try again."); return; }
    if (!live.current) return;
    setSaved((p) => p.map((r) => (r.id === mine ? { ...r, service_start: s.key, ended_at: null } : r)));
    setFinished(null); setRecap(null); setRecapState(""); setNow(Date.now());
    if (endedOn.current) { setIndex(endedOn.current); endedOn.current = 0; }
    check();
  };

  // Opening a Sunday that's over: show the last service's recap, if it has one.
  const showDone = !!finished || (phase === "done" && !looking);
  const doneKey = !finished && phase === "done" && settled === placeOf(moment) && !practice ? service?.key ?? null : null;
  useEffect(() => {
    if (!doneKey || recap?.service?.key === doneKey) return;
    let on = true;
    loadRecap(id, (all) => all.find((s) => s.key === doneKey) ?? null).then((out) => {
      if (!on) return;
      if ("fail" in out) { setRecapState(""); return; }
      if (!out.recap.summaryId) { setRecapState(endedHere(id)[doneKey] ? "error" : "none"); return; }
      setRecap(out.recap); setRecapNotes(out.recap.notes); setRecapState("saved");
    });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneKey, id]);

  // "How did it go?" saves as you type (a moment after you stop).
  const notesTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveNotes = async (text: string, to: Recap | null = recap) => {
    if (notesTimer.current) { clearTimeout(notesTimer.current); notesTimer.current = null; }
    if (!to?.summaryId) return;
    setRecapState("saving");
    const { error } = await saveRecapNotes(to.summaryId, text);
    setRecapState(error ? "error" : "saved");
    if (!error) setRecap((r) => (r ? { ...r, notes: text } : r));
  };
  const typeNotes = (text: string) => {
    setRecapNotes(text);
    if (notesTimer.current) clearTimeout(notesTimer.current);
    notesTimer.current = setTimeout(() => saveNotes(text), 900);
  };

  // Saves to a given section (not "whichever is current"): a field still being
  // typed in when the page turns saves as it leaves (AutoTextarea saveOnLeave).
  const patchSection = (sid: string, patch: Partial<Section>) => {
    setSections((p) => p.map((s) => (s.id === sid ? { ...s, ...patch } : s)));
    if (practice) return; // practice: change it on screen only
    return track(supabase.from("itinerary_sections").update(patch).eq("id", sid));
  };

  // ---- Screens ------------------------------------------------------------
  if (!it && failed) return <LoadFailed kind={failed} what="Sunday" />;
  if (!it) return <div className="card p-4">Loading…</div>;

  const nameOf = (s: Section) => s.title || SECTION_LABEL[s.section_type];
  const backHref = practice ? "/" : `/itineraries/${id}/edit`;

  if (count === 0) {
    return (
      <div className="space-y-3 pb-24">
        <PageHeader title={it.title} backHref={backHref} backLabel="Outline" />
        <div className="card p-4 space-y-3">
          <p>This Sunday has no sections yet.</p>
          <Link href={backHref} className="btn btn-primary">Plan it in the outline</Link>
        </div>
      </div>
    );
  }

  if (showDone) {
    const s = finished ? finished.service : service;
    const upNext = finished ? services.find((x) => s && x.start > s.start && now < x.close) ?? null : null;
    const today = !it.scheduled_date || it.scheduled_date === new Date(now).toLocaleDateString("en-CA");
    return (
      <div className="space-y-3 pb-24">
        <PageHeader title={it.title} backHref={backHref} backLabel={practice ? "Home" : "Outline"} />
        <div className="card p-5 space-y-3">
          <div className="text-center">
            <h1>{upNext && s ? `🎉 ${s.label} is done` : today ? "🎉 Done for today" : "This Sunday is done"}</h1>
            {practice && (
              <p className="text-sm mt-2">That's a whole Sunday. On a real one, the recap (lesson, game, winner and points) saves itself right here.</p>
            )}
            <p className="text-sm text-muted mt-1" role="status">
              {recapState === "saving" ? "Saving the recap…"
                : recapState === "saved" ? `${s && services.length > 1 ? `${s.label} recap` : "Recap"} saved to History ✓`
                : recapState === "error" ? "Couldn't save the recap yet. It tries again next time this plan is opened."
                : recapState === "none" ? "No recap was saved for this Sunday. Add one from Open summary." : ""}
            </p>
            {recapState === "error" && (
              <button type="button" className="btn btn-primary mt-2"
                onClick={() => (recap?.summaryId ? saveNotes(recapNotes) : save(s?.key ?? null, recapNotes))}>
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
                <div><span className="text-muted">Points{recap.service && services.length > 1 ? ` at ${recap.service.label}` : " today"}:</span> {recap.teams.map((t) => `${t.name} ${recap.pointsEarned[t.id] ?? 0}`).join(" · ")}</div>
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
          {upNext && (
            <button type="button" className="btn btn-primary btn-lg" onClick={() => { setFinished(null); setMoved(false); setIndex(0); }}>
              Get ready for {upNext.label}
            </button>
          )}
          {practice ? (
            <button type="button" className="btn btn-ghost btn-lg" onClick={() => { setRun(practiceRun(true)); setNow(Date.now()); setFinished(null); setIndex(0); }}>Practice again</button>
          ) : (
            <div className="flex gap-2">
              {s?.ended && now < s.auto || (finished && s) ? (
                <button type="button" disabled={recapState === "saving"} onClick={() => reopen(s!, recap?.summaryId ?? null)} className="btn btn-ghost flex-1 !px-3">↩ Undo, not done yet</button>
              ) : (
                <button type="button" onClick={() => { setFinished(null); setLooking(true); }} className="btn btn-ghost flex-1 !px-3">Look through the plan</button>
              )}
              <Link href={`/itineraries/${id}/summary${s ? `?service=${encodeURIComponent(s.key)}` : ""}`} className="btn btn-ghost flex-1 !px-3">Open summary</Link>
            </div>
          )}
          <Link href="/" className={`btn ${upNext ? "btn-ghost" : "btn-primary"}`}>Done</Link>
        </div>
      </div>
    );
  }

  const timeline = buildTimeline(service ? formatClock(minutesOf(service.start)) : it.start_time, sections);
  const nextSection = sections[index + 1];
  const endLabel = service && !practice ? `End ${service.label}` : "End";
  const endAsk = {
    title: practice ? "End the practice?" : service ? `End the ${service.label} service?` : "End this service?",
    yes: "Yes, end it",
  };
  const endText = practice
    ? <p className="text-sm">Shows what the end of a real Sunday looks like. Nothing is saved.</p>
    : <>
        <p className="text-sm">Saves the recap and ends {service && services.length > 1 ? `the ${service.label}` : "it"} for everyone.</p>
        <p className="text-sm text-muted">{next ? `The clock moves on to ${next.label}. ` : ""}You can undo it.</p>
      </>;

  return (
    <div data-live-lesson className="flex min-h-[13rem] flex-1 flex-col gap-2">
      <header className="shrink-0">
        <div className="flex items-center justify-between gap-2 min-h-[44px]">
          <Link className="inline-flex items-center min-h-[44px] pr-2 text-sm text-cream" href={backHref}>
            {practice ? "← Home" : "← Edit plan"}
          </Link>
          {saveState === "error" && <SaveIndicator state={saveState} />}
          {phase === "over" ? (
            <AskFirst {...endAsk} onConfirm={() => end("recap")} label={endLabel} className="btn btn-primary !px-4 !py-2 text-sm">{endText}</AskFirst>
          ) : phase === "done" ? (
            <button type="button" className="btn btn-ghost !px-4 !py-2 text-sm" onClick={() => setLooking(false)}>Close</button>
          ) : phase === "before" && prev?.ended && now < prev.auto ? (
            <button type="button" className="btn btn-ghost !px-4 !py-2 text-sm" onClick={() => reopen(prev, prev.recapId)}>↩ Reopen {prev.label}</button>
          ) : null}
        </div>
        <div className="flex items-end justify-between gap-2 pt-1">
          <div className="min-w-0 text-sm text-muted">
            <div className="text-cream font-semibold">Step {index + 1} of {count}</div>
            <div className="tabular-nums">
              {timeline[index].startMin != null && `Planned ${formatClock(timeline[index].startMin!)}`}
              {phase === "none" && !it.is_template && <Link href={backHref} className="underline">Add a {it.scheduled_date ? "start time" : "date and time"} for a clock</Link>}
            </div>
          </div>
          <Tick>{(t) => <Clock moment={moment} sections={sections} index={index} now={t} />}</Tick>
        </div>
        {phase === "over" && next && (
          <div className="flex items-center justify-between gap-2 pt-2">
            <p className="text-sm text-muted min-w-0">
              <Tick>{(t) => <>{next.label} starts in {inWords(next.start - t)}</>}</Tick>
            </p>
            <AskFirst {...endAsk} onConfirm={() => end("next")} label={`Get ready for ${next.label}`} className="btn btn-ghost !px-4 !py-2 text-sm shrink-0">{endText}</AskFirst>
          </div>
        )}
        {index > 0 && (moved || phase === "before") && (
          <button type="button" className="btn btn-ghost w-full !py-2 mt-2 text-sm" onClick={() => goTo(0)}>Go to page 1</button>
        )}
        <div aria-hidden className="flex gap-1 mt-2">
          {sections.map((s, i) => <span key={s.id} className={`h-1 flex-1 rounded-full ${i <= index ? "bg-cream" : "bg-line3"}`} />)}
        </div>
        <p className="sr-only" aria-live="polite">Step {index + 1} of {count}: {nameOf(current!)}</p>
      </header>

      <SwipePager index={index} count={count} label={nameOf(current!)}
        onTurn={(dir) => goTo(index + dir)}
        pageKey={(i) => sections[i].id}
        renderPage={(i) => (
          <SectionPage it={it} section={sections[i]} plannedStart={running && service ? sectionSpan(service, sections, i).start : null}
            bigIdea={bigIdea} saveState={saveState} onPatch={patchSection} />
        )} />

      <footer className="flex items-stretch gap-2">
        <button type="button" className="btn btn-ghost !px-4 max-[359px]:!px-3" disabled={index === 0} onClick={() => goTo(index - 1)}><span aria-hidden>‹</span> Back</button>
        <OutlineSheet timeline={timeline} index={index} onPick={goTo} className="btn btn-ghost !px-4 max-[359px]:!px-3" />
        {nextSection ? (
          <button type="button" className="btn btn-primary flex-1 min-w-0 !flex-col !gap-0 !px-3 !py-1.5 leading-tight" onClick={() => goTo(index + 1)}>
            <span>Next <span aria-hidden>›</span></span>
            <span className="w-full truncate text-center text-xs font-normal text-muted-ink">{nameOf(nextSection)}</span>
          </button>
        ) : running || phase === "none" ? (
          <AskFirst {...endAsk} onConfirm={() => end("recap")} className="btn btn-primary flex-1 min-w-0 !flex-col !gap-0 !px-3 !py-1.5 leading-tight"
            label={<><span>{endLabel}</span><span className="w-full truncate text-center text-xs font-normal text-muted-ink">{practice ? "Last step" : "Saves the recap"}</span></>}>
            {endText}
          </AskFirst>
        ) : (
          <button type="button" className="btn btn-ghost flex-1 min-w-0" disabled>Last page</button>
        )}
      </footer>
    </div>
  );
}

const minutesOf = (at: number) => { const d = new Date(at); return d.getHours() * 60 + d.getMinutes(); };

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
/** "25 min", "1 h 5 min": for times that don't need the seconds. */
const inWords = (ms: number) => {
  const m = Math.max(1, Math.ceil(ms / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
};

const PACE = {
  on: { label: "On time · left", cls: "text-cream" },
  ahead: { label: "Ahead by", cls: "text-green-400" },
  behind: { label: "Behind by", cls: "text-amber-400" },
  over: { label: "Over by", cls: "text-red-400" },
  before: { label: "", cls: "text-cream" },
};

/** The big number at the top: this page against the plan. */
function Clock({ moment, sections, index, now }: { moment: Moment; sections: Section[]; index: number; now: number }) {
  const pace = paceAt(moment, sections, index, now);
  if (!pace) return moment.phase === "done" ? <span className="text-sm text-muted shrink-0">Finished</span> : null;
  let { label, cls } = PACE[pace.kind];
  let big = mmss(pace.ms);
  if (pace.kind === "before") {
    const start = new Date(moment.service!.start);
    label = `Starts ${moment.service!.label}`;
    if (start.toDateString() !== new Date(now).toDateString()) big = start.toLocaleDateString([], { month: "short", day: "numeric" });
    else { label += ", in"; if (pace.ms >= 60 * 60_000) big = inWords(pace.ms); else big = mmss(pace.ms); }
  }
  if (pace.kind === "on" && pace.ms <= 60_000) cls = "text-amber-400";
  return (
    <div className="flex flex-wrap items-baseline justify-end gap-x-2 text-right">
      <span className="text-xs text-muted">{label}</span>
      <span className={`font-mono ${big.length > 6 ? "text-xl" : "text-3xl"} leading-none font-bold whitespace-nowrap ${cls}`}>{big}</span>
    </div>
  );
}

// Re-renders only its own output once a second (the Lead page's clocks).
function Tick({ children }: { children: (now: number) => React.ReactNode }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return <>{children(now)}</>;
}
