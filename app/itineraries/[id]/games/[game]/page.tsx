"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { GAMES_BY_ID, GameId } from "@/lib/games";

export default function GameStubPage() {
  const { id, game } = useParams<{ id: string; game: string }>();
  const def = (GAMES_BY_ID as any)[game as GameId];

  if (!def) {
    return (
      <div className="card p-6 space-y-3">
        <h1>Unknown game</h1>
        <p className="text-sm text-muted">No game type matches "{game}".</p>
        <Link href={`/itineraries/${id}/lead`} className="btn btn-primary">← Leader</Link>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="min-w-0 leading-tight">
          <span className="mr-2">{def.icon}</span>{def.label}
        </h1>
        <Link href={`/itineraries/${id}/lead`} className="btn btn-ghost shrink-0 whitespace-nowrap">← Leader</Link>
      </div>

      <div className="card p-4 space-y-3">
        <div>
          <div className="text-xs uppercase text-muted">How to play</div>
          <p className="mt-1">{def.description}</p>
        </div>
        <div className="p-3 rounded bg-ink border border-yellow-600 text-sm">
          🚧 This game hasn't been built yet. Framework is in place — we'll wire up
          the play screen next.
        </div>
      </div>
    </div>
  );
}
