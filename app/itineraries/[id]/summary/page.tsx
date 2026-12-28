"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { PageSkeleton } from "@/components/Skeleton";
import PageHeader from "@/components/PageHeader";
import LoadFailed, { type LoadFail } from "@/components/LoadFailed";
import { gamePlayedText, loadRecap, pickService, saveRecap, saveRecapNotes, type Recap } from "@/lib/recap";
import type { Service } from "@/lib/services";

// A service's recap. Lead saves it on its own when the service ends; here it
// can be read, written early, or given notes. One per service (lib/recap):
// saving updates it. Saving here never ends the service.
export default function SummaryPage() {
  const { id } = useParams<{ id: string }>();
  const [recap, setRecap] = useState<Recap | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [key, setKey] = useState<string | null>(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("service")));
  const [notes, setNotes] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<LoadFail>("");

  useEffect(() => {
    let on = true;
    loadRecap(id, pickService(key)).then((out) => {
      if (!on) return;
      if ("fail" in out) { setFailed(out.fail); return; }
      setRecap(out.recap); setServices(out.services);
      setNotes(out.recap.notes); setSaved(false);
    });
    return () => { on = false; };
  }, [id, key]);

  const save = async () => {
    if (!recap || busy) return;
    setBusy(true);
    // A saved recap only gets its notes changed: re-saving it all used to
    // rewrite that Sunday's History with today's totals (all 0 after End Season).
    const { id: summaryId, error } = recap.summaryId
      ? { id: recap.summaryId, ...(await saveRecapNotes(recap.summaryId, notes)) }
      : await saveRecap(recap, notes);
    setBusy(false);
    if (error) { alert("Couldn't save the summary. Check your connection and try again."); return; }
    setRecap({ ...recap, summaryId, notes });
    setSaved(true);
  };

  if (!recap && failed) return <LoadFailed kind={failed} what="Sunday" />;
  if (!recap) return <PageSkeleton />;
  const { it, teams, gameNames, winnerId, pointsEarned, verseCounts, totals } = recap;

  return (
    <div className="space-y-4">
      <PageHeader title="Summary" backHref={`/itineraries/${id}/lead`} backLabel="Leader" />
      {services.length > 1 && (
        <div role="group" aria-label="Service" className="flex flex-wrap gap-2">
          {services.map((s) => (
            <button key={s.key} type="button" aria-pressed={s.key === recap.service?.key} disabled={busy}
              className={`btn ${s.key === recap.service?.key ? "btn-primary" : "btn-ghost"}`} onClick={() => setKey(s.key)}>{s.label}</button>
          ))}
        </div>
      )}
      {recap.summaryId && !saved && <p className="text-sm text-muted">Saved in History. Change the notes and save again to update them.</p>}
      {!recap.summaryId && <p className="text-sm text-muted">Not saved yet. It saves by itself when the service ends.</p>}
      <div className="card p-4 space-y-1">
        <div><span className="text-muted text-sm">Date:</span> {it.scheduled_date ?? "—"}</div>
        <div><span className="text-muted text-sm">Lesson:</span> {it.lesson_title ?? "—"}</div>
        <div><span className="text-muted text-sm">Passage:</span> {it.bible_passage ?? "—"}</div>
        <div><span className="text-muted text-sm">Game{gameNames.length > 1 ? "s" : ""}:</span> {gamePlayedText(recap) ?? "—"}</div>
        <div><span className="text-muted text-sm">Winner:</span> {winnerId ? teams.find((t) => t.id === winnerId)?.name ?? "?" : "—"}</div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {teams.map((t) => (
          <div key={t.id} className="card p-3 text-center">
            <div className="text-2xl">{t.icon}</div>
            <div className="font-bold">{t.name}</div>
            <div className="text-sm mt-1">Points this {services.length > 1 ? "service" : "group"}: <b>{pointsEarned[t.id] ?? 0}</b></div>
            <div className="text-sm">Verse recites: <b>{verseCounts[t.id] ?? 0}</b></div>
            <div className="text-sm">New total: <b>{totals[t.id] ?? t.total_score}</b></div>
          </div>
        ))}
      </div>

      <div className="card p-3">
        <label htmlFor="recap-notes">Leader notes</label>
        <textarea id="recap-notes" rows={3} value={notes} onChange={(e) => { setNotes(e.target.value); setSaved(false); }} placeholder="How did it go?" />
      </div>

      <button onClick={save} disabled={saved || busy} className="btn btn-primary btn-lg w-full">
        {saved ? "Saved ✓" : busy ? "Saving…" : recap.summaryId ? "Update Summary" : "Save Summary"}
      </button>
      {saved && <Link href="/" className="btn btn-primary btn-lg w-full">Back to Home</Link>}
    </div>
  );
}
