"use client";
// First-run welcome on Today: what the four tabs are for, and a practice
// Sunday to try. Shown until dismissed; remembered on this phone.
import Link from "next/link";
import { useEffect, useState } from "react";
import { PRACTICE_START } from "@/lib/practice";

const KEY = "msl-welcome-done";

export default function WelcomeCard() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try { setShow(localStorage.getItem(KEY) !== "1"); } catch { /* storage blocked: skip it */ }
  }, []);
  const dismiss = () => {
    setShow(false);
    try { localStorage.setItem(KEY, "1"); } catch { /* ignore */ }
  };
  if (!show) return null;
  return (
    <section aria-labelledby="welcome-title" className="card p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <h2 id="welcome-title">Welcome to CHC Lead 👋</h2>
        <button type="button" onClick={dismiss} aria-label="Close the welcome"
          className="shrink-0 -mt-1 -mr-1 w-11 h-11 flex items-center justify-center text-muted hover:text-cream">✕</button>
      </div>
      <ul className="text-sm space-y-1.5">
        <li><b>Today</b>: this Sunday&apos;s plan. Tap <b>Lead</b> to run it, section by section.</li>
        <li><b>Plans</b>: every Sunday, cue cards, sermon series and past recaps.</li>
        <li><b>Tools</b>: check kids in, teams and points, games, prayer requests.</li>
        <li><b>Chat</b>: the leader team. Turn on notifications in Settings.</li>
      </ul>
      <p className="text-sm text-muted">New here? Run a pretend Sunday first: lead it, play a game, try verse check. Nothing is saved.</p>
      <div className="flex flex-wrap gap-2">
        <Link href={PRACTICE_START} onClick={dismiss} className="btn btn-primary">Try a practice Sunday</Link>
        <button type="button" onClick={dismiss} className="btn btn-ghost">Got it</button>
      </div>
    </section>
  );
}
