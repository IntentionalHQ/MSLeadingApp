"use client";
// Going Back should land where you were. The phone does that by itself on
// pages that draw at once, but the editors load their content first: the page
// is still short at that moment, so Back always landed at the top.
import { useLayoutEffect } from "react";

const places = new Map<string, number>();
let goingTo: { path: string; y: number; at: number } | null = null;

if (typeof window !== "undefined") {
  window.addEventListener("scroll", () => places.set(location.pathname, window.scrollY), { passive: true });
  window.addEventListener("popstate", () => {
    goingTo = { path: location.pathname, y: places.get(location.pathname) ?? 0, at: Date.now() };
  });
}

/** Call with `ready` true once the page's content is on screen. */
export function useBackPlace(ready: boolean) {
  useLayoutEffect(() => {
    const to = goingTo;
    if (!ready || !to || to.path !== location.pathname) return;
    goingTo = null;
    // Too late, or they've already started scrolling: leave the page alone.
    if (Date.now() - to.at < 10_000 && window.scrollY < 40) window.scrollTo(0, to.y);
  }, [ready]);
}
