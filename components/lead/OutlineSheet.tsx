"use client";
// The whole plan at a glance. Tapping a step moves the group there; Next and
// swiping carry on from it.
import { useRef } from "react";
import { formatClock } from "@/lib/dates";
import type { TimelineRow } from "@/lib/schedule";
import { SECTION_LABEL } from "@/lib/types";

export default function OutlineSheet({ timeline, index, onPick, className = "btn btn-ghost" }: {
  timeline: TimelineRow[];
  index: number;
  onPick: (i: number) => void;
  className?: string;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const close = () => sheet.current?.close();
  const open = () => {
    sheet.current?.showModal();
    sheet.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "center" });
  };
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={open}><span aria-hidden className="max-[359px]:hidden">☰</span> Outline</button>
      <dialog ref={sheet} aria-label="Outline" onClick={(e) => { if (e.target === e.currentTarget) close(); }}
        className="!m-auto w-[calc(100%-2rem)] max-w-lg max-h-[85dvh] overflow-hidden rounded-[20px] border border-line2 bg-raised text-cream p-0 backdrop:bg-black/70">
        <div className="flex flex-col max-h-[85dvh]">
          <div className="flex items-center justify-between gap-2 p-3 pl-4 border-b border-line2">
            <div>
              <h2>Outline</h2>
              <p className="text-xs text-muted">Tap a step to go to it.</p>
            </div>
            <button type="button" className="btn btn-ghost" onClick={close}>Close</button>
          </div>
          <ol className="min-h-0 overflow-y-auto overscroll-contain">
            {timeline.map(({ section, startMin }, i) => {
              const here = i === index;
              return (
                <li key={section.id}>
                  <button type="button" aria-current={here ? "step" : undefined}
                    className={`w-full text-left flex items-center gap-3 px-4 py-3 min-h-[56px] border-b border-line2 ${here ? "bg-cream text-ink" : "hover:bg-hover"}`}
                    onClick={() => { close(); onPick(i); }}>
                    <span className={`w-6 shrink-0 text-center tabular-nums ${here ? "font-bold" : "text-muted"}`}>
                      {i < index ? <span aria-label="Done">✓</span> : i + 1}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className={`block break-words leading-tight ${here ? "font-bold" : i < index ? "text-muted" : "font-semibold"}`}>
                        {section.title || SECTION_LABEL[section.section_type]}
                      </span>
                      <span className={`text-xs ${here ? "text-muted-ink" : "text-muted"}`}>
                        {here && "You're here · "}{startMin != null && `${formatClock(startMin)} · `}{section.duration_minutes ?? 0} min
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </dialog>
    </>
  );
}
