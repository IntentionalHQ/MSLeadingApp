"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

// Settings → ChatGPT connection. ADMIN-ONLY: the caller (app/settings/page.tsx)
// only renders it for admins, and the connector itself refuses everyone else.
// Shows the address to paste into ChatGPT and any connected apps, with a
// Disconnect button (revokes the grant at once).

type Grant = { clientId: string; name: string; grantedAt: string };

export default function AssistantConnection() {
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const url = typeof window === "undefined" ? "" : `${window.location.origin}/api/mcp`;

  const load = useCallback(async () => {
    const { data, error } = await supabase.auth.oauth.listGrants();
    if (error) { setGrants([]); setError("Couldn't check connections. The OAuth server may not be switched on yet."); return; }
    setError("");
    setGrants((data ?? []).map((g) => ({ clientId: g.client.id, name: g.client.name, grantedAt: g.granted_at })));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function disconnect(clientId: string) {
    setBusy(clientId);
    const { error } = await supabase.auth.oauth.revokeGrant({ clientId });
    if (error) setError("Couldn't disconnect. Try again.");
    await load();
    setBusy(null);
  }

  return (
    <section className="card p-4 space-y-3">
      <div>
        <h2>ChatGPT connection</h2>
        <p className="text-xs text-muted mt-1">
          Lets ChatGPT read and edit lesson plans (and soon sermon series, cards and game questions) in your account.
          It can't delete anything and never sees Bible verse text. Only admins can connect it.
        </p>
      </div>
      <div className="text-xs">
        <div className="text-muted uppercase tracking-wide font-semibold">Address to paste into ChatGPT</div>
        <div className="flex items-center gap-2 mt-1">
          <code className="flex-1 break-all rounded-lg bg-[#0A0A0A] border border-line2 px-2 py-1.5">{url}</code>
          <button type="button" className="btn btn-ghost !min-h-9 !py-1.5 !px-3 text-xs"
            onClick={() => { navigator.clipboard?.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {grants && grants.length === 0 && !error && <p className="text-sm text-muted">Nothing is connected.</p>}
      <ul className="divide-y divide-line2">
        {(grants ?? []).map((g) => (
          <li key={g.clientId} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="text-sm font-medium truncate">{g.name || "An app"}</div>
              <div className="text-xs text-muted">Connected {new Date(g.grantedAt).toLocaleDateString()}</div>
            </div>
            <button type="button" className="btn btn-ghost !min-h-9 !py-1.5 !px-3 text-xs" disabled={busy === g.clientId}
              onClick={() => disconnect(g.clientId)}>Disconnect</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
