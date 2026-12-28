"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { chromeFor } from "@/components/nav/routes";

// A small message at the bottom of the screen with an Undo button, for about
// five seconds: "Bears +5 · Undo", "Maya said the verse · Undo".
//
//   showToast("Maya said the verse", { undo: () => untick(maya) });
//
// Undo should make a matching opposite change (a minus score entry, the
// verse tick removed), not rewrite history. One toast at a time: a new one
// replaces the last.
//
// It mounts itself into <body> the first time it's used, so no screen or
// layout has to include it, and it sits above every bar and sheet (z-[80]).

type Undo = () => unknown | Promise<unknown>;
type Toast = { id: number; message: string; undo?: Undo; undoLabel: string; ms: number; lift: boolean };

const SHOW_MS = 5000;
let current: Toast | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showToast(message: string, opts: { undo?: Undo; undoLabel?: string; ms?: number } = {}) {
  if (typeof window === "undefined") return;
  mount();
  // Lead, Verse Check and the games have no tabs but their own bar along the
  // bottom (Prev / Play / Next): sit above it, not on it. (This host is its
  // own React root, outside the router, so it reads the address directly.)
  const lift = chromeFor(window.location.pathname) === "focus";
  current = { id: nextId++, message, undo: opts.undo, undoLabel: opts.undoLabel ?? "Undo", ms: opts.ms ?? SHOW_MS, lift };
  emit();
}

export function hideToast() {
  current = null;
  emit();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

const HOST_ID = "toast-host";
function mount() {
  if (document.getElementById(HOST_ID)) return;
  const el = document.createElement("div");
  el.id = HOST_ID;
  document.body.appendChild(el);
  createRoot(el).render(<ToastHost />);
}

function ToastHost() {
  const toast = useSyncExternalStore(subscribe, () => current, () => null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBusy(false);
    if (!toast) return;
    const t = setTimeout(() => { if (current?.id === toast.id) hideToast(); }, toast.ms);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast) return null;

  const undo = async () => {
    if (!toast.undo || busy) return;
    setBusy(true);
    try { await toast.undo(); } finally { if (current?.id === toast.id) hideToast(); }
  };

  return (
    // Above the bottom tabs when they show (--tabbar-h), above a focus screen's
    // own bottom bar, else above the home bar.
    <div className="fixed inset-x-0 z-[80] px-3 pointer-events-none"
      style={{ bottom: toast.lift
        ? "calc(6.5rem + env(safe-area-inset-bottom, 0px))"
        : "max(calc(var(--tabbar-h, 0px) + 0.75rem), calc(env(safe-area-inset-bottom, 0px) + 0.75rem))" }}>
      <div role="status" aria-live="polite"
        className="max-w-md mx-auto flex items-center gap-3 rounded-2xl border border-line3 bg-raised2 pl-4 pr-1.5 py-1.5 shadow-2xl pointer-events-auto">
        <span className="flex-1 min-w-0 text-sm text-cream break-words py-2">{toast.message}</span>
        {toast.undo && (
          <button type="button" onClick={undo} disabled={busy}
            className="shrink-0 min-h-[44px] px-4 rounded-xl text-sm font-semibold text-cream underline underline-offset-4 hover:bg-hover disabled:opacity-40">
            {toast.undoLabel}
          </button>
        )}
        <button type="button" onClick={hideToast} aria-label="Dismiss"
          className="shrink-0 w-11 h-11 rounded-xl text-muted hover:text-cream hover:bg-hover">✕</button>
      </div>
    </div>
  );
}
