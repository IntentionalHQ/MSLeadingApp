"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { chromeFor } from "@/components/nav/routes";
import { useMe } from "@/lib/me";

// The five tabs along the bottom. Everything else lives inside one of them;
// Settings, question banks and Sign out are behind your initials at the top.

const icon = (d: React.ReactNode, active: boolean) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.8}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);

const TABS: { href: string; label: string; draw: React.ReactNode; match: (p: string) => boolean }[] = [
  { href: "/", label: "Today", match: (p) => p === "/",
    draw: <><path d="M3 11 12 4l9 7" /><path d="M5 10v10h14V10" /></> },
  { href: "/itineraries", label: "Sundays",
    match: (p) => ["/itineraries", "/summaries", "/cards", "/plans"].some((h) => p === h || p.startsWith(h + "/")),
    draw: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></> },
  { href: "/games", label: "Games", match: (p) => p === "/games" || p.startsWith("/games/"),
    draw: <><rect x="3" y="3" width="18" height="18" rx="5" /><path d="M8.5 8.5h.01M15.5 15.5h.01M12 12h.01" strokeWidth={3} /></> },
  { href: "/teams", label: "Teams", match: (p) => p === "/teams" || p.startsWith("/teams/"),
    draw: <><path d="M8 4h8v6a4 4 0 0 1-8 0z" /><path d="M8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 14v6M8 20h8" /></> },
  { href: "/chat", label: "Chat", match: (p) => p === "/chat",
    draw: <path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z" /> },
];

// On a phone, the keyboard pushes a bottom bar up over what you're typing.
// Hide the tabs while a text box has focus (touch screens only).
function useTyping(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    const isField = (el: Element | null) =>
      !!el && (el.tagName === "TEXTAREA" || el.tagName === "SELECT" || (el as HTMLElement).isContentEditable ||
        (el.tagName === "INPUT" && !["button", "checkbox", "radio", "range", "submit", "reset", "file", "color"].includes((el as HTMLInputElement).type)));
    const update = () => setTyping(isField(document.activeElement));
    const later = () => setTimeout(update, 0); // focus has not moved yet during focusout
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", later);
    return () => { document.removeEventListener("focusin", update); document.removeEventListener("focusout", later); };
  }, []);
  return typing;
}

export default function TabBar() {
  const pathname = usePathname() || "/";
  const { profile } = useMe();
  const typing = useTyping();
  const ref = useRef<HTMLElement>(null);

  const chrome = chromeFor(pathname);
  const show = profile.status !== "pending" && (chrome === "full" || chrome === "chat") && !typing;

  // Tell full-screen pages (Chat) how much room the bar takes: --tabbar-h.
  useEffect(() => {
    const root = document.documentElement;
    const el = ref.current;
    if (!show || !el) { root.style.setProperty("--tabbar-h", "0px"); return; }
    const set = () => root.style.setProperty("--tabbar-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => { ro.disconnect(); root.style.setProperty("--tabbar-h", "0px"); };
  }, [show]);

  if (!show) return null;

  return (
    <nav ref={ref} aria-label="Main" className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-bar"
      style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}>
      <div className="max-w-xl mx-auto grid grid-cols-5 px-2 pt-2">
        {TABS.map((t) => {
          const active = t.match(pathname);
          return (
            <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
              className={"flex flex-col items-center justify-center gap-1 min-h-[52px] rounded-2xl text-xs active:scale-95 transition-transform " +
                (active ? "text-cream font-semibold" : "text-tab-off font-medium hover:text-cream")}>
              {icon(t.draw, active)}
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
