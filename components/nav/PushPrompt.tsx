"use client";
import { useEffect, useState } from "react";
import { enablePush, pushState, type PushState } from "@/lib/push";

// A card above the bottom tabs that invites a leader to turn on chat
// notifications on this device. It only offers; the phone's own "Allow?"
// question comes when they tap Turn on (iPhones only allow asking from a tap).
//
//   off            "Turn on" / "Not now"
//   needs-install  iPhone in Safari: how to add the app to the Home Screen
//                  first, since that's the only way iPhones allow notifications
//   anything else  nothing (already on, blocked, or not possible here)
//
// "Not now" hides it on this device for a week. Settings → Notifications and
// the bell in Chat still work any time.

const SNOOZE_KEY = "push-prompt-snooze-until";
const DAY = 24 * 60 * 60 * 1000;

const snoozed = () => Number(localStorage.getItem(SNOOZE_KEY) ?? 0) > Date.now();
const snooze = (days: number) => localStorage.setItem(SNOOZE_KEY, String(Date.now() + days * DAY));

export default function PushPrompt() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  // Wait a moment after the app opens so it doesn't jump at people, and
  // check again when they come back (say, after adding it to the Home Screen).
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== "visible" || snoozed()) return;
      pushState().then(setState).catch(() => {});
    };
    const t = setTimeout(check, 2500);
    document.addEventListener("visibilitychange", check);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", check); };
  }, []);

  // "All set" shows briefly, then the card goes.
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setState(null), 2500);
    return () => clearTimeout(t);
  }, [done]);

  if (!done && state !== "off" && state !== "needs-install") return null;
  if (!state) return null;

  async function turnOn() {
    setBusy(true);
    setError("");
    const out = await enablePush();
    setBusy(false);
    if (typeof out !== "string") { setError(out.error); return; }
    if (out === "on") setDone(true);
    else setState(out); // they said no to the phone's question: the card goes
  }

  function later(days: number) {
    snooze(days);
    setState(null);
  }

  return (
    <div role="dialog" aria-label="Chat notifications"
      className="fixed inset-x-0 z-50 px-3 pointer-events-none"
      style={{ bottom: "calc(var(--tabbar-h, 0px) + 0.75rem)" }}>
      <div className="max-w-xl mx-auto card p-4 shadow-2xl pointer-events-auto">
        {done ? (
          <p className="text-sm">🔔 You&apos;re all set. You&apos;ll get a notification when someone posts in chat.</p>
        ) : state === "needs-install" ? (
          <>
            <p className="font-semibold">Get chat notifications on this iPhone</p>
            <p className="text-sm text-muted mt-1">
              iPhones only send notifications to apps on the Home Screen. Tap <b>Share</b> (the square with the
              arrow), then <b>Add to Home Screen</b>. Open CHC Lead from there and turn notifications on.
            </p>
            <div className="flex justify-end mt-3">
              <button type="button" className="btn btn-ghost" onClick={() => later(14)}>Got it</button>
            </div>
          </>
        ) : (
          <>
            <p className="font-semibold">🔔 Turn on chat notifications?</p>
            <p className="text-sm text-muted mt-1">
              Get a notification on this device when someone posts in chat, with the unread count on the app icon.
            </p>
            {error && <p role="alert" className="text-sm text-red-400 mt-2">{error}</p>}
            <div className="flex justify-end gap-2 mt-3">
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => later(7)}>Not now</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={turnOn}>
                {busy ? "…" : "Turn on"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
