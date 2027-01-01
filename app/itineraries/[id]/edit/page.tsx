"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useBackPlace } from "@/lib/backPlace";
import { PageSkeleton } from "@/components/Skeleton";
import type { CueCard, Itinerary, Section, SectionType } from "@/lib/types";
import { normalizeCard } from "@/lib/cueCards";
import { SECTION_DEFAULTS } from "@/lib/types";
import { buildTimeline, timelineSummary, totalMinutes } from "@/lib/schedule";
import { parseClock, formatClock } from "@/lib/dates";
import PageHeader from "@/components/PageHeader";
import LoadFailed, { loadFail, type LoadFail } from "@/components/LoadFailed";
import Confirm from "@/components/Confirm";
import DateInput from "@/components/DateInput";
import StatusTag from "@/components/StatusTag";
import SectionRow from "@/components/outline/SectionRow";
import SectionPalette from "@/components/outline/SectionPalette";
import ServiceTimes, { type Times } from "@/components/outline/ServiceTimes";
import { spansLabel, startMinutes, timesLabel } from "@/lib/services";
import TimelineFooter from "@/components/outline/TimelineFooter";
import SaveIndicator from "@/components/outline/SaveIndicator";
import { useSaveState, useSerialWrites } from "@/components/outline/useBlurSave";
import PlanFileMenu from "@/components/outline/PlanFileMenu";
import type { ParsedPlan, PastOutline } from "@/lib/planXlsx";
import { trashRow } from "@/lib/trash";
import { todayLocal } from "@/lib/dates";

export default function EditItineraryPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { state, track } = useSaveState();
  const [it, setIt] = useState<Itinerary | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [templateName, setTemplateName] = useState<string | null>(null); // non-null = prompt open
  const [dupTime, setDupTime] = useState<string | null>(null); // non-null = "duplicate for another service" prompt open
  const [dupErr, setDupErr] = useState<string | null>(null);
  const [dupBusy, setDupBusy] = useState(false);
  const [timesErr, setTimesErr] = useState("");
  const [dragging, setDragging] = useState<{ id: string; overIndex: number } | null>(null);
  // Edits autosave, but the leader still picks a status (in progress / ready).
  // `dirty` = edited since the status was last set; leaving while dirty prompts.
  const [dirty, setDirty] = useState(false);
  const [leaveTo, setLeaveTo] = useState<string | null>(null); // href of the blocked navigation
  const dirtyRef = useRef(false);
  const markDirty = () => { dirtyRef.current = true; setDirty(true); };
  const clearDirty = () => { dirtyRef.current = false; setDirty(false); };

  const listRef = useRef<HTMLDivElement | null>(null);
  const rectsRef = useRef<DOMRect[]>([]);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [failed, setFailed] = useState<LoadFail>("");
  useBackPlace(!!it);
  const load = async () => {
    // Both reads at once (they used to wait for each other).
    const [{ data: it, error }, { data: secs, error: secErr }] = await Promise.all([
      supabase.from("itineraries").select("*").eq("id", id).maybeSingle(),
      supabase.from("itinerary_sections").select("*").eq("itinerary_id", id).order("position"),
    ]);
    const fail = loadFail(error || secErr, it && !secErr ? it : null);
    setFailed(fail);
    if (fail) return; // gone or offline: say so instead of "Loading…" for good
    setIt(it as any);
    setSections((secs ?? []) as any);
  };
  useEffect(() => { load(); }, [id]);

  // ?section=<id> (Today's "No game picked" and the like): open that section
  // and bring it into view once the outline has loaded.
  const openedFromLink = useRef(false);
  useEffect(() => {
    if (openedFromLink.current || !sections.length) return;
    const want = new URLSearchParams(window.location.search).get("section");
    openedFromLink.current = true;
    if (!want || !sections.some((s) => s.id === want)) return;
    setExpanded(want);
    setTimeout(() => document.getElementById(`section-${want}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 120);
  }, [sections]);

  // Close overflow menu on outside click / Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [menuOpen]);

  // Drag: track pointer moves on the document while dragging a handle.
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const rects = rectsRef.current;
      // overIndex is an insertion slot: 0..n, where n means "after the last row".
      let over = rects.length;
      for (let i = 0; i < rects.length; i++) {
        const mid = rects[i].top + rects[i].height / 2;
        if (e.clientY < mid) { over = i; break; }
      }
      setDragging((d) => (d && d.overIndex !== over ? { ...d, overIndex: over } : d));
    };
    const onUp = () => {
      if (dragging) {
        const from = sections.findIndex((s) => s.id === dragging.id);
        if (from !== -1) {
          // Removing the dragged row shifts every later slot up by one.
          const to = dragging.overIndex > from ? dragging.overIndex - 1 : dragging.overIndex;
          if (to !== from) reorder(from, to);
        }
      }
      setDragging(null);
    };
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    return () => { document.removeEventListener("pointermove", onMove); document.removeEventListener("pointerup", onUp); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging, sections]);

  const patchItinerary = (patch: Partial<Itinerary>) => {
    if (!("status" in patch)) markDirty();
    setIt((p) => (p ? { ...p, ...patch } : p));
    return track(supabase.from("itineraries").update(patch).eq("id", id));
  };
  const patchSection = (sid: string, patch: Partial<Section>) => {
    markDirty();
    setSections((p) => p.map((s) => (s.id === sid ? { ...s, ...patch } : s)));
    return track(supabase.from("itinerary_sections").update(patch).eq("id", sid));
  };

  // One add at a time: a double tap used to add two sections at one position.
  const adding = useRef(false);
  const addSection = async (type: SectionType) => {
    if (adding.current) return;
    adding.current = true;
    markDirty();
    const def = SECTION_DEFAULTS[type];
    const { data, error } = await supabase.from("itinerary_sections").insert({
      itinerary_id: id, position: sections.length, title: def.title, section_type: type,
      duration_minutes: def.duration,
      chosen_game: type === "group_game" ? "pick_at_time" : null,
    }).select().single();
    adding.current = false;
    if (error) alert("Couldn't add the section. Check your connection and try again.");
    if (data) {
      const row = data as Section;
      setSections((p) => [...p, row]);
      setExpanded(row.id);
      setTimeout(() => document.getElementById(`section-${row.id}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 60);
    }
  };

  const serial = useSerialWrites(); // position writes land in the order they were made
  const reorder = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= sections.length || to >= sections.length) return;
    markDirty();
    const next = [...sections];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    const renumbered = next.map((s, i) => ({ ...s, position: i }));
    const changed = renumbered.filter((s) => sections.find((p) => p.id === s.id)?.position !== s.position);
    setSections(renumbered);
    if (changed.length) {
      track(serial(() => Promise.all(changed.map((s) => supabase.from("itinerary_sections").update({ position: s.position }).eq("id", s.id)))) as any);
    }
  };

  const copying = useRef(false); // a double tap used to add two copies
  const duplicate = async (s: Section) => {
    if (copying.current) return;
    copying.current = true;
    markDirty();
    const { data, error } = await supabase.from("itinerary_sections").insert({
      itinerary_id: id, position: sections.length, title: `${s.title} (copy)`, section_type: s.section_type,
      duration_minutes: s.duration_minutes, instructions: s.instructions, script: s.script,
      discussion_questions: s.discussion_questions, notes: s.notes, chosen_game: s.chosen_game, cue_deck_id: s.cue_deck_id,
      completed: false, completed_at: null,
    }).select().single();
    copying.current = false;
    if (error) alert("Couldn't copy the section. Check your connection and try again.");
    if (data) setSections((p) => [...p, data as Section]);
  };

  const remove = async (sid: string) => {
    markDirty();
    // A failed delete used to vanish from the screen and come back later.
    const { error } = await supabase.from("itinerary_sections").delete().eq("id", sid);
    if (error) { alert("Couldn't delete the section. Check your connection and try again."); return; }
    const remaining = sections.filter((s) => s.id !== sid).map((s, i) => ({ ...s, position: i }));
    const changed = remaining.filter((s) => sections.find((p) => p.id === s.id)?.position !== s.position);
    setSections(remaining);
    if (expanded === sid) setExpanded(null);
    if (changed.length) {
      track(serial(() => Promise.all(changed.map((s) => supabase.from("itinerary_sections").update({ position: s.position }).eq("id", s.id)))) as any);
    }
  };

  const saveTemplate = async (name: string) => {
    if (!it) return;
    await track((async () => {
      const { data: newIt, error } = await supabase.from("itineraries").insert({
        title: name, is_template: true, start_time: it.start_time, ...(it.more_times?.length && { more_times: it.more_times }), slot_minutes: it.slot_minutes,
        lesson_title: it.lesson_title, bible_passage: it.bible_passage, memory_verse: it.memory_verse,
      }).select().single();
      if (error || !newIt) return { error: error ?? "failed" };
      if (sections.length) {
        const { error: e2 } = await supabase.from("itinerary_sections").insert(sections.map((s) => ({
          itinerary_id: newIt.id, position: s.position, title: s.title, section_type: s.section_type,
          duration_minutes: s.duration_minutes, instructions: s.instructions, script: s.script,
          discussion_questions: s.discussion_questions, notes: s.notes, chosen_game: s.chosen_game, cue_deck_id: s.cue_deck_id,
          completed: false, completed_at: null,
        })));
        if (e2) return { error: e2 };
      }
      return {};
    })());
    setTemplateName(null);
    setMenuOpen(false);
  };

  // Copy this plan (lesson, passage, verse, sections) as its own plan for another
  // service. Only for a service that needs different content: the same plan can
  // run at several times (Service times below).
  const duplicateService = async () => {
    if (!it || dupBusy) return;
    const st = (dupTime ?? "").trim();
    if (!st || parseClock(st) === null) { setDupErr("Use a time like 11:00 AM"); return; }
    setDupErr(null);
    setDupBusy(true);
    // Strip a trailing " · 9:00 AM" so duplicating a duplicate doesn't stack times.
    const baseTitle = it.title.replace(/\s*·\s*\d{1,2}(:\d{2})?\s*[AaPp][Mm]?$/, "");
    const { data: newIt, error } = await supabase.from("itineraries").insert({
      title: `${baseTitle} · ${formatClock(parseClock(st)!)}`, is_template: false,
      scheduled_date: it.scheduled_date, start_time: formatClock(parseClock(st)!), slot_minutes: it.slot_minutes, status: "draft",
      lesson_title: it.lesson_title, bible_passage: it.bible_passage, memory_verse: it.memory_verse,
    }).select().single();
    if (error || !newIt) { setDupErr(error?.message ?? "Could not duplicate."); setDupBusy(false); return; }
    if (sections.length) {
      const { error: e2 } = await supabase.from("itinerary_sections").insert(sections.map((s) => ({
        itinerary_id: newIt.id, position: s.position, title: s.title, section_type: s.section_type,
        duration_minutes: s.duration_minutes, instructions: s.instructions, script: s.script,
        discussion_questions: s.discussion_questions, notes: s.notes, chosen_game: s.chosen_game, cue_deck_id: s.cue_deck_id,
        completed: false, completed_at: null,
      })));
      if (e2) { setDupErr(e2.message); setDupBusy(false); return; }
    }
    router.push(`/itineraries/${newIt.id}/edit`);
  };

  // The four most recent Sundays dated before this plan, with their sections,
  // for the AI planning template.
  const loadPast = async (): Promise<PastOutline[]> => {
    const before = it?.scheduled_date ?? todayLocal();
    const { data: its } = await supabase.from("itineraries").select("*")
      .eq("is_template", false).is("deleted_at", null).neq("id", id).lt("scheduled_date", before)
      .order("scheduled_date", { ascending: false }).limit(4);
    const list = (its ?? []) as Itinerary[];
    if (!list.length) return [];
    const { data: secs } = await supabase.from("itinerary_sections").select("*")
      .in("itinerary_id", list.map((x) => x.id)).order("position");
    const all = (secs ?? []) as Section[];
    return list.map((itinerary) => ({ itinerary, sections: all.filter((s) => s.itinerary_id === itinerary.id) }));
  };

  // Cards of the deck linked from the first Cue Cards section, for the template.
  const loadDeckCards = async (): Promise<CueCard[]> => {
    const deckId = sections.find((s) => s.section_type === "cue_cards" && s.cue_deck_id)?.cue_deck_id;
    if (!deckId) return [];
    const { data } = await supabase.from("cue_cards").select("*").eq("deck_id", deckId).order("position");
    return ((data ?? []) as any[]).map(normalizeCard);
  };

  // Replace this Sunday's outline with an uploaded plan. Blank plan fields keep
  // their current values; sections are fully replaced.
  // Bumped after an import so the detail fields (uncontrolled inputs) show
  // the imported values; before, they kept the old ones, and tapping through
  // a field wrote the old value back over the import.
  const [importRev, setImportRev] = useState(0);
  const applyImport = async (plan: ParsedPlan) => {
    try {
      await importPlan(plan);
    } catch (e) {
      // Part of it may have been written (sections deleted, new ones not in):
      // show what the database now has rather than the old outline.
      await load();
      throw e;
    } finally {
      setImportRev((n) => n + 1);
    }
  };
  const importPlan = async (plan: ParsedPlan) => {
    if (!it) return;
    markDirty();
    const patch: Partial<Itinerary> = {};
    // Leave the later services out when there are none either way: before v37 there's no column for them.
    if (!plan.itinerary.more_times?.length && !it.more_times?.length) delete plan.itinerary.more_times;
    for (const [k, v] of Object.entries(plan.itinerary)) if (v !== null && v !== undefined && v !== "") (patch as any)[k] = v;
    if (Object.keys(patch).length) {
      const { error } = await supabase.from("itineraries").update(patch).eq("id", id);
      if (error) throw error;
    }
    const { error: delErr } = await supabase.from("itinerary_sections").delete().eq("itinerary_id", id);
    if (delErr) throw delErr;
    const { data: inserted, error: insErr } = await supabase.from("itinerary_sections").insert(plan.sections.map((s, i) => ({
      itinerary_id: id, position: i, title: s.title, section_type: s.section_type,
      duration_minutes: s.duration_minutes, chosen_game: s.chosen_game,
      instructions: s.instructions, script: s.script, discussion_questions: s.discussion_questions, notes: s.notes,
      completed: false, completed_at: null,
    }))).select();
    if (insErr) throw insErr;

    // Cue cards: reuse the deck this Sunday already linked (so the link on
    // other services survives), else make one named after the lesson.
    let rows = (inserted ?? []) as Section[];
    if (plan.deck && plan.deck.cards.length) {
      const merged = { ...it, ...patch };
      let deckId = sections.find((s) => s.section_type === "cue_cards" && s.cue_deck_id)?.cue_deck_id ?? null;
      const dp: Record<string, string> = {};
      if (plan.deck.deck.title) dp.title = plan.deck.deck.title;
      if (plan.deck.deck.passage) dp.passage = plan.deck.deck.passage;
      if (plan.deck.deck.subtitle) dp.subtitle = plan.deck.deck.subtitle;
      if (deckId) {
        const { error: deckErr } = await supabase.from("cue_decks").update({ ...dp, updated_at: new Date().toISOString() }).eq("id", deckId);
        if (deckErr) throw deckErr;
        // Stop here if the old cards didn't go, or the deck would hold both sets.
        const { error: clearErr } = await supabase.from("cue_cards").delete().eq("deck_id", deckId);
        if (clearErr) throw clearErr;
      } else {
        const { data: d, error } = await supabase.from("cue_decks").insert({
          title: dp.title || merged.lesson_title || merged.title,
          passage: dp.passage || merged.bible_passage || null,
          subtitle: dp.subtitle || null,
        }).select().single();
        if (error || !d) throw error ?? new Error("Could not create the deck.");
        deckId = (d as any).id as string;
      }
      const { error: cardErr } = await supabase.from("cue_cards").insert(plan.deck.cards.map((c, i) => ({ deck_id: deckId, position: i, ...c })));
      if (cardErr) throw cardErr;
      const target = rows.find((s) => s.section_type === "cue_cards");
      if (target) {
        await supabase.from("itinerary_sections").update({ cue_deck_id: deckId }).eq("id", target.id);
        rows = rows.map((s) => (s.id === target.id ? { ...s, cue_deck_id: deckId } : s));
      }
    }
    setIt((p) => (p ? { ...p, ...patch, led_at: p.led_at } : p));
    setSections(rows);
    setExpanded(null);
  };

  // Into the trash (restore from the Sundays list for 30 days); sections stay with it.
  const deleteSunday = async () => {
    await trashRow("itineraries", id);
    router.push("/itineraries");
  };

  const saveTimes = async ({ start_time, more_times }: Times) => {
    markDirty();
    setTimesErr("");
    const patch: Partial<Itinerary> = { start_time, ...((more_times.length || it?.more_times?.length) && { more_times }) };
    setIt((p) => (p ? { ...p, ...patch } : p));
    const save = Promise.resolve(supabase.from("itineraries").update(patch).eq("id", id));
    track(save);
    const { error } = await save;
    if (error) setTimesErr(error.code === "PGRST204" ? "More than one service needs the v37 database update first." : "Couldn't save the time. Check your connection and try again.");
  };

  const startDrag = (sectionId: string) => (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    rectsRef.current = listRef.current ? Array.from(listRef.current.children).map((el) => el.getBoundingClientRect()) : [];
    const idx = sections.findIndex((s) => s.id === sectionId);
    setDragging({ id: sectionId, overIndex: idx });
  };

  const setStatus = async (status: "draft" | "ready") => {
    // Flush any field still being edited so its blur-save runs first.
    (document.activeElement as HTMLElement | null)?.blur?.();
    await patchItinerary({ status });
    clearDirty();
  };

  // Leaving with unmarked edits: browser prompt on close/refresh, and an
  // in-app prompt for any link click (header nav, back link, Lead button).
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      if (!dirtyRef.current) return;
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href") || "";
      if (!href.startsWith("/") || href === location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaveTo(href);
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => { window.removeEventListener("beforeunload", onBeforeUnload); document.removeEventListener("click", onClick, true); };
  }, []);

  if (!it && failed) return <LoadFailed kind={failed} what="Sunday" />;
  if (!it) return <PageSkeleton />;

  const times = startMinutes(it);
  const firstTime = times.length ? formatClock(times[0]) : null;
  const timeline = buildTimeline(firstTime, sections);

  return (
    <div className="space-y-4 pb-20">
      <PageHeader
        title={it.title}
        subtitle={<span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">{times.length > 1 ? `${timesLabel(it)} · ${totalMinutes(sections)} min` : timelineSummary(firstTime, sections)}<StatusTag status={it.status} />{dirty && <span className="text-xs text-amber-400">edited since marked</span>}<SaveIndicator state={state} /></span>}
        backHref="/itineraries"
        backLabel="Sundays"
        right={
          // Two tidy rows instead of one row that wrapped anywhere: the status
          // pair, then File · Lead · ⋯ (⋯ last, so its menu opens on screen).
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
            <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className={"btn !px-3 text-[15px] leading-tight sm:!px-[18px] sm:text-base " + (it.status === "draft" ? "btn-primary !bg-amber-600 hover:!bg-amber-500" : "btn-ghost")}
              onClick={() => setStatus("draft")}
              title="Mark this outline as still being worked on"
            >
              {it.status === "draft" ? "✎ In progress" : "Save as in progress"}
            </button>
            <button
              type="button"
              className={"btn !px-3 text-[15px] leading-tight sm:!px-[18px] sm:text-base " + (it.status === "ready" ? "btn-primary !bg-green-600 hover:!bg-green-500" : "btn-ghost")}
              onClick={() => setStatus("ready")}
              title="Mark this outline as ready to lead"
            >
              {it.status === "ready" ? "✓ Ready to go" : "Save as ready"}
            </button>
            </div>
            <div className="flex items-center gap-2">
            <PlanFileMenu itinerary={it} sections={sections} loadPast={loadPast} loadDeckCards={loadDeckCards} onApply={applyImport} />
            <Link href={`/itineraries/${id}/lead`} className="btn btn-primary flex-1 sm:flex-none">▶ Lead</Link>
            <div className="relative" ref={menuRef}>
              <button type="button" className="btn btn-ghost" aria-label="More actions" onClick={() => setMenuOpen((o) => !o)}>⋯</button>
              {menuOpen && (
                <div className="absolute right-0 mt-1 w-56 card p-1 z-50">
                  <button type="button" className="btn btn-ghost w-full justify-start" onClick={() => { setDupTime(""); setDupErr(null); setMenuOpen(false); }}>Copy to a separate plan…</button>
                  <button type="button" className="btn btn-ghost w-full justify-start" onClick={() => { setTemplateName(`${it.title} Template`); setMenuOpen(false); }}>Save as template…</button>
                  <Confirm label="Delete Sunday" confirmLabel="Delete Sunday" className="btn btn-ghost w-full justify-start text-red-400" onConfirm={deleteSunday} />
                </div>
              )}
            </div>
            </div>
          </div>
        }
      />

      {leaveTo && (
        <div className="safe-overlay fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <div className="card p-4 w-full max-w-md space-y-3 max-h-full overflow-y-auto">
            <h2>Mark this outline before you go?</h2>
            <p className="text-sm text-muted">Your edits are already saved. Pick a status so the home screen shows whether this Sunday is still in progress or ready to lead.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button type="button" className="btn btn-primary !bg-amber-600 hover:!bg-amber-500" onClick={async () => { await setStatus("draft"); const to = leaveTo; setLeaveTo(null); router.push(to); }}>✎ In progress, then leave</button>
              <button type="button" className="btn btn-primary !bg-green-600 hover:!bg-green-500" onClick={async () => { await setStatus("ready"); const to = leaveTo; setLeaveTo(null); router.push(to); }}>✓ Ready to go, then leave</button>
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-ghost" onClick={() => setLeaveTo(null)}>Stay here</button>
              <button type="button" className="btn btn-ghost" onClick={() => { const to = leaveTo; clearDirty(); setLeaveTo(null); router.push(to); }}>Leave without marking</button>
            </div>
          </div>
        </div>
      )}

      {dupTime !== null && (
        <div className="card p-4 space-y-2">
          <div className="font-semibold">Copy to a separate plan</div>
          <p className="text-sm text-muted">Copies every section, the lesson, passage, and verse onto a second plan for {it.scheduled_date ?? "the same date"}, for a service that needs changes of its own. Running this same plan twice? Add a service time below instead.</p>
          <label htmlFor="copy-service-time">Start time of the other service</label>
          <input id="copy-service-time" type="time" step={60} value={dupTime} autoFocus onChange={(e) => { setDupTime(e.target.value); setDupErr(null); }} onKeyDown={(e) => { if (e.key === "Enter") duplicateService(); }} />
          {dupErr && <div className="text-xs text-red-400">{dupErr}</div>}
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary" disabled={dupBusy} onClick={duplicateService}>{dupBusy ? "Duplicating…" : "Duplicate"}</button>
            <button type="button" className="btn btn-ghost" onClick={() => setDupTime(null)}>Cancel</button>
          </div>
        </div>
      )}

      {templateName !== null && (
        <div className="card p-4 space-y-2">
          <label>Template name</label>
          <input value={templateName} onChange={(e) => setTemplateName(e.target.value)} autoFocus />
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary" onClick={() => saveTemplate(templateName.trim() || `${it.title} Template`)}>Save</button>
            <button type="button" className="btn btn-ghost" onClick={() => setTemplateName(null)}>Cancel</button>
          </div>
        </div>
      )}

      {/* Details */}
      <div key={importRev} className="card p-4 space-y-3">
        <div>
          <label>Title</label>
          <input defaultValue={it.title} onBlur={(e) => { if (e.target.value !== it.title) patchItinerary({ title: e.target.value }); }} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label>Date</label>
            <DateInput value={it.scheduled_date ?? ""} onChange={(v) => { if ((v || null) !== it.scheduled_date) patchItinerary({ scheduled_date: v || null }); }} />
          </div>
          <div>
            <ServiceTimes value={it} onChange={saveTimes} />
            {timesErr && <div role="alert" className="text-xs text-red-400 mt-1">{timesErr}</div>}
          </div>
          <div>
            <label>Slot length (min)</label>
            <input type="number" inputMode="numeric" min={0} defaultValue={it.slot_minutes ?? ""} placeholder="60"
              onBlur={(e) => { const v = e.target.value ? parseInt(e.target.value, 10) : null; if (v !== it.slot_minutes) patchItinerary({ slot_minutes: v }); }} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label>Lesson title</label>
            <input defaultValue={it.lesson_title ?? ""} onBlur={(e) => { if ((e.target.value || null) !== it.lesson_title) patchItinerary({ lesson_title: e.target.value || null }); }} />
          </div>
          <div>
            <label>Bible passage</label>
            <input id="bible_passage" defaultValue={it.bible_passage ?? ""} onBlur={(e) => { if ((e.target.value || null) !== it.bible_passage) patchItinerary({ bible_passage: e.target.value || null }); }} />
          </div>
        </div>
      </div>

      {/* Sections */}
      <div ref={listRef} className="space-y-2">
        {sections.map((s, i) => (
          <div key={s.id}>
            {dragging && dragging.overIndex === i && <div className="h-0.5 bg-cream rounded mb-2" />}
            <SectionRow
              section={s}
              index={i}
              row={timeline[i]}
              expanded={expanded === s.id}
              dragging={dragging?.id === s.id}
              memoryVerse={it.memory_verse}
              onVerseChange={(v) => patchItinerary({ memory_verse: v })}
              biblePassage={it.bible_passage}
              onToggle={() => setExpanded((cur) => (cur === s.id ? null : s.id))}
              onPatch={(patch) => patchSection(s.id, patch)}
              onMove={(dir) => reorder(i, i + dir)}
              onDuplicate={() => duplicate(s)}
              onDelete={() => remove(s.id)}
              isFirst={i === 0}
              isLast={i === sections.length - 1}
              dragHandleProps={{ onPointerDown: startDrag(s.id) }}
            />
          </div>
        ))}
        {dragging && dragging.overIndex === sections.length && <div className="h-0.5 bg-cream rounded" />}
        {sections.length === 0 && <div className="card p-4 text-sm text-muted">No sections yet — add one below.</div>}
      </div>

      <SectionPalette onAdd={addSection} />

      <TimelineFooter times={times.length > 1 ? spansLabel(it, totalMinutes(sections)) : null} startTime={firstTime} slotMinutes={it.slot_minutes} sections={sections} />
    </div>
  );
}
