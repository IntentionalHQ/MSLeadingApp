"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useCachedState } from "@/lib/cache";
import { ListSkeleton } from "@/components/Skeleton";
import { useMe } from "@/lib/me";
import { isStaff } from "@/lib/features";
import PageHeader from "@/components/PageHeader";
import AutoTextarea from "@/components/AutoTextarea";
import Confirm from "@/components/Confirm";
import { ToolsTabs } from "@/components/nav/SectionTabs";
import SetupNote from "@/components/leader/SetupNote";
import { ago, notSetUp, type PrayerRequest } from "@/lib/leader";

// The leader team's prayer list. Anyone allowed can add one; whoever added
// it (or an admin/manager) marks it answered, edits or deletes it. The
// database stamps who wrote it and when.
export default function PrayerPage() {
  const { profile } = useMe();
  const staff = isStaff(profile);
  // Remembered while the app is open, not written to the phone's storage.
  const [list, setList, cached] = useCachedState<PrayerRequest[]>("prayer", [], false);
  const [state, setState] = useState<"loading" | "ok" | "setup" | "error">(cached ? "ok" : "loading");
  const [about, setAbout] = useState("");
  const [body, setBody] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [showAnswered, setShowAnswered] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("prayer_requests").select("*").order("created_at", { ascending: false }).limit(300);
    if (error) { setState((s) => (notSetUp(error.code) ? "setup" : s === "ok" ? "ok" : "error")); return; }
    setList((data ?? []) as PrayerRequest[]);
    setState("ok");
  }, [setList]);
  useEffect(() => { load(); }, [load]);

  async function add() {
    if (!body.trim() || adding) return;
    setAdding(true); setError("");
    const { error } = await supabase.from("prayer_requests").insert({ body: body.trim().slice(0, 1000), about: about.trim().slice(0, 80) });
    setAdding(false);
    if (error) { setError("Couldn't add it. Try again."); return; }
    setBody(""); setAbout(""); load();
  }

  const mine = (p: PrayerRequest) => staff || p.created_by === profile.id;
  const open = list.filter((p) => !p.answered_at);
  const answered = list.filter((p) => p.answered_at);

  return (
    <div className="space-y-4">
      <div>
        <ToolsTabs />
        <PageHeader title="Prayer requests" subtitle="For the leader team. First names only." />
      </div>

      {state === "setup" ? <SetupNote what="Prayer requests" /> :
       state === "error" ? <p role="alert" className="card p-4 text-sm text-red-400">Couldn&apos;t load prayer requests. Check your connection and try again.</p> :
       state === "loading" ? <ListSkeleton label="Loading prayer requests" /> : (
        <>
          <form className="card p-4 space-y-3" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <div>
              <label htmlFor="pr-about">Who for? (optional)</label>
              <input id="pr-about" value={about} onChange={(e) => setAbout(e.target.value)} maxLength={80}
                placeholder="e.g. Sam, the Lee family, our group" autoComplete="off" />
            </div>
            <div>
              <label htmlFor="pr-body">What to pray for</label>
              <AutoTextarea id="pr-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} rows={2}
                placeholder="e.g. Sam's grandma is in the hospital this week." />
            </div>
            <p className="text-xs text-muted">Anything about a kid&apos;s safety goes to the staff person in charge, in person, not here.</p>
            {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
            <button type="submit" className="btn btn-primary w-full" disabled={!body.trim() || adding}>
              {adding ? "Adding…" : "Add to the list"}
            </button>
          </form>

          <section className="space-y-2">
            <h2>Praying for{open.length > 0 && <span className="text-muted font-normal"> · {open.length}</span>}</h2>
            {open.length === 0 ? (
              <p className="text-sm text-muted">Nothing on the list right now.</p>
            ) : (
              <ul className="space-y-2">
                {open.map((p) => <Request key={p.id} p={p} canEdit={mine(p)} onChange={load} />)}
              </ul>
            )}
          </section>

          {answered.length > 0 && (
            <section className="space-y-2">
              <button type="button" className="text-sm font-semibold text-muted underline" onClick={() => setShowAnswered((v) => !v)}>
                {showAnswered ? "Hide" : "Show"} answered ({answered.length})
              </button>
              {showAnswered && (
                <ul className="space-y-2">
                  {answered.map((p) => <Request key={p.id} p={p} canEdit={mine(p)} onChange={load} />)}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Request({ p, canEdit, onChange }: { p: PrayerRequest; canEdit: boolean; onChange: () => void }) {
  const [answering, setAnswering] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  async function update(values: Partial<PrayerRequest>) {
    setError("");
    const { error } = await supabase.from("prayer_requests").update(values).eq("id", p.id);
    if (error) { setError("Couldn't save. Try again."); return false; }
    onChange();
    return true;
  }
  async function remove() {
    const { error } = await supabase.from("prayer_requests").delete().eq("id", p.id);
    if (error) { setError("Couldn't delete. Try again."); return; }
    onChange();
  }

  return (
    <li className={"card p-4 space-y-2 " + (p.answered_at ? "opacity-80" : "")}>
      {p.about && <div className="font-semibold">{p.about}</div>}
      <p className="text-soft whitespace-pre-wrap break-words">{p.body}</p>
      <div className="text-xs text-muted">{p.author_name || "A leader"} · {ago(p.created_at)}</div>
      {p.answered_at && (
        <div className="text-sm rounded-2xl border border-line3 bg-raised2 px-3 py-2">
          <span className="text-green-400 font-semibold">Answered</span>
          <span className="text-muted"> · {ago(p.answered_at)}</span>
          {p.answer_note && <div className="text-soft mt-0.5">{p.answer_note}</div>}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {canEdit && (answering ? (
        <form className="space-y-2" onSubmit={async (e) => {
          e.preventDefault();
          if (await update({ answered_at: new Date().toISOString(), answer_note: note.trim().slice(0, 500) })) setAnswering(false);
        }}>
          <label htmlFor={`ans-${p.id}`}>How was it answered? (optional)</label>
          <input id={`ans-${p.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} autoFocus
            placeholder="e.g. Grandma is home and doing well" />
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary flex-1">Mark answered</button>
            <button type="button" className="btn btn-ghost flex-1" onClick={() => setAnswering(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2 pt-1">
          {p.answered_at ? (
            <button type="button" className="btn btn-ghost" onClick={() => update({ answered_at: null, answer_note: "" })}>Still praying</button>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={() => { setNote(""); setAnswering(true); }}>Answered</button>
          )}
          <Confirm label="Delete" title="Delete this request" onConfirm={remove} />
        </div>
      ))}
    </li>
  );
}
