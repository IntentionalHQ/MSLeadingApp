"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { chromeFor } from "@/components/nav/routes";
import { useMe } from "@/lib/me";
import { useUnread } from "@/lib/chat";
import { usePushSync } from "@/lib/push";
import PushPrompt from "@/components/nav/PushPrompt";
import LeadingStrip from "@/components/nav/LeadingStrip";

// The four tabs along the bottom. Everything else lives inside one of them;
// Settings, question banks and Sign out are behind your initials at the top.

const icon = (d: React.ReactNode, active: boolean) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.8}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);

const under = (p: string, roots: string[]) => roots.some((h) => p === h || p.startsWith(h + "/"));

const TABS: { href: string; label: string; draw: React.ReactNode; match: (p: string) => boolean }[] = [
  // Today: this Sunday and the calendar.
  { href: "/", label: "Today", match: (p) => p === "/" || under(p, ["/events"]),
    draw: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></> },
  // Plans: the list of Sundays, History and Cards.
  { href: "/itineraries", label: "Plans", match: (p) => under(p, ["/itineraries", "/summaries", "/cards", "/plans", "/sermons"]),
    draw: <><rect x="5" y="4" width="14" height="17" rx="2.5" /><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3" /></> },
  // Tools: Games, Teams (and each kid's page) and Prayer.
  { href: "/games", label: "Tools", match: (p) => under(p, ["/games", "/teams", "/kids", "/prayer"]),
    draw: <><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></> },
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
  const { profile, session, can } = useMe();
  // Unread chat messages for THIS account (v27), shown on the Chat tab and
  // the app icon. Also keeps this device's notification sign-up current.
  const me = session && profile.status === "approved" ? profile.id : null;
  const unread = useUnread(me);
  usePushSync(me);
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
    // border-box: iPhones report the home-bar inset late, which changes only the
    // padding. The default box ignores padding, so Chat kept a height that was
    // too short and its message box sat under the tabs.
    ro.observe(el, { box: "border-box" });
    return () => { ro.disconnect(); root.style.setProperty("--tabbar-h", "0px"); };
  }, [show]);

  if (!show) return null;

  return (
    <>
    {/* Invite to turn on chat notifications (not in Chat, which has its own bell over the message box). */}
    {me && pathname !== "/chat" && <PushPrompt />}
    <nav ref={ref} aria-label="Main" className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-bar"
      style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}>
      {/* "Leading: … ›" while a Sunday is being led. Inside the bar so
          --tabbar-h counts it and Chat leaves room for it. */}
      <LeadingStrip />
      <div className="max-w-xl mx-auto grid grid-cols-4 px-2 pt-2">
        {TABS.map((t) => {
          // Games library marked admin-only: Tools opens on Teams instead.
          if (t.href === "/games" && !can("games")) t = { ...t, href: "/teams" };
          const active = t.match(pathname);
          return (
            <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
              aria-label={t.href === "/chat" && unread.unread > 0 ? `Chat, ${unread.unread} unread${unread.mentions ? `, ${unread.mentions} mention you` : ""}` : undefined}
              className={"flex flex-col items-center justify-center gap-1 min-h-[52px] rounded-2xl text-xs active:scale-95 transition-transform " +
                (active ? "text-cream font-semibold" : "text-tab-off font-medium hover:text-cream")}>
              <span className="relative">
                {icon(t.draw, active)}
                {t.href === "/chat" && !active && unread.unread > 0 && (
                  <span className={"absolute -top-1.5 left-3.5 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold leading-[18px] text-center " +
                    (unread.mentions > 0 ? "bg-red-500 text-white" : "bg-cream text-ink")}>
                    {unread.unread > 99 ? "99+" : unread.unread}
                  </span>
                )}
              </span>
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
    </>
  );
}
