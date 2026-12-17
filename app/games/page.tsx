"use client";
import GamesHub from "@/components/games/GamesHub";
import { ToolsTabs } from "@/components/nav/SectionTabs";
import { standaloneGameRoutePath } from "@/lib/games";

export default function StandaloneGamesPage() {
  return (
    <div>
      <ToolsTabs />
      <GamesHub
        hrefFor={standaloneGameRoutePath}
        subtitle="Play any game on its own — no Sunday itinerary needed. Results still save to team scores."
      />
    </div>
  );
}
