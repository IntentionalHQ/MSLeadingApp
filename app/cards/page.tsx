"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import type { CueDeck } from "@/lib/types";
import PageHeader from "@/components/PageHeader";
import { PlansTabs } from "@/components/nav/SectionTabs";
import { TRASH_DAYS, daysLeft, expired, purgeOldOnce, restoreRow } from "@/lib/trash";
import { useCachedState } from "@/lib/cache";
import { ListSkeleton } from "@/components/Skeleton";

// Cards tab: every cue card deck. A deck stands on its own here; a Sunday's
// Cue Cards section links to one of these by id. Decks are deleted only from
// inside their editor (into "Recently deleted" for 30 days, restorable here).
export default function CardsPage() {
  const router = useRouter();
  // Kept on the phone (lib/cache): coming back to Cards shows the list at once.
  const [decks, setDecks, cached] = useCachedState<CueDeck[]>("cards:decks", []);
  const [trashed, setTrashed] = useCachedState<CueDeck[]>("cards:trashed", []);
  const [counts, setCounts] = useCachedState<Record<string, number>>("cards:counts", {});
  const [loading, setLoading] = useState(!cached);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    // The 30-day purge runs alongside the reads (once per app open) instead of before them.
    // Card counts come back with the decks (cue_cards(count)). Reading every
    // card's deck_id to count them downloaded one row per card and stopped at
    // PostgREST's 1,000-row cap, so later decks showed "0 cards" and couldn't
    // be presented. The old way stays as a fallback.
    const [, withCounts] = await Promise.all([
      purgeOldOnce("cue_decks"),
      supabase.from("cue_decks").select("*, cue_cards(count)").order("updated_at", { ascending: false }),
    ]);
    let d: unknown[] | null = withCounts.data, error = withCounts.error;
    const n: Record<string, number> = {};
    if (!error) {
      for (const row of (d ?? []) as { id: string; cue_cards?: { count: number }[] }[]) {
        n[row.id] = row.cue_cards?.[0]?.count ?? 0;
        delete row.cue_cards;
      }
    } else {
      const [decks, c] = await Promise.all([
        supabase.from("cue_decks").select("*").order("updated_at", { ascending: false }),
        supabase.from("cue_cards").select("deck_id"),
      ]);
      d = decks.data; error = decks.error;
      for (const row of (c.data ?? []) as { deck_id: string }[]) n[row.deck_id] = (n[row.deck_id] ?? 0) + 1;
    }
    if (error) { setLoading(false); return; } // offline: keep what's on screen
    const all = (d ?? []) as CueDeck[];
    setDecks(all.filter((x) => !x.deleted_at));
    setTrashed(all.filter((x) => x.deleted_at && !expired(x.deleted_at)).sort((a, b) => b.deleted_at!.localeCompare(a.deleted_at!)));
    setCounts(n);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const create = async () => {
    if (busy) return;
    setBusy(true);
    const { data } = await supabase.from("cue_decks").insert({ title: "New deck" }).select().single();
    if (data) router.push(`/cards/${(data as CueDeck).id}`);
    else setBusy(false);
  };

  const restore = async (id: string) => { await restoreRow("cue_decks", id); load(); };

  const cardCount = (id: string) => { const n = counts[id] ?? 0; return `${n} card${n === 1 ? "" : "s"}`; };

  return (
    <div className="space-y-4">
      <div>
      <PlansTabs />
      <PageHeader
        title="Cue Cards"
        subtitle="Decks of stage-ready speaking cards. Link one from a Cue Cards section in any Sunday."
        right={<button type="button" className="btn btn-primary" onClick={create} disabled={busy}>{busy ? "Creating…" : "+ New deck"}</button>}
      />
      </div>

      {loading ? (
        <ListSkeleton label="Loading decks" />
      ) : decks.length === 0 ? (
        <div className="card p-4 space-y-2">
          <p className="text-sm text-muted">No decks yet. Make one, add cards, then present it from your phone.</p>
          <button type="button" className="btn btn-primary w-full" onClick={create} disabled={busy}>🃏 Make your first deck</button>
        </div>
      ) : (
        <ul className="space-y-2">
          {decks.map((d) => {
            const n = counts[d.id] ?? 0;
            return (
              <li key={d.id} className="card p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold line-clamp-2 break-words">{d.title}</div>
                  <div className="text-xs text-muted truncate">
                    {d.passage ? `${d.passage} · ` : ""}{cardCount(d.id)}{d.subtitle ? ` · ${d.subtitle}` : ""}
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Link href={`/cards/${d.id}`} className="btn btn-ghost">Edit</Link>
                  <Link href={`/cards/${d.id}/present`} className={"btn btn-primary" + (n === 0 ? " pointer-events-none opacity-40" : "")} aria-disabled={n === 0}>▶ Present</Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {trashed.length > 0 && (
        <div>
          <h2 className="mt-6 mb-1">Recently deleted</h2>
          <p className="text-xs text-muted mb-2">Kept for {TRASH_DAYS} days, then removed for good.</p>
          <ul className="space-y-2">
            {trashed.map((d) => (
              <li key={d.id} className="card p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 opacity-80">
                <div className="min-w-0">
                  <div className="font-semibold line-clamp-2 break-words">{d.title}</div>
                  <div className="text-xs text-muted truncate">
                    {d.passage ? `${d.passage} · ` : ""}{cardCount(d.id)} · {daysLeft(d.deleted_at!)} day{daysLeft(d.deleted_at!) === 1 ? "" : "s"} left
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button type="button" className="btn btn-primary" onClick={() => restore(d.id)}>↩ Restore</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
