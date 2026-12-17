"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import ScoreBar from "@/components/ScoreBar";
import { supabase } from "@/lib/supabase";
import { useMe } from "@/lib/me";

const PILLS = [
  { href: "/itineraries", icon: "📅", label: "Sundays" },
  { href: "/cards", icon: "🃏", label: "Cards" },
  { href: "/games", icon: "🎮", label: "Games" },
  { href: "/teams", icon: "🏆", label: "Teams" },
  { href: "/summaries", icon: "📜", label: "History" },
  { href: "/chat", icon: "💬", label: "Chat" },
  { href: "/settings", icon: "⚙️", label: "Settings" },
];

// Admins see a red dot on Settings while account requests are waiting.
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

export default function TopNav() {
  const pathname = usePathname() || "/";
  const pending = usePendingCount();
  const me = useMe();
  const { profile } = me;

  // Requested, not yet approved: Plans only, plus a way out.
  if (profile.status === "pending") {
    return (
      <div className="sticky top-0 z-40 -mx-4 px-4 pt-3 pb-2 mb-4 bg-[#0b1220]/95 backdrop-blur border-b border-[#1f2a44] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Link href="/plans" className="text-sm sm:text-lg font-bold shrink-0">MS Leading</Link>
          <button type="button" onClick={() => supabase.auth.signOut()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-[#2a3654] bg-[#121a2b] text-sm font-semibold active:scale-95">
            🚪 Sign out
          </button>
        </div>
        <p className="text-xs text-[#9fb0d3] rounded-lg border border-[#2a3654] bg-[#121a2b] px-3 py-2">
          You can view plans now. Chat, the calendar and editing open up once Kennen approves your account.
        </p>
      </div>
    );
  }

  // Give the leader's screen and any game in progress maximum room: hide the
  // nav pills there, keep only the app name and the live scores.
  const minimal =
    pathname.includes("/lead") || pathname.includes("/games/") || pathname.includes("/baseball");

  // The cue card presenter and the chat are full-screen: no chrome at all,
  // and unmounting ScoreBar here also stops its 2s score poll.
  if (pathname.endsWith("/present") || (pathname === "/chat" && me.session)) return null;

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(href + "/") || (href === "/settings" && pathname.startsWith("/admin"));

  const pill = (active: boolean) =>
    "relative inline-flex items-center gap-1.5 px-1.5 sm:px-3.5 py-2 rounded-full border text-[#e6ecf5] active:scale-95 transition-transform " +
    (active ? "border-blue-500 bg-[#1a2540]" : "border-[#2a3654] bg-[#121a2b]");

  return (
    <div className="sticky top-0 z-40 -mx-4 px-4 pt-3 pb-2 mb-4 bg-[#0b1220]/95 backdrop-blur border-b border-[#1f2a44]">
      <div className="flex items-center justify-between gap-2">
        <Link href="/" className="text-sm sm:text-lg font-bold shrink-0">MS Leading</Link>
        {!minimal && (
          <nav className="flex items-center gap-1 sm:gap-2 text-sm font-semibold">
            {PILLS.map((p) => (
              <Link key={p.href} href={p.href} className={pill(isActive(p.href))} aria-label={p.label}>
                <span className="text-base leading-none" aria-hidden>{p.icon}</span>
                <span className="hidden md:inline">{p.label}</span>
                {p.href === "/settings" && pending > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[11px] leading-[18px] text-center"
                    aria-label={`${pending} waiting`}>{pending}</span>
                )}
              </Link>
            ))}
          </nav>
        )}
      </div>
      <ScoreBar />
    </div>
  );
}
