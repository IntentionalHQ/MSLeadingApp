"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useBackPlace } from "@/lib/backPlace";
import { ListSkeleton } from "@/components/Skeleton";
import { useMe } from "@/lib/me";
import { isStaff } from "@/lib/features";
import { todayLocal } from "@/lib/dates";
import PageHeader from "@/components/PageHeader";
import DateInput from "@/components/DateInput";
import AutoTextarea from "@/components/AutoTextarea";
import Confirm from "@/components/Confirm";
import {
  addDays, dateRange, daysBetween, niceDate, notSetUp, seriesAsText, tidyReference,
  type SermonSeries, type SermonWeek,
} from "@/lib/sermons";

type Saving = "" | "saving" | "saved" | "error";
type WeekField = "title" | "passage" | "big_idea" | "speaker" | "notes";

// One sermon series, week by week. Admins and managers edit (each field saves
// when you leave it); anyone else allowed in sees it read-only.
export default function SeriesPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { profile } = useMe();
  const staff = isStaff(profile);
  const [series, setSeries] = useState<SermonSeries | null>(null);
  const [weeks, setWeeks] = useState<SermonWeek[]>([]);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "setup" | "error">("loading");
  const [saving, setSaving] = useState<Saving>("");
  const [copied, setCopied] = useState(false);
  const today = todayLocal();
  useBackPlace(state === "ok");

  const load = useCallback(async () => {
    const [s, w] = await Promise.all([
      supabase.from("sermon_series").select("*").eq("id", id).maybeSingle(),
      supabase.from("sermon_weeks").select("*").eq("series_id", id).order("week_date"),
    ]);
    const err = s.error ?? w.error;
    if (err) { setState(notSetUp(err.code) ? "setup" : "error"); return; }
    if (!s.data) { setState("missing"); return; }
    setSeries(s.data as SermonSeries);
    setWeeks((w.data ?? []) as SermonWeek[]);
    setState("ok");
  }, [id]);
  useEffect(() => { load(); }, [load]);

  // Run a change, show Saving… / Saved, reload when dates moved.
  async function run(job: () => PromiseLike<{ error: unknown }[] | { error: unknown }>, reload = false) {
    setSaving("saving");
    const out = await job();
    const failed = (Array.isArray(out) ? out : [out]).some((r) => r.error);
    setSaving(failed ? "error" : "saved");
    if (reload || failed) await load();
  }

  const saveSeries = (field: "title" | "summary", value: string) => {
    if (!series || series[field] === value) return;
    if (field === "title" && !value.trim()) return;
    setSeries({ ...series, [field]: value });
    run(() => supabase.from("sermon_series").update({ [field]: value }).eq("id", id));
  };

  const saveWeek = (w: SermonWeek, field: WeekField, value: string) => {
    if (w[field] === value) return;
    setWeeks((all) => all.map((x) => (x.id === w.id ? { ...x, [field]: value } : x)));
    run(() => supabase.from("sermon_weeks").update({ [field]: value }).eq("id", w.id));
  };

  // One date move at a time, shown on screen straight away. Each change of
  // the First Sunday field used to measure its shift from the dates still on
  // screen while earlier moves were in flight, so quick picks (or typing a
  // year digit by digit: 0002, 0020, 0202, 2027) stacked up and threw every
  // week far off.
  const moving = useRef(false);
  const moveDates = async (list: SermonWeek[], days: number) => {
    if (moving.current || !list.length || !days) return;
    moving.current = true;
    const ids = new Set(list.map((w) => w.id));
    setWeeks((all) => all.map((w) => (ids.has(w.id) ? { ...w, week_date: addDays(w.week_date, days) } : w)));
    try {
      await run(() => Promise.all(list.map((w) => supabase.from("sermon_weeks").update({ week_date: addDays(w.week_date, days) }).eq("id", w.id))), true);
    } finally { moving.current = false; }
  };

  // New first Sunday: every week moves by the same amount. Only a whole,
  // sensible date (not a year still being typed).
  const setStart = (date: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number(date.slice(0, 4)) < 2000 || !weeks.length) return;
    moveDates(weeks, daysBetween(weeks[0].week_date, date));
  };

  // No sermon in this series that Sunday: this week and every later one move a week later.
  const skipFrom = (w: SermonWeek) => moveDates(weeks.filter((x) => x.week_date >= w.week_date), 7);

  // Swap two weeks' dates: the sermons trade places, the Sundays stay.
  const swap = (a: SermonWeek, b: SermonWeek) =>
    run(() => Promise.all([
      supabase.from("sermon_weeks").update({ week_date: b.week_date }).eq("id", a.id),
      supabase.from("sermon_weeks").update({ week_date: a.week_date }).eq("id", b.id),
    ]), true);

  const addWeek = () => {
    const last = weeks[weeks.length - 1]?.week_date;
    const date = last ? addDays(last, 7) : today;
    run(() => supabase.from("sermon_weeks").insert({ series_id: id, week_date: date }), true);
  };

  const removeWeek = (w: SermonWeek) => run(() => supabase.from("sermon_weeks").delete().eq("id", w.id), true);

  async function removeSeries() {
    const { error } = await supabase.from("sermon_series").delete().eq("id", id);
    if (error) { setSaving("error"); return; }
    router.push("/sermons");
  }

  async function copy() {
    if (!series) return;
    try {
      await navigator.clipboard.writeText(seriesAsText(series, weeks));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked: nothing to do */ }
  }

  if (state !== "ok" || !series) {
    return (
      <div className="space-y-4">
        <PageHeader title="Sermon series" backHref="/sermons" backLabel="Sermons" />
        {state === "loading" ? <ListSkeleton label="Loading series" /> : <p className="card p-4 text-sm text-muted">
          {state === "missing" ? "This series doesn't exist anymore."
            : state === "setup" ? "Sermon planning needs the v28 database update in Supabase."
            : "Couldn't load this series. Check your connection."}
        </p>}
      </div>
    );
  }

  const status = saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : saving === "error" ? "Couldn't save. Try again." : "";

  return (
    <div className="space-y-4">
      <PageHeader
        title={series.title}
        subtitle={<>{dateRange(weeks)}{status && <span className={"ml-2 " + (saving === "error" ? "text-red-400" : "")} role="status">· {status}</span>}</>}
        backHref="/sermons" backLabel="Sermons"
        right={<button type="button" className="btn btn-ghost" onClick={copy}>{copied ? "Copied" : "Copy plan"}</button>}
      />

      {staff ? (
        <section className="card p-4 space-y-3">
          <div>
            <label htmlFor="series-title">Series title</label>
            <input id="series-title" defaultValue={series.title} maxLength={120} required
              onBlur={(e) => saveSeries("title", e.target.value.trim())} />
          </div>
          <div>
            <label htmlFor="series-summary">What it&apos;s about</label>
            <AutoTextarea id="series-summary" defaultValue={series.summary} maxLength={2000} rows={2}
              placeholder="The big idea of the whole series" onBlur={(e) => saveSeries("summary", e.target.value.trim())} />
          </div>
          {weeks.length > 0 && (
            <div>
              <label htmlFor="series-start">First Sunday (moves every week with it)</label>
              <DateInput id="series-start" value={weeks[0].week_date} onChange={setStart} />
            </div>
          )}
        </section>
      ) : series.summary.trim() ? (
        <p className="card p-4 text-sm whitespace-pre-line">{series.summary}</p>
      ) : null}

      <ol className="space-y-3">
        {weeks.map((w, i) => (
          <WeekCard key={w.id + w.week_date} w={w} n={i + 1} staff={staff} past={addDays(w.week_date, 6) < today}
            gap={i > 0 && daysBetween(weeks[i - 1].week_date, w.week_date) > 7}
            onSave={(f, v) => saveWeek(w, f, v)}
            onUp={i > 0 ? () => swap(weeks[i - 1], w) : undefined}
            onDown={i < weeks.length - 1 ? () => swap(w, weeks[i + 1]) : undefined}
            onSkip={() => skipFrom(w)} onRemove={() => removeWeek(w)} />
        ))}
      </ol>

      {staff && (
        <div className="flex flex-wrap gap-2 justify-between">
          <button type="button" className="btn btn-primary" onClick={addWeek}>+ Add a week</button>
          <Confirm label="Delete series" confirmLabel="Yes, delete it" onConfirm={removeSeries} className="btn btn-ghost text-red-300" />
        </div>
      )}
    </div>
  );
}

function WeekCard({ w, n, staff, past, gap, onSave, onUp, onDown, onSkip, onRemove }: {
  w: SermonWeek; n: number; staff: boolean; past: boolean; gap: boolean;
  onSave: (field: WeekField, value: string) => void;
  onUp?: () => void; onDown?: () => void; onSkip: () => void; onRemove: () => void;
}) {
  const [passage, setPassage] = useState(w.passage);
  const [why, setWhy] = useState("");

  function leavePassage() {
    const t = tidyReference(passage);
    setPassage(t.text);
    setWhy(t.ok ? "" : t.why);
    onSave("passage", t.text);
  }

  const read = w.passage.trim() && tidyReference(w.passage).ok
    ? `https://www.biblegateway.com/passage/?search=${encodeURIComponent(w.passage)}&version=NLT` : "";

  const head = (
    <div className="flex items-baseline justify-between gap-2">
      <div className="text-sm">
        <span className="font-semibold">Week {n}</span>
        <span className="text-muted"> · {niceDate(w.week_date, { weekday: true })}</span>
        {past && <span className="text-muted"> · done</span>}
      </div>
      {read && <a href={read} target="_blank" rel="noreferrer" className="text-xs text-muted underline shrink-0">Read (NLT)</a>}
    </div>
  );

  if (!staff) {
    return (
      <li className={"card p-4 space-y-1 " + (past ? "opacity-70" : "")}>
        {gap && <p className="text-xs text-amber-300">A Sunday off before this one</p>}
        {head}
        <div className="font-semibold">{w.title.trim() || <span className="text-muted font-normal">Untitled</span>}</div>
        <div className="text-sm">{w.passage || <span className="text-muted">No passage yet</span>}</div>
        {w.big_idea.trim() && <p className="text-sm text-muted">{w.big_idea}</p>}
        {w.speaker.trim() && <p className="text-xs text-muted">Speaker: {w.speaker}</p>}
        {w.notes.trim() && <p className="text-sm whitespace-pre-line pt-1">{w.notes}</p>}
      </li>
    );
  }

  const id = (f: string) => `${f}-${w.id}`;
  return (
    <li className={"card p-4 space-y-3 " + (past ? "opacity-80" : "")}>
      {gap && <p className="text-xs text-amber-300">A Sunday off before this one</p>}
      {head}
      <div>
        <label htmlFor={id("title")}>Sermon title</label>
        <input id={id("title")} defaultValue={w.title} maxLength={160} placeholder="Title"
          onBlur={(e) => onSave("title", e.target.value.trim())} />
      </div>
      <div>
        <label htmlFor={id("passage")}>Passage</label>
        <input id={id("passage")} value={passage} maxLength={200} placeholder="e.g. Philippians 1:1-11"
          aria-describedby={why ? id("why") : undefined}
          onChange={(e) => { setPassage(e.target.value); setWhy(""); }} onBlur={leavePassage} />
        {why && <p id={id("why")} className="text-xs text-amber-300 mt-1">{why} Saved as typed.</p>}
      </div>
      <div>
        <label htmlFor={id("big")}>Big idea</label>
        <input id={id("big")} defaultValue={w.big_idea} maxLength={500} placeholder="One sentence people should leave with"
          onBlur={(e) => onSave("big_idea", e.target.value.trim())} />
      </div>
      <div>
        <label htmlFor={id("speaker")}>Speaker</label>
        <input id={id("speaker")} defaultValue={w.speaker} maxLength={80} placeholder="Who's preaching"
          onBlur={(e) => onSave("speaker", e.target.value.trim())} />
      </div>
      <div>
        <label htmlFor={id("notes")}>Notes</label>
        <AutoTextarea id={id("notes")} defaultValue={w.notes} maxLength={4000} rows={2} placeholder="Outline, illustrations, songs…"
          onBlur={(e) => onSave("notes", e.target.value.trim())} />
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        <button type="button" className="btn btn-ghost" disabled={!onUp} onClick={onUp} aria-label={`Move week ${n} earlier`}>↑</button>
        <button type="button" className="btn btn-ghost" disabled={!onDown} onClick={onDown} aria-label={`Move week ${n} later`}>↓</button>
        <button type="button" className="btn btn-ghost flex-1" onClick={onSkip}
          title="This week and every later one move a week later">Skip this Sunday</button>
        <Confirm label="Remove" confirmLabel="Yes, remove" onConfirm={onRemove} className="btn btn-ghost text-red-300" />
      </div>
    </li>
  );
}
