"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import ScoreBar from "@/components/ScoreBar";
import HouseMark from "@/components/nav/HouseMark";
import { chromeFor } from "@/components/nav/routes";
import { supabase } from "@/lib/supabase";
import { useMe, displayName } from "@/lib/me";

// Admins see a red dot on their initials while account requests are waiting.
function usePendingCount(): number {
  const { profile } = useMe();
  const pathname = usePathname();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (profile.role !== "admin") return;
    const count = () => supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pending")
      .then(({ count }) => setN(count ?? 0));
    count();
    window.addEventListener("accounts-changed", count);
    return () => window.removeEventListener("accounts-changed", count);
  }, [profile.role, pathname]);
  return n;
}

function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function Brand({ href }: { href: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 min-h-[44px] text-cream" aria-label="CHC Lead home">
      <HouseMark size={34} />
      <span className="text-[17px] font-semibold tracking-[3px]">LEAD</span>
    </Link>
  );
}

const bar = "sticky top-0 z-40 -mx-4 px-4 mb-4 bg-ink/95 backdrop-blur";
const safeTop = { paddingTop: "max(0.75rem, env(safe-area-inset-top))" };

export default function TopNav() {
  const pathname = usePathname() || "/";
  const pending = usePendingCount();
  const { profile } = useMe();

  // The service worker (offline support) used to be registered by the score
  // bar; it lives here now so every screen registers it.
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  // Requested, not yet approved: Plans only, plus a way out.
  if (profile.status === "pending") {
    return (
      <div className={bar + " pb-3 space-y-2"} style={safeTop}>
        <div className="flex items-center justify-between gap-2">
          <Brand href="/plans" />
          <button type="button" onClick={() => supabase.auth.signOut()} className="btn btn-ghost text-sm">
            Sign out
          </button>
        </div>
        <p className="text-sm text-muted rounded-2xl border border-line2 bg-raised px-4 py-3">
          You can view plans now. Chat, the calendar and editing open up once Kennen approves your account.
        </p>
      </div>
    );
  }

  const chrome = chromeFor(pathname);
  if (chrome === "bare" || chrome === "chat") return null;

  // Leading and games: give the screen to the group. Keep a way home and the
  // live scores (with + and −), nothing else.
  if (chrome === "focus") {
    return (
      <div className={bar + " pb-2 border-b border-line"} style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}>
        <div className="flex items-center justify-between gap-2">
          <Link href="/" aria-label="CHC Lead home" className="flex items-center justify-center w-11 h-11 -ml-1 text-cream">
            <HouseMark size={28} />
          </Link>
          <ScoreBar />
        </div>
      </div>
    );
  }

  const name = displayName(profile);
  const onSettings = pathname.startsWith("/settings") || pathname.startsWith("/admin");
  return (
    <div className={bar + " pb-2"} style={safeTop}>
      <div className="flex items-center justify-between gap-2">
        <Brand href="/" />
        <Link href="/settings" aria-label={`Settings and account for ${name}` + (pending > 0 ? `, ${pending} account requests waiting` : "")}
          className={"relative flex items-center justify-center w-11 h-11 rounded-full border text-sm font-semibold active:scale-95 transition-transform " +
            (onSettings ? "bg-cream text-ink border-cream" : "bg-raised2 text-cream border-line3")}>
          {initials(name)}
          {pending > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[11px] leading-[18px] text-center" aria-hidden>
              {pending}
            </span>
          )}
        </Link>
      </div>
    </div>
  );
}
