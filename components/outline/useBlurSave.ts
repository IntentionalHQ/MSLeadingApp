"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export type SaveState = "idle" | "saving" | "saved" | "error";

/** Shared "Saved ✓" indicator state for a page. Call `track(promise)` around any write. */
export function useSaveState() {
  const [state, setState] = useState<SaveState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const track = useCallback(async <T,>(p: PromiseLike<{ error: unknown } | T>) => {
    setState("saving");
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    try {
      const r: any = await p;
      // Promise.all(...) of several writes answers with an array: look inside
      // it too (reorders used to show "Saved ✓" even when every write failed).
      const failed = Array.isArray(r) ? r.find((x) => x && x.error) : r;
      if (failed && failed.error) throw failed.error;
      setState("saved");
    } catch {
      setState("error"); // stays up until a save works: it used to fade like "Saved"
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 1800);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return { state, track };
}

/**
 * Runs batches of writes one batch at a time, in the order they were asked
 * for. Section reorders used to send each move's position updates in
 * parallel, so quick ↑↑↑ taps could land out of order and leave two sections
 * on one position (the order changed on reload).
 */
export function useSerialWrites() {
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  return useCallback(<T,>(batch: () => PromiseLike<T>): Promise<T> => {
    const run = chain.current.then(batch);
    chain.current = run.catch(() => {});
    return run;
  }, []);
}
