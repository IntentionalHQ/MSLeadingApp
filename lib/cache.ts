"use client";
// A tiny "show the last data at once, then refresh" cache for the tab pages.
//
// Every tab used to start empty ("Loading…") and wait for Supabase each time
// you came back to it. Pages now keep their lists in useCachedState: coming
// back to a tab (or opening the app cold) shows what it showed last time
// straight away, and the page's own load() quietly replaces it with fresh
// rows a moment later. Nothing else about how pages load or save changes.
//
// Values live in memory and in localStorage (so an installed app opens with
// data even before the network wakes up). AuthGate clears it all on sign-out.
//
// Safe to read localStorage while rendering: AuthGate renders nothing until
// it has checked the saved session on the client, so these pages are never
// part of the server render and can't cause a hydration mismatch.

import { useCallback, useState, type Dispatch, type SetStateAction } from "react";

const PREFIX = "msl-cache:";
// Bump when a cached shape changes so old phones don't read stale shapes.
const VERSION = 1;
const mem = new Map<string, unknown>();

const storageKey = (key: string) => `${PREFIX}${VERSION}:${key}`;

export function readCache<T>(key: string): T | undefined {
  if (mem.has(key)) return mem.get(key) as T;
  if (typeof window === "undefined") return undefined;
  try {
    const raw = localStorage.getItem(storageKey(key));
    if (raw === null) return undefined;
    const v = JSON.parse(raw) as T;
    mem.set(key, v);
    return v;
  } catch {
    return undefined;
  }
}

/** `phone` false: remember it only until the app is closed (prayer requests and the like). */
export function writeCache<T>(key: string, value: T, phone = true) {
  mem.set(key, value);
  if (!phone) return;
  if (typeof window === "undefined") return;
  try { localStorage.setItem(storageKey(key), JSON.stringify(value)); }
  catch { /* storage full or blocked: the in-memory copy still works */ }
}

/** Forget one thing. */
export function clearCacheKey(key: string) {
  mem.delete(key);
  try { localStorage.removeItem(storageKey(key)); } catch { /* ignore */ }
}

/** Forget everything (sign-out, or another person signing in on this phone). */
export function clearCache() {
  mem.clear();
  if (typeof window === "undefined") return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX)) localStorage.removeItem(k);
    }
  } catch { /* ignore */ }
  // The answers public/sw.js saved for offline belong to that person too.
  if ("caches" in window) (async () => {
    for (const name of await caches.keys()) {
      const c = await caches.open(name);
      for (const r of await c.keys()) if (new URL(r.url).hostname.endsWith(".supabase.co")) await c.delete(r);
    }
  })().catch(() => {});
}

/**
 * useState that remembers its value across visits under `key`.
 * Returns [value, setValue, fromCache]: fromCache is true when the first
 * render already had saved data (so the page can skip its "Loading…" state).
 */
export function useCachedState<T>(key: string, initial: T, phone = true): [T, Dispatch<SetStateAction<T>>, boolean] {
  const [fromCache] = useState(() => readCache<T>(key) !== undefined);
  const [value, setValue] = useState<T>(() => {
    const saved = readCache<T>(key);
    return saved === undefined ? initial : saved;
  });
  const set = useCallback<Dispatch<SetStateAction<T>>>((next) => {
    setValue((prev) => {
      const v = typeof next === "function" ? (next as (p: T) => T)(prev) : next;
      writeCache(key, v, phone);
      return v;
    });
  }, [key, phone]);
  return [value, set, fromCache];
}
