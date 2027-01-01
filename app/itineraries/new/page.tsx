"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import type { Itinerary, Section } from "@/lib/types";
import { SECTION_ICON } from "@/lib/types";
import { todayLocal } from "@/lib/dates";
import ServiceTimes, { type Times } from "@/components/outline/ServiceTimes";
import { DEFAULT_SUNDAY_TIMES } from "@/lib/services";
import { totalMinutes } from "@/lib/schedule";
import PageHeader from "@/components/PageHeader";
import DateInput from "@/components/DateInput";

function niceDate(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
function defaultTitle(dateStr: string): string {
  return `Sunday ${niceDate(dateStr)}`;
}

function NewSundayInner() {
  const router = useRouter();
  const params = useSearchParams();
  const [templates, setTemplates] = useState<Itinerary[]>([]);
  const [past, setPast] = useState<Itinerary[]>([]);
  // The Calendar's "Plan this Sunday" opens this page with ?date=YYYY-MM-DD.
  const askedDate = params.get("date");
  const startDate = askedDate && /^\d{4}-\d{2}-\d{2}$/.test(askedDate) ? askedDate : todayLocal();
  const [date, setDate] = useState<string>(startDate);
  const [title, setTitle] = useState<string>(defaultTitle(startDate));
  const [titleTouched, setTitleTouched] = useState(false);
  const [lesson, setLesson] = useState("");
  const [passage, setPassage] = useState("");
  const [lessonTouched, setLessonTouched] = useState(false);
  const [passageTouched, setPassageTouched] = useState(false);
  const [fromSeries, setFromSeries] = useState<string | null>(null); // series the lesson was filled from
  // Last week's notes, script, questions and deck stay behind unless asked
  // for: copying them by default put last week's lesson into this week's plan.
  const [copyWords, setCopyWords] = useState(false);
  const [times, setTimes] = useState<Times>(DEFAULT_SUNDAY_TIMES);
  const [startTouched, setStartTouched] = useState(false);
  const [sourceChosen, setSourceChosen] = useState(false);
  const [startErr, setStartErr] = useState(false);
  const [slot, setSlot] = useState("");
  const [slotTouched, setSlotTouched] = useState(false);
  const [sourceId, setSourceId] = useState("");
  const [preview, setPreview] = useState<Section[]>([]);
  const [busy, setBusy] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: t } = await supabase.from("itineraries").select("*").eq("is_template", true).is("deleted_at", null).order("created_at");
      const { data: p } = await supabase.from("itineraries").select("*").eq("is_template", false).is("deleted_at", null)
        .order("scheduled_date", { ascending: false, nullsFirst: false }).limit(10);
      const templates = (t ?? []) as Itinerary[];
      const past = (p ?? []) as Itinerary[];
      setTemplates(templates);
      setPast(past);
      const from = params.get("from");
      if (from && [...templates, ...past].some((x) => x.id === from)) setSourceId(from);
      else if (past[0]) setSourceId(past[0].id);
      else if (templates[0]) setSourceId(templates[0].id);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load preview sections + copy timeline defaults when the source changes.
  useEffect(() => {
    if (!sourceId) {
      setPreview([]);
      if (!startTouched) setTimes(DEFAULT_SUNDAY_TIMES);
      return;
    }
    (async () => {
      const { data } = await supabase.from("itinerary_sections").select("*").eq("itinerary_id", sourceId).order("position");
      setPreview((data ?? []) as Section[]);
    })();
    const src = [...templates, ...past].find((x) => x.id === sourceId);
    // A template's words are the point of it: always copy them. Last week's
    // only when asked (the box below, shown for previous Sundays only).
    setCopyWords(!!src?.is_template);
    if (src) {
      // An automatically suggested prior Sunday must not override the defaults.
      if (!startTouched && (sourceChosen || params.get("from") === src.id)) {
        setTimes(src.start_time ? { start_time: src.start_time, more_times: src.more_times ?? [] } : DEFAULT_SUNDAY_TIMES);
      }
      if (!slotTouched && src.slot_minutes != null) setSlot(String(src.slot_minutes));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceId]);

  // A sermon week on this date fills in the lesson and passage (until the
  // leader types their own). Plain leaders may not be able to read the
  // series (v33 lets them): then this quietly does nothing.
  useEffect(() => {
    if (!date) return;
    let live = true;
    supabase.from("sermon_weeks").select("title, passage, series:sermon_series(title)").eq("week_date", date).limit(1)
      .then(({ data, error }) => {
        if (!live) return;
        const w = !error ? (data?.[0] as { title: string; passage: string; series: { title: string } | { title: string }[] | null } | undefined) : undefined;
        if (!w) {
          // Moved off a series date: take back what the series filled in.
          if (fromSeries !== null) {
            if (!lessonTouched) setLesson("");
            if (!passageTouched) setPassage("");
            setFromSeries(null);
          }
          return;
        }
        if (!lessonTouched && w.title) setLesson(w.title);
        if (!passageTouched && w.passage) setPassage(w.passage);
        const series = Array.isArray(w.series) ? w.series[0] : w.series;
        setFromSeries(series?.title ?? "");
      }, () => { /* offline: nothing to fill */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  const onDateChange = (v: string) => {
    setDate(v);
    if (!titleTouched && v) setTitle(defaultTitle(v));
  };

  const sourceIsTemplate = templates.some((t) => t.id === sourceId);
  const create = async () => {
    if (startErr) return; // the box says what's wrong
    setCreateErr(null);
    setBusy(true);
    const { data: newIt, error } = await supabase.from("itineraries").insert({
      title, lesson_title: lesson || null, bible_passage: passage || null,
      memory_verse: null, scheduled_date: date, is_template: false,
      start_time: times.start_time, ...(times.more_times.length && { more_times: times.more_times }), slot_minutes: slot ? parseInt(slot, 10) : null,
      status: "draft",
    }).select().single();
    if (error || !newIt) { setCreateErr(error?.message ?? "Could not create this Sunday. Try again."); setBusy(false); return; }

    if (sourceId) {
      const { data: srcSections, error: readErr } = await supabase.from("itinerary_sections")
        .select("*").eq("itinerary_id", sourceId).order("position");
      let copyErr = readErr;
      if (srcSections && srcSections.length) {
        ({ error: copyErr } = await supabase.from("itinerary_sections").insert(srcSections.map((s: any) => ({
          itinerary_id: newIt.id, position: s.position, title: s.title, section_type: s.section_type,
          duration_minutes: s.duration_minutes, instructions: s.instructions, chosen_game: s.chosen_game,
          // The week's own words only when "Also copy last week's words" is ticked.
          script: copyWords || sourceIsTemplate ? s.script : null, discussion_questions: copyWords || sourceIsTemplate ? s.discussion_questions : null,
          notes: copyWords || sourceIsTemplate ? s.notes : null, cue_deck_id: copyWords || sourceIsTemplate ? s.cue_deck_id : null,
          completed: false, completed_at: null,
        }))));
      }
      // Say so rather than landing on an empty outline with no explanation.
      if (copyErr) alert("The new Sunday was made, but its sections didn't copy. Add them on the next page, or try again.");
    }
    router.push(`/itineraries/${newIt.id}/edit`);
  };

  return (
    <div className="space-y-4">
      <PageHeader title="New Sunday" backHref="/itineraries" backLabel="Sundays" />
      <div className="card p-4 space-y-3">
        <div>
          <label>Title</label>
          <input value={title} onChange={(e) => { setTitle(e.target.value); setTitleTouched(true); }} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label>Date</label>
            <DateInput value={date} onChange={onDateChange} />
          </div>
          <div>
            <ServiceTimes key={startTouched ? "mine" : [times.start_time, ...times.more_times].join()} value={times} onInvalid={setStartErr}
              onChange={(t) => { setTimes(t); setStartTouched(true); }} />
          </div>
          <div>
            <label>Slot length (min)</label>
            <input type="number" inputMode="numeric" min={0} value={slot} placeholder="60" onChange={(e) => { setSlot(e.target.value); setSlotTouched(true); }} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label>Lesson title</label><input value={lesson} onChange={(e) => { setLesson(e.target.value); setLessonTouched(true); }} placeholder="e.g. The Prodigal Son" /></div>
          <div><label>Bible passage</label><input value={passage} onChange={(e) => { setPassage(e.target.value); setPassageTouched(true); }} placeholder="e.g. Luke 15:11–32" /></div>
        </div>
        {fromSeries !== null && (
          <p className="text-xs text-muted -mt-1">{fromSeries ? <>From the series <i>{fromSeries}</i></> : "From this week's sermon plan"}</p>
        )}
        <div>
          <label>Start from…</label>
          <select value={sourceId} onChange={(e) => { setSourceChosen(true); setSourceId(e.target.value); }}>
            <option value="">(Empty)</option>
            <optgroup label="Templates">
              {templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </optgroup>
            <optgroup label="Previous Sundays">
              {past.map((t) => <option key={t.id} value={t.id}>{t.title}{t.scheduled_date ? ` · ${t.scheduled_date}` : ""}</option>)}
            </optgroup>
          </select>
        </div>

        {sourceId && preview.length > 0 && (
          <div className="card p-3 space-y-1">
            <div className="text-xs text-muted">Copies {preview.length} section{preview.length === 1 ? "" : "s"}:</div>
            <ul className="text-sm space-y-0.5">
              {preview.map((s) => (
                <li key={s.id} className="flex justify-between gap-2">
                  <span className="truncate"><span className="mr-1" aria-hidden>{SECTION_ICON[s.section_type]}</span>{s.title}</span>
                  <span className="text-muted font-mono tabular-nums shrink-0">{s.duration_minutes ?? 0} min</span>
                </li>
              ))}
            </ul>
            <div className="text-xs text-muted font-mono tabular-nums pt-1 border-t border-line2">Total {totalMinutes(preview)} min</div>
            {!sourceIsTemplate && <label className="flex items-start gap-3 text-sm text-cream mb-0 pt-2 min-h-[44px]">
              <input type="checkbox" checked={copyWords} onChange={(e) => setCopyWords(e.target.checked)} className="w-5 h-5 min-h-0 p-0 mt-0.5 shrink-0 accent-[#F6F4EE]" />
              <span>
                Also copy last week&apos;s words
                <span className="block text-xs text-muted">Notes, script, discussion questions and the cue deck. Sections, durations and the game always copy. Check the service times above.</span>
              </span>
            </label>}
          </div>
        )}

        {createErr && <div className="text-sm text-red-400">{createErr}</div>}
        <button disabled={busy} className="btn btn-primary" onClick={create}>{busy ? "Creating…" : "Create & edit outline"}</button>
      </div>
    </div>
  );
}

export default function NewItineraryPage() {
  return (
    <Suspense fallback={<div className="card p-4">Loading…</div>}>
      <NewSundayInner />
    </Suspense>
  );
}
