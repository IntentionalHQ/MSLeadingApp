"use client";
import { useCallback, useEffect, useState } from "react";
import { checkSaved, saveForOffline, type SavedState } from "@/lib/offlineReady";
import { niceDate } from "@/lib/leader";

// "Is next Sunday saved for bad Wi-Fi?" with a button to save it now.
//   <OfflineReady />          a card, for Settings
//   <OfflineReady compact />  one status line with a Save button, for Today
// Shows nothing in compact mode when offline saving isn't possible here or
// nothing is planned.
export default function OfflineReady({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<SavedState | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    // The service worker may still be starting on a first visit.
    await navigator.serviceWorker?.ready.catch(() => {});
    setState(await checkSaved().catch(() => ({ kind: "error" }) as SavedState));
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const save = async () => {
    if (!state || (state.kind !== "partial" && state.kind !== "saved") || progress) return;
    setFailed(false);
    setProgress({ done: 0, total: state.plan.pages.length });
    const ok = await saveForOffline(state.plan, (done, total) => setProgress({ done, total }));
    setProgress(null);
    setFailed(!ok);
    refresh();
  };

  const time = (at: number) => new Date(at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });

  let line: string;
  let tone = "text-muted";
  if (!state) line = "Checking what's saved on this phone…";
  else if (progress) line = `Saving ${Math.min(progress.done + 1, progress.total)} of ${progress.total}… keep this screen open`;
  else if (state.kind === "unsupported") line = "This browser can't save the app for offline use. Add CHC Lead to your Home Screen and open it from there.";
  else if (state.kind === "none") line = "Nothing planned yet, so nothing to save.";
  else if (state.kind === "error") line = "Couldn't check: no connection. Check again when you're online.";
  else if (state.kind === "saved") { line = `Saved for offline ✓ (${time(state.at)})`; tone = "text-green-400"; }
  else { line = `Not saved for offline yet${state.missing < state.plan.pages.length ? ` (${state.missing} of ${state.plan.pages.length} screens missing)` : ""}.`; tone = "text-amber-300"; }

  const canSave = !!state && (state.kind === "partial" || state.kind === "saved");
  const button = canSave && (
    <button type="button" onClick={save} disabled={!!progress}
      className={"btn shrink-0 " + (state!.kind === "partial" ? "btn-primary" : "btn-ghost")}>
      {progress ? "Saving…" : state!.kind === "saved" ? "Save again" : "Save now"}
    </button>
  );

  if (compact) {
    if (!state || state.kind === "unsupported" || state.kind === "none") return null;
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-line2 bg-raised px-4 py-2 min-h-[52px]">
        <span role="status" className={"text-sm " + tone}>{line}</span>
        {button}
      </div>
    );
  }

  return (
    <section className="card p-4 space-y-3" aria-labelledby="offline-ready-h">
      <div>
        <h2 id="offline-ready-h">Ready for bad Wi-Fi</h2>
        <p className="text-xs text-muted mt-0.5">
          Saves the next Sunday on this phone (the plan, Verse Check, its games and cue cards) so it opens with no
          connection. Do it at home the night before. Saves again over the old copy any time.
        </p>
      </div>
      {(state?.kind === "saved" || state?.kind === "partial") && (
        <div className="text-sm">
          <div className="font-semibold break-words">{state.plan.title}</div>
          <div className="text-xs text-muted">{niceDate(state.plan.date)} · {state.plan.pages.length} screens: {state.plan.pages.map((p) => p.label).join(", ")}</div>
        </div>
      )}
      <p role="status" className={"text-sm " + tone}>{line}</p>
      {failed && <p role="alert" className="text-sm text-red-400">Some screens didn&apos;t finish loading. Check the connection and try again.</p>}
      {button && <div className="flex justify-end">{button}</div>}
    </section>
  );
}
