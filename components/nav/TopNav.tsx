"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import ScoreBar from "@/components/ScoreBar";
import PracticeBanner from "@/components/nav/PracticeBanner";
import HouseMark from "@/components/nav/HouseMark";
import { chromeFor } from "@/components/nav/routes";
import { supabase } from "@/lib/supabase";
import { useMe, displayName } from "@/lib/me";
import Avatar, { initials } from "@/components/Avatar";

// Admins see a red dot on their initials while account requests are waiting.
function usePendingCount(): number {
  const { profile } = useMe();
  const pathname = usePathname();
  const [n, setN] = useState(pendingSeen.n);
  useEffect(() => {
    if (profile.role !== "admin") return;
    const count = () => {
      pendingSeen.at = Date.now();
      return supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pending")
        .then(({ count }) => { pendingSeen.n = count ?? 0; setN(pendingSeen.n); });
    };
    // Re-count on page changes, but at most once a minute: this used to run
    // a query on every tab switch. Approving or refusing someone (the
    // "accounts-changed" event) and coming back to the app re-count at once.
    if (Date.now() - pendingSeen.at > PENDING_RECHECK_MS) count();
    const onVisible = () => { if (document.visibilityState === "visible") count(); };
    window.addEventListener("accounts-changed", count);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("accounts-changed", count);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [profile.role, pathname]);
  return n;
}
const PENDING_RECHECK_MS = 60_000;
const pendingSeen = { n: 0, at: 0 }; // last count, kept across page changes

// Open every page at its top. Next only scrolls up when the new page's first
// row is off the screen, and it doesn't know about the sticky header: leave a
// page scrolled down by less than the header's height and the next page opened
// with its tabs or title tucked under the header. Going back or forward keeps
// the browser's own remembered place, and #links keep their target.
function useOpenAtTop(pathname: string) {
  const shown = useRef(pathname);
  const popped = useRef<string | null>(null); // where a back/forward is heading
  useEffect(() => {
    const onPop = () => { popped.current = window.location.pathname; };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useLayoutEffect(() => {
    if (shown.current === pathname) return; // first load: a refresh keeps its place
    shown.current = pathname;
    const back = popped.current === pathname;
    popped.current = null;
    if (!back && !window.location.hash) window.scrollTo(0, 0);
  }, [pathname]);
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
const safeTop = { paddingTop: "calc(0.75rem + env(safe-area-inset-top))" };

export default function TopNav() {
  const pathname = usePathname() || "/";
  useOpenAtTop(pathname);
  const pending = usePendingCount();
  const header = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = header.current;
    if (!el) return;
    // Focus, anchors and route scrolls must clear wrapped scores and banners.
    const root = document.documentElement;
    const measure = () => root.style.setProperty("--nav-height", el.offsetHeight + "px");
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el, { box: "border-box" }); // the status-bar inset is padding, and can arrive late
    return () => {
      observer.disconnect();
      root.style.removeProperty("--nav-height");
    };
  }, [pathname]);
  const { profile } = useMe();

  // The service worker (offline support) used to be registered by the score
  // bar; it lives here now so every screen registers it.
  // Not under `npm run dev`: there the built files keep their names between
  // edits, so the worker's cache-first copy kept serving old code and changes
  // didn't show up. A worker left over from an earlier dev run is removed.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") {
      navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
      return;
    }
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  // Requested, not yet approved: Plans only, plus a way out.
  if (profile.status === "pending") {
    return (
      <div ref={header} className={bar + " pb-3 space-y-2"} style={safeTop}>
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
      <div ref={header} className={bar + " pb-2 border-b border-line"} style={{ paddingTop: "calc(0.5rem + env(safe-area-inset-top))" }}>
        {/* flex-wrap: on phones under ~385 px wide the scores drop to their own row */}
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <Link href="/" aria-label="CHC Lead home" className="flex items-center justify-center w-11 h-11 text-cream">
            <HouseMark size={28} />
          </Link>
          <ScoreBar />
        </div>
        <PracticeBanner />
      </div>
    );
  }

  const name = displayName(profile);
  const onSettings = pathname.startsWith("/settings") || pathname.startsWith("/admin");
  return (
    <div ref={header} className={bar + " pb-2"} style={safeTop}>
      <div className="flex items-center justify-between gap-2">
        <Brand href="/" />
        <Link href="/settings" aria-label={`Settings and account for ${name}` + (pending > 0 ? `, ${pending} account requests waiting` : "")}
          className={"relative flex items-center justify-center w-11 h-11 rounded-full border text-sm font-semibold active:scale-95 transition-transform " +
            (onSettings ? "bg-cream text-ink border-cream" : "bg-raised2 text-cream border-line3")}>
          {profile.avatar_path
            ? <Avatar name={name} path={profile.avatar_path} size={onSettings ? 38 : 42} />
            : initials(name)}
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
