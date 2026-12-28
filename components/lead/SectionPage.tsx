"use client";
// One section of a Sunday as a page in Lead: its title and main button stay
// put at the top while the script, questions and notes scroll underneath.
import Link from "next/link";
import { useState } from "react";
import type { Itinerary, Section } from "@/lib/types";
import { SECTION_LABEL } from "@/lib/types";
import { gameLabel, gameRoutePath } from "@/lib/games";
import { isPracticeId } from "@/lib/practice";
import AutoTextarea from "@/components/AutoTextarea";
import SaveIndicator from "@/components/outline/SaveIndicator";
import type { SaveState } from "@/components/outline/useBlurSave";

type Action = { href: string; label: string; primary: boolean };

// The main thing to tap in a section (play the game, present the cards, open
// verse check), plus any smaller buttons that go with it.
function actionsFor(it: Itinerary, s: Section, plannedStart: number | null): { action: Action | null; extras: { href: string; label: string }[] } {
  const id = it.id;
  if (s.section_type === "memory_verse_check") {
    return { action: { href: `/itineraries/${id}/verse`, label: "✅ Open verse check", primary: true }, extras: [] };
  }
  if (s.section_type === "cue_cards") {
    if (!s.cue_deck_id) return { action: { href: `/itineraries/${id}/edit`, label: "🃏 No deck linked · pick one in the outline", primary: false }, extras: [] };
    // Cue cards count from when the plan has this section starting.
    const rest = `back=${encodeURIComponent(`/itineraries/${id}/lead`)}${plannedStart == null ? "" : `&since=${plannedStart}`}&plan=${s.duration_minutes ?? 0}`;
    return {
      action: { href: `/cards/${s.cue_deck_id}/present?${rest}`, label: "🃏 Present cards", primary: true },
      extras: [{ href: `/cards/${s.cue_deck_id}/present?view=outline&${rest}`, label: "📄 Review outline" }],
    };
  }
  if (s.section_type === "group_game") {
    if (!s.chosen_game || s.chosen_game === "pick_at_time") return { action: { href: `/itineraries/${id}/games`, label: "🎮 Choose a game", primary: true }, extras: [] };
    return {
      action: { href: gameRoutePath(id, s.chosen_game), label: `🎮 Play ${gameLabel(s.chosen_game)}`, primary: true },
      extras: isPracticeId(id) ? [] : [{ href: `/itineraries/${id}/games`, label: "Change game" }],
    };
  }
  if (s.section_type === "score_recording") {
    return { action: { href: `/itineraries/${id}/summary`, label: "📝 Record summary", primary: false }, extras: [] };
  }
  return { action: null, extras: [] };
}

export default function SectionPage({ it, section: s, plannedStart, bigIdea, saveState, onPatch }: {
  it: Itinerary;
  section: Section;
  plannedStart: number | null; // when the plan has it starting, while a service is on
  bigIdea: string;
  saveState: SaveState;
  onPatch: (sid: string, patch: Partial<Section>) => void;
}) {
  const [noteOpened, setNoteOpened] = useState(false);
  const { action, extras } = actionsFor(it, s, plannedStart);
  const noteOpen = !!s.notes || noteOpened;

  return (
    <article data-page-scroll data-section-page className="card h-full flex flex-col overflow-hidden">
      <div className="shrink-0 p-4 pb-3">
        <div className="text-xs uppercase text-muted">{SECTION_LABEL[s.section_type]} · {s.duration_minutes ?? 0} min</div>
        <h1 className="leading-tight break-words">{s.title || SECTION_LABEL[s.section_type]}</h1>
        {action && <Link href={action.href} className={`btn btn-lg w-full mt-3 text-center leading-tight ${action.primary ? "btn-primary" : "btn-ghost"}`}>{action.label}</Link>}
      </div>

      <div data-page-scroll data-section-body className="min-h-0 flex-1 overflow-y-auto overscroll-y-none px-4 pb-4 space-y-3 break-words">
        {extras.map((x) => <Link key={x.href} href={x.href} className="btn btn-ghost w-full">{x.label}</Link>)}

        {s.section_type === "memory_verse" && it.memory_verse && (
          <div className="p-3 rounded bg-ink border border-yellow-600">
            <div className="text-xs text-yellow-500">This week's verse</div>
            <div className="italic text-lg mt-1 whitespace-pre-line">{it.memory_verse}</div>
          </div>
        )}
        {s.section_type === "bible_reading" && it.bible_passage && (
          <div className="p-3 rounded bg-ink border border-cream">
            <div className="text-xs text-cream">Read together</div>
            <div className="text-lg font-semibold mt-1">{it.bible_passage}</div>
            {it.lesson_title && <div className="text-sm text-muted mt-1">Lesson: {it.lesson_title}</div>}
            {bigIdea && <div className="text-sm mt-2"><span className="text-muted">Big idea:</span> {bigIdea}</div>}
          </div>
        )}

        {s.instructions && <div><div className="text-xs text-muted">Instructions</div><div className="whitespace-pre-line">{s.instructions}</div></div>}

        {/* Devotional: the glance-down notes are the main thing on screen */}
        {s.section_type === "devotional" && s.notes && (
          <div className="p-3 rounded bg-ink border border-amber-600">
            <div className="text-xs text-amber-400">Glance notes</div>
            <div className="whitespace-pre-line mt-1 text-lg leading-relaxed">{s.notes}</div>
          </div>
        )}

        {/* Script and discussion: only when there's something there (add one in the outline) */}
        <Editable label="Say" value={s.script} saveState={saveState} className="p-3 rounded bg-ink border border-line2" textClass="italic"
          onSave={(v) => onPatch(s.id, { script: v })} />
        <Editable label="Discussion" value={s.discussion_questions} saveState={saveState}
          onSave={(v) => onPatch(s.id, { discussion_questions: v })} />

        {/* Notes: closed until asked for, so a stray tap can't pop the keyboard up mid-lesson */}
        {noteOpen ? (
          <div>
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Notes (visible here while leading)</span><SaveIndicator state={saveState} />
            </div>
            <AutoTextarea saveOnLeave rows={2} autoFocus={noteOpened && !s.notes} defaultValue={s.notes ?? ""}
              aria-label="Notes" placeholder="Anything to remember for this section this week…"
              onBlur={(e) => onPatch(s.id, { notes: e.target.value || null })} />
          </div>
        ) : (
          <button type="button" className="text-sm text-muted underline min-h-[44px]" onClick={() => setNoteOpened(true)}>+ Add a note</button>
        )}
      </div>
    </article>
  );
}

function Editable({ label, value, saveState, onSave, className = "", textClass = "" }: {
  label: string;
  value: string | null;
  saveState: SaveState;
  onSave: (v: string | null) => void;
  className?: string;
  textClass?: string;
}) {
  const [editing, setEditing] = useState(false);
  if (!value && !editing) return null;
  return (
    <div className={className}>
      <div className="flex items-center justify-between">
        <div className="text-xs text-muted">{label}</div>
        {editing
          ? <SaveIndicator state={saveState} />
          : <button type="button" className="text-xs text-muted underline min-h-[44px] -my-3 pl-4" onClick={() => setEditing(true)}>Edit</button>}
      </div>
      {editing ? (
        <div className="mt-1 space-y-2">
          <AutoTextarea saveOnLeave rows={4} aria-label={label} defaultValue={value ?? ""} onBlur={(e) => onSave(e.target.value || null)} />
          <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Done</button>
        </div>
      ) : (
        <div className={`${textClass} whitespace-pre-line mt-1`}>{value}</div>
      )}
    </div>
  );
}
