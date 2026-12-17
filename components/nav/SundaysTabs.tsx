"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// The switch at the top of the Sundays tab: the list, the calendar, past
// Sundays (History) and the cue card decks (Cards).
const VIEWS = [
  { href: "/itineraries", label: "List" },
  { href: "/itineraries/calendar", label: "Calendar" },
  { href: "/summaries", label: "History" },
  { href: "/cards", label: "Cards" },
];

export default function SundaysTabs() {
  const path = usePathname() || "";
  return (
    <nav aria-label="Sundays" className="grid grid-cols-4 gap-1 p-1 mb-4 rounded-full bg-raised border border-line2">
      {VIEWS.map((v) => {
        const active = path === v.href;
        return (
          <Link key={v.href} href={v.href} aria-current={active ? "page" : undefined}
            className={"flex items-center justify-center min-h-[44px] rounded-full text-sm transition-colors " +
              (active ? "bg-cream text-ink font-semibold" : "text-muted font-medium hover:text-cream")}>
            {v.label}
          </Link>
        );
      })}
    </nav>
  );
}
