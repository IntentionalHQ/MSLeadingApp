"use client";
// Sideways pages for Lead. The page follows the finger: swipe left for the
// next section, right for the one before. Up and down only ever scrolls.
//
// The parent owns `index`; this asks for a turn with onTurn. A short, slow or
// diagonal drag springs back, and pulling past either end only stretches: the
// last section is finished with its button, never by a swipe.
import { useEffect, useLayoutEffect, useRef } from "react";

const GAP = 12;        // px between pages
const SLOP = 10;       // px before a drag counts as anything
const FLICK = 0.35;    // px per ms at release
const FLICK_MIN = 36;  // px a flick must still travel
const SLIDE_MS = 240;

type Drag = {
  id: number; x: number; y: number;
  lockX: number | null;       // where it became a sideways drag
  base: number;               // where the pages were then (they may still have been sliding)
  dx: number;
  trail: { t: number; x: number }[];
};

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const TYPING = "textarea,input,select,[contenteditable]";

export default function SwipePager({ index, count, label, onTurn, pageKey, renderPage }: {
  index: number;
  count: number;
  label: string;
  onTurn: (direction: 1 | -1) => void;
  pageKey: (i: number) => string;
  renderPage: (i: number) => React.ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const slide = useRef<Animation | null>(null);
  const shown = useRef(index);
  const dragged = useRef(false); // the last touch was a swipe: its tap doesn't count

  const step = () => root.current!.clientWidth + GAP;
  const offset = () => new DOMMatrixReadOnly(getComputedStyle(track.current!).transform).m41;
  const place = (x: number) => { track.current!.style.transform = x ? `translate3d(${x}px,0,0)` : ""; };

  const settle = (from: number, fade = false) => {
    slide.current?.cancel();
    place(0);
    if (!from || calm()) return;
    slide.current = track.current!.animate(
      [{ transform: `translate3d(${from}px,0,0)`, ...(fade && { opacity: 0.4 }) }, { transform: "none", ...(fade && { opacity: 1 }) }],
      { duration: SLIDE_MS, easing: "cubic-bezier(.2,.8,.3,1)" });
  };

  // The section changed (a swipe, Next, Back, or the outline). A neighbour
  // slides on from wherever the finger left it; a jump just nudges in.
  useLayoutEffect(() => {
    const by = index - shown.current;
    shown.current = index;
    if (!by) return;
    const dir = Math.sign(by);
    if (Math.abs(by) === 1) settle(Math.max(-step(), Math.min(step(), offset() + dir * step())));
    else settle(dir * 48, true);
    // Pages off screen go back to their top, ready for next time.
    root.current!.querySelectorAll<HTMLElement>("[inert] [data-page-scroll], [inert][data-page-scroll]").forEach((el) => { el.scrollTop = 0; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  const turn = (dir: 1 | -1) => {
    if (index + dir < 0 || index + dir >= count) return false;
    onTurn(dir);
    return true;
  };
  const turnRef = useRef(turn);
  turnRef.current = turn;

  useEffect(() => {
    const el = root.current!;
    // Trackpads: one page per sideways push.
    let last = -Infinity, sum = 0, spent = false;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      if (e.timeStamp - last > 180) { sum = 0; spent = false; }
      last = e.timeStamp;
      if (spent) return;
      sum += e.deltaX;
      if (Math.abs(sum) >= 60) { spent = true; turnRef.current(sum > 0 ? 1 : -1); }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey ||
          (e.target as Element).closest?.(TYPING) || document.querySelector("dialog[open],[role=dialog]")) return;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        if (!e.repeat) turnRef.current(e.key === "ArrowRight" ? 1 : -1);
        return;
      }
      const down = ["ArrowDown", "PageDown"].includes(e.key) ? 1 : ["ArrowUp", "PageUp"].includes(e.key) ? -1 : 0;
      if (!down) return;
      const pane = [...el.querySelectorAll<HTMLElement>("[data-page]:not([inert]) [data-page-scroll]")]
        .find((p) => p.scrollHeight > p.clientHeight + 1);
      if (!pane) return;
      e.preventDefault();
      pane.scrollTop += down * (e.key.startsWith("Page") ? pane.clientHeight * 0.85 : 48);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => { el.removeEventListener("wheel", onWheel); window.removeEventListener("keydown", onKey); };
  }, []);

  const letGo = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.lockX != null) settle(offset());
  };

  return (
    <div ref={root} role="region" aria-label={label} data-lead-pager className="relative min-h-0 flex-1 overflow-clip rounded-[20px]"
      onPointerDown={(e) => {
        dragged.current = false;
        if (!e.isPrimary) { letGo(); return; } // a second finger: a pinch, not a swipe
        const target = e.target as Element;
        // Mice click and select text; a focused text box keeps its own drags.
        if (e.pointerType === "mouse" || (window.visualViewport?.scale ?? 1) > 1.01 ||
            (target.closest(TYPING) && target.closest(TYPING) === document.activeElement)) return;
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, lockX: null, base: 0, dx: 0, trail: [] };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || e.pointerId !== d.id) return;
        if (d.lockX === null) {
          const ax = Math.abs(e.clientX - d.x), ay = Math.abs(e.clientY - d.y);
          if (Math.max(ax, ay) < SLOP) return;
          if (ax < ay * 1.3) { drag.current = null; return; } // reading, not turning
          d.lockX = e.clientX;
          d.base = offset();
          slide.current?.cancel();
          dragged.current = true;
        }
        d.dx = e.clientX - d.lockX;
        d.trail = [...d.trail.filter((p) => e.timeStamp - p.t < 100), { t: e.timeStamp, x: e.clientX }];
        const end = index + (d.dx < 0 ? 1 : -1);
        place(d.base + (end < 0 || end >= count ? d.dx * 0.25 : d.dx));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (!d || e.pointerId !== d.id) return;
        if (d.lockX === null) { drag.current = null; return; }
        const first = d.trail[0];
        const speed = first && e.timeStamp > first.t ? (e.clientX - first.x) / (e.timeStamp - first.t) : 0;
        const far = Math.abs(d.dx), way = Math.sign(d.dx);
        const flicked = speed * way >= FLICK && far >= FLICK_MIN;
        const pulledBack = speed * way <= -FLICK;
        const carried = far >= Math.min(120, step() * 0.3) && !pulledBack;
        const level = Math.abs(e.clientX - d.x) >= Math.abs(e.clientY - d.y) * 1.3;
        if (level && (flicked || carried) && turn(way < 0 ? 1 : -1)) drag.current = null;
        else letGo();
      }}
      onPointerCancel={letGo}
      onClickCapture={(e) => { if (dragged.current) { dragged.current = false; e.preventDefault(); e.stopPropagation(); } }}>
      <div ref={track} className="absolute inset-0">
        {[index - 1, index, index + 1].filter((i) => i >= 0 && i < count).map((i) => (
          <div key={pageKey(i)} data-page inert={i !== index} className="absolute inset-y-0 w-full"
            style={{ left: `calc(${i - index} * (100% + ${GAP}px))` }}>
            {renderPage(i)}
          </div>
        ))}
      </div>
    </div>
  );
}
