"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export type SaveState = "idle" | "saving" | "saved" | "error";

/** Shared "Saved ✓" indicator state for a page. Call `track(promise)` around any write. */
export function useSaveState() {
  const [state, setState] = useState<SaveState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const track = useCallback(async <T,>(p: PromiseLike<{ error: unknown } | T>) => {
    setState("saving");
    try {
      const r: any = await p;
      // Promise.all(...) of several writes answers with an array: look inside
      // it too (reorders used to show "Saved ✓" even when every write failed).
      const failed = Array.isArray(r) ? r.find((x) => x && x.error) : r;
      if (failed && failed.error) throw failed.error;
      setState("saved");
    } catch {
      setState("error");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 1800);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return { state, track };
}
