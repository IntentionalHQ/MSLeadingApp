"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { parseClock, formatClock } from "@/lib/dates";
import PageHeader from "@/components/PageHeader";
import StatusTag from "@/components/StatusTag";
import { SECTION_ICON, SECTION_LABEL, type Itinerary, type Section } from "@/lib/types";

// One Sunday's plan, read-only: the order of the morning, times, and what
// happens in each part. No edit, lead or delete controls on purpose.

export default function PlanView() {
  const { id } = useParams<{ id: string }>();
  const [it, setIt] = useState<Itinerary | null | undefined>(undefined);
  const [sections, setSections] = useState<Section[]>([]);

  useEffect(() => {
    (async () => {
      const [{ data: plan }, { data: secs }] = await Promise.all([
        supabase.from("itineraries").select("*").eq("id", id).is("deleted_at", null).maybeSingle(),
        supabase.from("itinerary_sections").select("*").eq("itinerary_id", id).order("position"),
      ]);
      setIt((plan as Itinerary) ?? null);
      setSections((secs ?? []) as Section[]);
    })();
  }, [id]);

  if (it === undefined) return <p className="text-sm text-[#9fb0d3]">Loading…</p>;
  if (it === null) return <PageHeader title="Plan not found" backHref="/plans" backLabel="Plans" />;

  // Running clock: each section starts where the last one ended, unless it
  // has its own start time.
  let clock = parseClock(it.start_time);
  const timed = sections.map((s) => {
    const start = parseClock(s.start_time) ?? clock;
    clock = start !== null && s.duration_minutes ? start + s.duration_minutes : start;
    return { s, start };
  });
  const total = sections.reduce((n, s) => n + (s.duration_minutes ?? 0), 0);

  const field = (label: string, value: string | null) =>
    value ? (
      <div>
        <div className="text-xs font-semibold text-[#9fb0d3] uppercase tracking-wide">{label}</div>
        <p className="text-sm whitespace-pre-wrap break-words mt-0.5">{value}</p>
      </div>
    ) : null;

  return (
    <div className="space-y-4">
      <PageHeader
        title={it.title}
        backHref="/plans"
        backLabel="Plans"
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            {it.scheduled_date ?? "No date"}
            {parseClock(it.start_time) !== null && <span className="text-blue-300">{formatClock(parseClock(it.start_time)!)}</span>}
            {total > 0 && <span>{total} min</span>}
            <StatusTag status={it.status} />
          </span>
        }
      />

      {(it.lesson_title || it.bible_passage || it.memory_verse) && (
        <section className="card p-4 space-y-3">
          {field("Lesson", it.lesson_title)}
          {field("Passage", it.bible_passage)}
          {field("Memory verse", it.memory_verse)}
        </section>
      )}

      {sections.length === 0 ? (
        <p className="text-sm text-[#9fb0d3]">No sections planned yet.</p>
      ) : (
        <ol className="space-y-2">
          {timed.map(({ s, start }) => (
            <li key={s.id} className="card p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold flex items-center gap-2">
                    <span aria-hidden>{SECTION_ICON[s.section_type] ?? "▫️"}</span>
                    <span className="truncate">{s.title || SECTION_LABEL[s.section_type]}</span>
                  </div>
                  {s.title && s.title !== SECTION_LABEL[s.section_type] && (
                    <div className="text-xs text-[#9fb0d3]">{SECTION_LABEL[s.section_type]}</div>
                  )}
                </div>
                <div className="text-xs text-right shrink-0">
                  {start !== null && <div className="text-blue-300">{formatClock(start)}</div>}
                  {s.duration_minutes ? <div className="text-[#9fb0d3]">{s.duration_minutes} min</div> : null}
                </div>
              </div>
              {field("What to do", s.instructions)}
              {field("Script", s.script)}
              {field("Discussion questions", s.discussion_questions)}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
