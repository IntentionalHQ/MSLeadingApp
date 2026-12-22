"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { supabase, safeUpdate } from "@/lib/supabase";
import type { Itinerary, Section } from "@/lib/types";
import { SECTION_LABEL } from "@/lib/types";
import { gameLabel, gameRoutePath } from "@/lib/games";
import { buildTimeline } from "@/lib/schedule";
import { formatClock } from "@/lib/dates";
import PageHeader from "@/components/PageHeader";
import LoadFailed, { loadFail, type LoadFail } from "@/components/LoadFailed";
import AutoTextarea from "@/components/AutoTextarea";
import SaveIndicator from "@/components/outline/SaveIndicator";
import { useSaveState } from "@/components/outline/useBlurSave";

const SIX_HOURS = 6 * 60 * 60 * 1000;

export default function LeaderModePage() {
  const { id } = useParams<{ id: string }>();
  const { state: saveState, track } = useSaveState();
  const [it, setIt] = useState<Itinerary | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [gateDismissed, setGateDismissed] = useState(false);
  const [editingField, setEditingField] = useState<"script" | "discussion_questions" | null>(null);
  const didInit = useRef(false);

  const [failed, setFailed] = useState<LoadFail>("");
  const load = async () => {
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
  // The clocks tick in <Tick> below, so only they re-render each second
  // (this whole page, notes and editors included, used to).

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

  // On first load with a fresh (unstarted) group, stamp led_at so the group clock runs.
  useEffect(() => {
    if (didInit.current || !it || sections.length === 0) return;
    didInit.current = true;
    const anyDone = sections.some((s) => s.completed);
    if (!anyDone) {
      const stale = !it.led_at || (Date.now() - Date.parse(it.led_at)) > SIX_HOURS;
      if (stale) setLedNow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [it, sections]);

  const restart = async () => {
    const iso = new Date().toISOString();
    setSections((prev) => prev.map((s) => ({ ...s, completed: false, completed_at: null })));
    setIt((p) => (p ? { ...p, led_at: iso } : p));
    setGateDismissed(true);
    await persist("itinerary_sections", { completed: false, completed_at: null }, { itinerary_id: id });
    await persist("itineraries", { led_at: iso }, { id });
  };

  const advance = async () => {
    if (!current) return;
    const iso = new Date().toISOString();
    setSections((prev) => prev.map((s) => (s.id === current.id ? { ...s, completed: true, completed_at: iso } : s)));
    await persist("itinerary_sections", { completed: true, completed_at: iso }, { id: current.id });
  };

  const previous = async () => {
    const lastDone = [...sections].reverse().find((s) => s.completed);
    if (!lastDone) return;
    setSections((prev) => prev.map((s) => (s.id === lastDone.id ? { ...s, completed: false, completed_at: null } : s)));
    await persist("itinerary_sections", { completed: false, completed_at: null }, { id: lastDone.id });
  };

  const patchCurrent = (patch: Partial<Section>) => {
    if (!current) return;
    setSections((prev) => prev.map((s) => (s.id === current.id ? { ...s, ...patch } : s)));
    return track(supabase.from("itinerary_sections").update(patch).eq("id", current.id));
  };

  const fmt = (secs: number) => {
    const s = Math.max(0, secs);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  };

  if (!it && failed) return <LoadFailed kind={failed} what="Sunday" />;
  if (!it) return <div className="card p-4">Loading…</div>;

  const timeline = buildTimeline(it.start_time, sections);
  const showGate = doneSecs > 0 && !done && !gateDismissed;

  const ledAtMs = it.led_at ? Date.parse(it.led_at) : null;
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
    const sectionElapsed = Math.floor((now - sectionStartMs) / 1000);
    const remaining = targetSecs - sectionElapsed;
    const timerClass =
      targetSecs === 0 ? "text-muted" :
      remaining < 0 ? "text-red-400" :
      remaining <= 60 ? "text-amber-400" : "text-cream";
    const nowMinutes = new Date(now).getHours() * 60 + new Date(now).getMinutes();
    const runningLate = curRow && curRow.endMin != null && nowMinutes > curRow.endMin + 2;
    return { groupElapsed, sectionElapsed, remaining, timerClass, runningLate };
  };

  return (
    <div className="space-y-3 pb-24">
      <PageHeader
        title={it.title}
        subtitle={<Tick>{(now) => `${doneSecs}/${totalSecs} · Group ${fmt(clock(now).groupElapsed)}`}</Tick>}
        backHref={`/itineraries/${id}/edit`}
        backLabel="Outline"
      />
      <div className="w-full bg-line2 rounded-full h-2 overflow-hidden">
        <div className="bg-cream h-2" style={{ width: `${totalSecs ? (doneSecs / totalSecs) * 100 : 0}%` }} />
      </div>

      {done ? (
        <div className="card p-6 text-center space-y-3">
          <h1>🎉 Group Complete</h1>
          <div className="flex flex-wrap gap-2 justify-center">
            <button onClick={previous} className="btn btn-ghost">← Reopen last section</button>
            <button onClick={restart} className="btn btn-ghost">Start over</button>
            <Link href={`/itineraries/${id}/summary`} className="btn btn-primary btn-lg">Go to Summary</Link>
          </div>
        </div>
      ) : showGate ? (
        <div className="card p-6 space-y-3">
          <div className="text-lg">You're partway through this Sunday ({doneSecs} of {totalSecs} done).</div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => { if (!it.led_at) setLedNow(); setGateDismissed(true); }} className="btn btn-primary btn-lg">Resume</button>
            <button onClick={restart} className="btn btn-ghost btn-lg">Start from the top</button>
          </div>
        </div>
      ) : current && (
        <div className="card p-4">
          <div className="text-xs uppercase text-muted">{SECTION_LABEL[current.section_type]}</div>
          <div className="text-3xl font-bold mt-1">{current.title}</div>
          <Tick>{(now) => {
            const { sectionElapsed, remaining, timerClass, runningLate } = clock(now);
            return (
              <>
                <div className="mt-2 flex items-baseline gap-3">
                  <div className={`text-4xl font-mono font-bold tabular-nums ${timerClass}`}>
                    {targetSecs === 0 ? fmt(sectionElapsed) : `${remaining < 0 ? "-" : ""}${fmt(Math.abs(remaining))}`}
                  </div>
                  <div className="text-xs text-muted">
                    {targetSecs === 0 ? "no target" : remaining < 0 ? "over" : "left"} · plan {current.duration_minutes ?? 0} min
                  </div>
                </div>
                {curRow && curRow.startMin != null && (
                  <div className="text-xs text-muted mt-1">
                    Planned {formatClock(curRow.startMin)} – {formatClock(curRow.endMin!)}
                    {runningLate && <span className="text-amber-400"> · running late</span>}
                  </div>
                )}
              </>
            );
          }}</Tick>

          {current.section_type === "memory_verse" && it.memory_verse && (
            <div className="mt-3 p-3 rounded bg-ink border border-yellow-600">
              <div className="text-xs text-yellow-500">This week's verse</div>
              <div className="italic text-lg mt-1 whitespace-pre-line">{it.memory_verse}</div>
            </div>
          )}
          {current.section_type === "bible_reading" && it.bible_passage && (
            <div className="mt-3 p-3 rounded bg-ink border border-cream">
              <div className="text-xs text-cream">Read together</div>
              <div className="text-lg font-semibold mt-1">{it.bible_passage}</div>
              {it.lesson_title && <div className="text-sm text-muted mt-1">Lesson: {it.lesson_title}</div>}
            </div>
          )}

          {current.instructions && <div className="mt-3"><div className="text-xs text-muted">Instructions</div><div className="whitespace-pre-line">{current.instructions}</div></div>}

          {/* Devotional: the glance-down notes are the main thing on screen */}
          {current.section_type === "devotional" && current.notes && (
            <div className="mt-3 p-3 rounded bg-ink border border-amber-600">
              <div className="text-xs text-amber-400">Glance notes</div>
              <div className="whitespace-pre-line mt-1 text-lg leading-relaxed">{current.notes}</div>
            </div>
          )}

          {/* Script — with inline quick edit */}
          <div className="mt-3 p-3 rounded bg-ink border border-line2">
            <div className="flex items-center justify-between">
              <div className="text-xs text-muted">Say</div>
              {editingField === "script"
                ? <SaveIndicator state={saveState} />
                : <button className="text-xs text-muted underline" onClick={() => setEditingField("script")}>Edit</button>}
            </div>
            {editingField === "script" ? (
              <div className="mt-1 space-y-2">
                <AutoTextarea key={current.id} rows={4} defaultValue={current.script ?? ""} onBlur={(e) => patchCurrent({ script: e.target.value || null })} />
                <button className="btn btn-ghost" onClick={() => setEditingField(null)}>Done</button>
              </div>
            ) : (
              <div className="italic whitespace-pre-line mt-1">{current.script || <span className="text-muted not-italic">— tap Edit to add a script —</span>}</div>
            )}
          </div>

          {/* Discussion — with inline quick edit */}
          <div className="mt-3">
            <div className="flex items-center justify-between">
              <div className="text-xs text-muted">Discussion</div>
              {editingField === "discussion_questions"
                ? <SaveIndicator state={saveState} />
                : <button className="text-xs text-muted underline" onClick={() => setEditingField("discussion_questions")}>Edit</button>}
            </div>
            {editingField === "discussion_questions" ? (
              <div className="mt-1 space-y-2">
                <AutoTextarea key={current.id} rows={4} defaultValue={current.discussion_questions ?? ""} onBlur={(e) => patchCurrent({ discussion_questions: e.target.value || null })} />
                <button className="btn btn-ghost" onClick={() => setEditingField(null)}>Done</button>
              </div>
            ) : (
              <div className="whitespace-pre-line mt-1">{current.discussion_questions || <span className="text-muted">— tap Edit to add questions —</span>}</div>
            )}
          </div>

          {/* Notes: save on blur */}
          <div className="mt-3">
            <div className="text-xs text-muted">Notes (optional — visible here while leading)</div>
            <AutoTextarea
              key={current.id}
              rows={2}
              defaultValue={current.notes ?? ""}
              placeholder="Anything to remember for this section this week…"
              onBlur={(e) => patchCurrent({ notes: e.target.value || null })}
            />
          </div>

          <div className="mt-4 flex flex-col gap-2">
            {current.section_type === "memory_verse_check" && (
              <Link href={`/itineraries/${id}/verse`} className="btn btn-ghost btn-lg">✅ Open Memory Verse Check</Link>
            )}
            {current.section_type === "cue_cards" && (
              current.cue_deck_id ? (
                <>
                <Link
                  href={`/cards/${current.cue_deck_id}/present?back=${encodeURIComponent(`/itineraries/${id}/lead`)}${sinceParam}&plan=${current.duration_minutes ?? 0}`}
                  className="btn btn-primary btn-lg"
                >
                  🃏 Present cards
                </Link>
                <Link
                  href={`/cards/${current.cue_deck_id}/present?view=outline&back=${encodeURIComponent(`/itineraries/${id}/lead`)}${sinceParam}&plan=${current.duration_minutes ?? 0}`}
                  className="btn btn-ghost"
                >
                  📄 Review outline
                </Link>
                </>
              ) : (
                <Link href={`/itineraries/${id}/edit`} className="btn btn-ghost btn-lg">🃏 No deck linked · pick one in the outline</Link>
              )
            )}
            {current.section_type === "group_game" && (
              current.chosen_game && current.chosen_game !== "pick_at_time" ? (
                <>
                  <Link href={gameRoutePath(id, current.chosen_game)} className="btn btn-ghost btn-lg">🎮 Play {gameLabel(current.chosen_game)}</Link>
                  <Link href={`/itineraries/${id}/games`} className="btn btn-ghost">Change game</Link>
                </>
              ) : (
                <Link href={`/itineraries/${id}/games`} className="btn btn-ghost btn-lg">🎮 Choose a Game</Link>
              )
            )}
            {current.section_type === "score_recording" && (
              <Link href={`/itineraries/${id}/summary`} className="btn btn-ghost btn-lg">📝 Record Summary</Link>
            )}
          </div>
        </div>
      )}

      {!done && !showGate && currentIdx >= 0 && timeline.slice(currentIdx + 1).length > 0 && (
        <div className="card p-4">
          <h2>Upcoming</h2>
          <ol className="mt-2 space-y-1 text-sm">
            {timeline.slice(currentIdx + 1).map(({ section, startMin }) => (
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

      {!done && !showGate && (
        <div className="fixed bottom-0 inset-x-0 z-40 p-3 bg-ink/95 backdrop-blur border-t border-line2"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
          <div className="max-w-3xl mx-auto grid grid-cols-3 gap-2">
            <button onClick={previous} disabled={doneSecs === 0} className="btn btn-ghost btn-lg">← Prev</button>
            <button onClick={advance} className="btn btn-primary btn-lg col-span-2">Next Section →</button>
          </div>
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
