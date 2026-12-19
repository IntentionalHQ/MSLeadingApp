"use client";
// Phone notifications for chat ("web push"). Turning them on asks the
// phone's permission, gets a push address from the phone's browser, and
// saves it (v26 save_push_subscription). The server then sends to that
// address whenever a new chat message arrives (app/api/push/chat).
//
// iPhone: push only works once the app is on the Home Screen
// (Share → Add to Home Screen) and opened from there, iOS 16.4 or newer.
import { useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { callApi } from "@/lib/me";

export type PushState =
  | "unsupported"   // this browser can't do push at all
  | "not-set-up"    // the app was built without its VAPID public key (SETUP.md)
  | "needs-install" // iPhone/iPad in Safari: add to Home Screen first
  | "denied"        // they said no; only the phone's settings can undo it
  | "off"
  | "on";

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

function supported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js").catch(() => {});
  return navigator.serviceWorker.ready;
}

export async function pushState(): Promise<PushState> {
  if (typeof window === "undefined") return "unsupported";
  if (isIos() && !isInstalled()) return "needs-install";
  if (!supported()) return "unsupported";
  if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) return "not-set-up";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

// A subscription made with a different VAPID public key (the keys were
// changed) can never receive our pushes: the push service refuses them.
function sameKey(sub: PushSubscription): boolean {
  const have = sub.options?.applicationServerKey;
  if (!have) return true; // the browser doesn't say: assume it's fine
  const want = keyBytes(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!);
  const a = new Uint8Array(have);
  return a.length === want.length && a.every((b, i) => b === want[i]);
}

async function subscribe(reg: ServiceWorkerRegistration): Promise<PushSubscription> {
  const old = await reg.pushManager.getSubscription();
  if (old && sameKey(old)) return old;
  if (old) await old.unsubscribe().catch(() => {});
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!),
  });
}

function save(sub: PushSubscription) {
  const json = sub.toJSON();
  return supabase.rpc("save_push_subscription", {
    p_endpoint: sub.endpoint,
    p_p256dh: json.keys?.p256dh ?? "",
    p_auth: json.keys?.auth ?? "",
    p_user_agent: navigator.userAgent,
  });
}

/** Turn notifications on for this device. Returns the new state, or an error message. */
export async function enablePush(): Promise<PushState | { error: string }> {
  const state = await pushState();
  if (state !== "off" && state !== "on") return state;
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  try {
    const sub = await subscribe(await registration());
    const { error } = await save(sub);
    if (error) return { error: "Couldn't save. Check your connection and try again." };
    return "on";
  } catch {
    return { error: "This browser wouldn't turn on notifications." };
  }
}

/**
 * Keeps the server's copy of this device's push address current. The
 * address can change or expire (iPhones do this), the keys may have been
 * changed, or someone else may have signed in on this phone, and the server
 * only notifies addresses it has, under the right account. Does nothing
 * unless notifications were already turned on here.
 */
export async function syncPush(): Promise<void> {
  if (!supported() || !process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) return;
  if (Notification.permission !== "granted") return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || !(await reg.pushManager.getSubscription())) return; // never turned on here
    await save(await subscribe(reg));
  } catch { /* try again next time */ }
}

/** Runs syncPush for the signed-in account when the app opens, and again every few hours it's used. */
export function usePushSync(userId: string | null) {
  useEffect(() => {
    if (!userId) return;
    let last = 0;
    const run = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 6 * 60 * 60 * 1000) return;
      last = Date.now();
      syncPush();
    };
    run();
    document.addEventListener("visibilitychange", run);
    return () => document.removeEventListener("visibilitychange", run);
  }, [userId]);
}

export type PushCheck = { ok: boolean; label: string; detail?: string };

/** Settings' "Send a test": checks the setup and sends one notification to this device. */
export async function testPush(): Promise<{ ok: boolean; checks: PushCheck[] } | { error: string }> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return { error: "Notifications aren't on for this device." };
  await save(sub); // make sure the server has it before checking
  const out = await callApi<{ ok: boolean; checks: PushCheck[] }>("/api/push/test", { endpoint: sub.endpoint });
  if (out.error) return { error: out.error };
  return { ok: out.ok, checks: out.checks ?? [] };
}

/** Turn notifications off for this device. */
export async function disablePush(): Promise<PushState> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await supabase.rpc("remove_push_subscription", { p_endpoint: sub.endpoint });
    await sub.unsubscribe().catch(() => {});
  }
  return "off";
}
