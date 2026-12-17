"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// The switch at the top of a tab that holds more than one page.
type View = { href: string; label: string };

function SectionTabs({ label, views }: { label: string; views: View[] }) {
  const path = usePathname() || "";
  return (
    <nav aria-label={label} className="grid gap-1 p-1 mb-4 rounded-full bg-raised border border-line2"
      style={{ gridTemplateColumns: `repeat(${views.length}, minmax(0, 1fr))` }}>
      {views.map((v) => {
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

// Plans tab: every Sunday, past Sundays and their recaps, cue card decks.
export function PlansTabs() {
  return <SectionTabs label="Plans" views={[
    { href: "/itineraries", label: "List" },
    { href: "/summaries", label: "History" },
    { href: "/cards", label: "Cards" },
  ]} />;
}

// Tools tab: games and team scores.
export function ToolsTabs() {
  return <SectionTabs label="Tools" views={[
    { href: "/games", label: "Games" },
    { href: "/teams", label: "Teams" },
  ]} />;
}
