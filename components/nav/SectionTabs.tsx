"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMe } from "@/lib/me";
import type { FeatureKey } from "@/lib/features";

// The switch at the top of a tab that holds more than one page.
// A view with a feature is hidden from people the admin marked it off for.
type View = { href: string; label: string; feature?: FeatureKey };

function SectionTabs({ label, views: all }: { label: string; views: View[] }) {
  const path = usePathname() || "";
  const { can } = useMe();
  const views = all.filter((v) => !v.feature || can(v.feature));
  if (views.length < 2) return null; // nothing to switch between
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

// Plans tab: every Sunday, past Sundays and their recaps, cue card decks,
// sermon series.
export function PlansTabs() {
  return <SectionTabs label="Plans" views={[
    { href: "/itineraries", label: "List" },
    { href: "/summaries", label: "History", feature: "history" },
    { href: "/cards", label: "Cards", feature: "cards" },
    { href: "/sermons", label: "Sermons", feature: "sermons" },
  ]} />;
}

// Tools tab: games, team scores, check-in and the prayer list.
export function ToolsTabs() {
  return <SectionTabs label="Tools" views={[
    { href: "/games", label: "Games", feature: "games" },
    { href: "/teams", label: "Teams" },
    { href: "/checkin", label: "Check-in", feature: "checkin" },
    { href: "/prayer", label: "Prayer", feature: "prayer" },
  ]} />;
}
