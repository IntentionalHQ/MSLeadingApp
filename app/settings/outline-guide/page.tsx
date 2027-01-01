"use client";

import { useEffect, useState } from "react";
import PageHeader from "@/components/PageHeader";
import { useMe } from "@/lib/me";
import { supabase } from "@/lib/supabase";
import { guideRpc, POLICY, type Guide, type Review } from "@/lib/outlineGuide";

function reveal(el: HTMLElement | null) {
  el?.scrollIntoView({block: "start"});
}

function Comparison({ before, after }: { before: string; after: string }) {
  // Include every line between the first and last change, even for a move.
  const a = before.split("\n"), b = after.split("\n");
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  while (a.length > start && b.length > start && a.at(-1) === b.at(-1)) {
    a.pop();
    b.pop();
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {[a, b].map((lines, i) => (
        <div key={i} className="min-w-0 rounded-xl bg-ink p-3">
          <h3 className="text-sm text-muted mb-2">{i ? "Proposed" : "Current"} · line {start + 1}</h3>
          <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{lines.slice(start).join("\n") || "(empty)"}</div>
        </div>
      ))}
    </div>
  );
}

export default function OutlineGuidePage() {
  const { profile } = useMe();
  const admin = profile.role === "admin" && profile.status === "approved";
  const [guide, setGuide] = useState<Review | null>(null);
  const [draft, setDraft] = useState("");
  const [summary, setSummary] = useState("");
  const [preview, setPreview] = useState<Pick<Guide,"body"|"summary"> & { version?: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function run(action = "review", args: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "history") {
        setPreview(await guideRpc(supabase, action, args));
        return;
      }
      const saved = action === "review" ? null : await guideRpc(supabase, action, args);
      const next = await guideRpc<Review>(supabase, "review");
      if (saved?.version && (saved.version !== next.version || saved.body !== next.body))
        throw new Error("A newer edit followed your save. Reload the guide.");
      if ((action === "approve" || action === "deny") && next.version !== guide?.version)
        throw new Error("The guide changed during review. Reload before continuing.");
      setGuide(next);
      if (!["approve","deny"].includes(action)) {
        setDraft(next.body);
        setSummary("");
        setPreview(null);
      }
      if (action === "approve") setNotice("Approved. Ask ChatGPT to apply this exact proposal before it expires.");
      if (action === "deny") setNotice("Proposal declined. The guide is unchanged.");
      if (saved?.version) setNotice(`Saved and verified version ${next.version}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not verify the result. Reload before trying again.");
    } finally { setBusy(false); }
  }
  useEffect(() => { if (admin) void run(); }, [admin]);
  if (!admin) return <p>Only approved administrators can review the guide.</p>;
  const changed = guide && draft !== guide.body;
  return (
    <div className="space-y-4 pb-16">
      <PageHeader title="Outline preparation guide" backHref="/settings" backLabel="Settings"
        subtitle="Shared by ChatGPT and new Excel downloads. Changes never edit existing Sundays." />
      <button type="button" className="btn btn-ghost" disabled={busy}
        onClick={() => { if (!changed || confirm("Discard your unsaved edits and reload?")) void run(); }}>Reload guide</button>
      {busy && <p role="status">Checking the guide…</p>}
      {notice && <p role="status" ref={reveal}>{notice}</p>}
      {error && <p className="text-red-400" role="alert" ref={reveal}>{error}</p>}
      {guide && <>
        <details className="card p-4">
          <summary className="cursor-pointer">Fixed safeguards</summary>
          {POLICY.map(line => <p key={line} className="mt-2 text-sm">{line}</p>)}
        </details>
        {guide.pending.map(p => {
          const ref = { id: p.id, base: p.base, fingerprint: p.fingerprint };
          return <section key={p.id} className="card p-4 space-y-3">
            <div className="text-xs text-muted">ChatGPT · based on v{p.base} · expires {new Date(p.expires_at).toLocaleString()}</div>
            <h2 className="break-words">{p.summary}</h2>
            <p className="break-words">{p.reason}</p>
            <Comparison before={guide.body} after={p.body} />
            <div className="flex flex-wrap gap-2">
              {p.state === "pending" ?
                <button disabled={busy} className="btn btn-primary" onClick={() => run("approve", ref)}>Approve these changes</button> :
                <p>Approved. Waiting for ChatGPT to apply.</p>}
              <button disabled={busy} className="btn btn-ghost" onClick={() => run("deny", ref)}>{p.state === "approved" ? "Revoke approval" : "Decline"}</button>
            </div>
          </section>;
        })}
        <section className="card p-4 space-y-3">
          <h2>Current guide · v{guide.version}</h2>
          <p className="text-sm text-muted">{guide.summary} · {new Date(guide.saved_at).toLocaleString()}</p>
          <label htmlFor="procedure">Edit preparation instructions</label>
          <textarea id="procedure" rows={16} value={draft} maxLength={60000} disabled={busy || !!preview} onChange={e => setDraft(e.target.value)} />
          <label htmlFor="summary">What changed and why?</label>
          <input id="summary" maxLength={240} value={summary} disabled={busy || !!preview} onChange={e => setSummary(e.target.value)} />
          <button className="btn btn-ghost" disabled={busy || !!preview || !changed || !draft.trim() || !summary.trim()}
            onClick={() => setPreview({body:draft, summary})}>Review changes</button>
        </section>
        <section className="card p-4 space-y-3">
          <h2>Version history</h2>
          {guide.history.map(h => <div key={h.version} className="flex items-center justify-between gap-2">
            <div className="min-w-0 break-words">v{h.version} · {h.summary}<p className="text-xs text-muted">{new Date(h.saved_at).toLocaleString()}</p></div>
            {h.version !== guide.version && <button disabled={busy || !!preview || !!changed} className="btn btn-ghost"
              onClick={() => run("history", {version:h.version})}>Review v{h.version}</button>}
          </div>)}
        </section>
        {preview && <section ref={reveal} className="card p-4 space-y-3">
          <h2>{preview.version ? `Restore version ${preview.version} as a new version?` : "Review your edit"}</h2>
          <p>{preview.summary}</p>
          <Comparison before={guide.body} after={preview.body} />
          <div className="flex flex-wrap gap-2">
            <button disabled={busy || preview.body === guide.body} className="btn btn-primary"
              onClick={() => preview.version
                ? run("restore", {base:guide.version, version:preview.version})
                : run("save", {base:guide.version, body:preview.body, summary:preview.summary})}>
              {preview.version ? "Confirm restore" : "Approve and save"}
            </button>
            <button disabled={busy} className="btn btn-ghost" onClick={() => setPreview(null)}>Cancel</button>
          </div>
        </section>}
      </>}
    </div>
  );
}
