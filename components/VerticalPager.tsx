"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

// One native scroll surface. Only a gesture that *starts* at an edge
// can turn a page, so momentum can never carry a reader past the last line.
function atEdge(el: HTMLElement, direction: number) {
  return direction > 0
    ? el.scrollTop + el.clientHeight >= el.scrollHeight - 1
    : el.scrollTop <= 1;
}

export default function VerticalPager({ index, count, label, onChange, children }: {
  index: number;
  count: number;
  label: string;
  onChange: (index: number) => void;
  children: React.ReactNode;
}) {
  const pane = useRef<HTMLDivElement>(null);
  const previous = useRef(index);
  const touch = useRef<{ x: number; y: number; top: boolean; bottom: boolean } | null>(null);
  const wheel = useRef({ last: -Infinity, delta: 0, locked: false });

  useLayoutEffect(() => {
    const el = pane.current!;
    const direction = Math.sign(index - previous.current);
    previous.current = index;
    touch.current = null;
    el.scrollTop = 0;
    el.focus({ preventScroll: true });
    if (direction && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.animate([{ transform: `translateY(${direction * 48}px)`, opacity: 0.5 },
        { transform: "none", opacity: 1 }], { duration: 220, easing: "ease-out" });
    }
  }, [index]);

  useEffect(() => {
    const el = pane.current!;
    const turn = (direction: number) => {
      const next = index + direction;
      if (next >= 0 && next < count) onChange(next);
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const w = wheel.current;
      if (e.timeStamp - w.last > 180) {
        w.locked = false;
        w.delta = 0;
      }
      w.last = e.timeStamp;
      if (!atEdge(el, e.deltaY) || (e.target as Element).closest("textarea")) {
        w.locked = true;
        return;
      }
      e.preventDefault();
      if (w.locked) return;
      w.delta += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1);
      if (Math.abs(w.delta) >= 40) {
        w.locked = true;
        turn(Math.sign(w.delta));
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey ||
          (e.target as Element).closest("textarea,input,select,[contenteditable],dialog")) return;
      const direction = ["ArrowDown", "PageDown"].includes(e.key) ? 1 :
        ["ArrowUp", "PageUp"].includes(e.key) ? -1 : 0;
      if (!direction) return;
      e.preventDefault();
      if (!atEdge(el, direction)) {
        el.scrollTop += direction * (e.key.startsWith("Page") ? el.clientHeight * 0.85 : 48);
      } else if (!e.repeat) turn(direction);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    };
  }, [index, count, onChange]);

  return (
    <div ref={pane} role="region" aria-label={label} tabIndex={0}
      className="min-h-0 flex-1 overflow-y-auto overscroll-y-none rounded-[20px] focus-visible:outline-cream"
      style={{ touchAction: "pan-y pinch-zoom" }}
      onTouchStart={(e) => {
        const el = e.currentTarget;
        const t = e.touches[0];
        touch.current = e.touches.length !== 1 || (e.target as Element).closest("textarea,input,select") ? null :
          { x: t.clientX, y: t.clientY, top: atEdge(el, -1), bottom: atEdge(el, 1) };
      }}
      onTouchCancel={() => { touch.current = null; }}
      onTouchEnd={(e) => {
        const start = touch.current;
        touch.current = null;
        if (!start || e.touches.length || window.getSelection()?.toString()) return;
        const t = e.changedTouches[0];
        const dy = start.y - t.clientY;
        if (Math.abs(dy) < Math.max(52, Math.abs(t.clientX - start.x) * 1.4)) return;
        const next = index + Math.sign(dy);
        if ((dy > 0 ? start.bottom : start.top) && atEdge(e.currentTarget, dy) && next >= 0 && next < count) onChange(next);
      }}>
      <div key={index} className="card min-h-full p-4 break-words">{children}</div>
    </div>
  );
}
