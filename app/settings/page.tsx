"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { callApi, displayName, useMe, type Profile } from "@/lib/me";
import PageHeader from "@/components/PageHeader";

export default function SettingsPage() {
  const { profile, session } = useMe();
  if (!session) return (
    <div className="space-y-4">
      <PageHeader title="Settings" />
      <p className="card p-4 text-sm text-[#9fb0d3]">
        Local preview: you're not signed in, so there's no profile or Accounts list to show.
        Tap "Sign in" in the yellow bar to use them.
      </p>
      <Link href="/admin" className="btn btn-ghost">❓ Question banks</Link>
    </div>
  );
  return (
    <div className="space-y-4">
      <PageHeader title="Settings" />
      <MyAccount />
      {profile.role === "admin" && <Accounts />}
    </div>
  );
}

function MyAccount() {
  const { profile, refresh } = useMe();
  const [name, setName] = useState(profile.full_name);
  const [saved, setSaved] = useState<"" | "saving" | "saved" | "error">("");
  const dirty = name.trim() !== profile.full_name;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaved("saving");
    const { error } = await supabase.from("profiles").update({ full_name: name.trim() }).eq("id", profile.id);
    if (error) { setSaved("error"); return; }
    await refresh();
    setSaved("saved");
  }

  return (
    <section className="card p-4 space-y-4">
      <h2>You</h2>
      <form onSubmit={save} className="space-y-2">
        <label htmlFor="my-name">Name (shown in chat)</label>
        <div className="flex gap-2">
          <input id="my-name" value={name} maxLength={80} autoComplete="name"
            onChange={(e) => { setName(e.target.value); setSaved(""); }} placeholder="Your name" />
          <button className="btn btn-primary shrink-0" disabled={!dirty || !name.trim() || saved === "saving"}>Save</button>
        </div>
        {saved === "saved" && <p className="text-xs text-green-400">Saved.</p>}
        {saved === "error" && <p className="text-xs text-red-400">Couldn't save. Try again.</p>}
      </form>
      <dl className="text-sm grid grid-cols-[auto,1fr] gap-x-4 gap-y-1">
        <dt className="text-[#9fb0d3]">Email</dt><dd className="truncate">{profile.email}</dd>
        <dt className="text-[#9fb0d3]">Role</dt><dd>{profile.role === "admin" ? "Admin" : "User"}</dd>
      </dl>
      <div className="flex flex-wrap gap-2 pt-1">
        <Link href="/admin" className="btn btn-ghost">❓ Question banks</Link>
        <button type="button" className="btn btn-ghost" onClick={() => supabase.auth.signOut()}>🚪 Sign out</button>
      </div>
    </section>
  );
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";

function Accounts() {
  const { profile: me } = useMe();
  const [people, setPeople] = useState<Profile[] | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("profiles").select("*").order("requested_at", { ascending: false });
    if (error) setError("Couldn't load accounts.");
    else setPeople(data as Profile[]);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Arriving from the "new request" email link lands on this section.
  useEffect(() => {
    if (people && location.hash === "#accounts")
      document.getElementById("accounts")?.scrollIntoView({ block: "start" });
  }, [people]);

  async function act(p: Profile, action: "approve" | "deny" | "archive" | "restore" | "delete") {
    setBusyId(p.id);
    setError("");
    setNote("");
    const out = await callApi<{ emailed?: boolean }>("/api/accounts/manage", { action, userId: p.id })
      .catch(() => ({ error: "No connection." }) as any);
    setBusyId(null);
    if (out.error) { setError(out.error); return; }
    const who = displayName(p);
    setNote({
      approve: out.emailed ? `${who} is approved. We emailed them.` : `${who} is approved, but the email didn't send. Let them know yourself.`,
      deny: `${who}'s request was denied.`,
      archive: `${who} is archived and can't sign in.`,
      restore: `${who} is back in.`,
      delete: `${who}'s account is deleted.`,
    }[action]);
    load();
    window.dispatchEvent(new Event("accounts-changed")); // clears the red count on ⚙️
  }

  const pending = people?.filter((p) => p.status === "pending") ?? [];
  const approved = people?.filter((p) => p.status === "approved") ?? [];
  const archived = people?.filter((p) => p.status === "archived") ?? [];

  const busy = (p: Profile) => busyId === p.id;
  const who = (p: Profile) => (
    <div className="min-w-0">
      <div className="font-semibold truncate">
        {displayName(p)}
        {p.role === "admin" && <span className="ml-2 text-xs text-blue-300">Admin</span>}
        {p.id === me.id && <span className="ml-2 text-xs text-[#9fb0d3]">(you)</span>}
      </div>
      <div className="text-xs text-[#9fb0d3] truncate">{p.email}</div>
    </div>
  );

  return (
    <section id="accounts" className="card p-4 space-y-4 scroll-mt-28">
      <h2>Accounts</h2>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {note && <p role="status" className="text-sm text-green-400">{note}</p>}
      {!people ? (
        <p className="text-sm text-[#9fb0d3]">Loading…</p>
      ) : (
        <>
          <div>
            <h3 className="text-sm font-semibold text-[#9fb0d3] mb-1">Requested, view-only ({pending.length})</h3>
            {pending.length === 0 ? (
              <p className="text-sm text-[#9fb0d3]">No requests right now.</p>
            ) : (
              <ul className="divide-y divide-[#1f2a44]">
                {pending.map((p) => (
                  <li key={p.id} className="py-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      {who(p)}
                      <span className="text-xs text-[#9fb0d3] shrink-0">{when(p.requested_at)}</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button className="btn btn-primary flex-1" disabled={busy(p)} onClick={() => act(p, "approve")}>Approve</button>
                      <AskFirst label="Deny" confirm="Yes, deny" disabled={busy(p)} onYes={() => act(p, "deny")}
                        prompt={`Deny ${displayName(p)}? Their account is removed and they can't sign in.`} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="text-sm font-semibold text-[#9fb0d3] mb-1">Approved ({approved.length})</h3>
            <ul className="divide-y divide-[#1f2a44]">
              {approved.map((p) => (
                <li key={p.id} className="py-3 space-y-2">
                  {who(p)}
                  {p.id !== me.id && (
                    <div className="flex flex-wrap gap-2">
                      <AskFirst label="Archive" confirm="Yes, archive" disabled={busy(p)} onYes={() => act(p, "archive")}
                        prompt={`Archive ${displayName(p)}? They're signed out and can't get back in until you restore them.`} />
                      <DeleteForever p={p} disabled={busy(p)} onYes={() => act(p, "delete")} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {archived.length > 0 && (
            <div>
              <button type="button" className="text-sm font-semibold text-[#9fb0d3] underline"
                onClick={() => setShowArchived((s) => !s)}>
                {showArchived ? "Hide" : "Show"} archived ({archived.length})
              </button>
              {showArchived && (
                <ul className="divide-y divide-[#1f2a44] mt-1">
                  {archived.map((p) => (
                    <li key={p.id} className="py-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        {who(p)}
                        <span className="text-xs text-[#9fb0d3] shrink-0">Archived {when(p.archived_at)}</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button className="btn btn-ghost flex-1" disabled={busy(p)} onClick={() => act(p, "restore")}>Restore</button>
                        <DeleteForever p={p} disabled={busy(p)} onYes={() => act(p, "delete")} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// A button that asks "are you sure?" in place before doing anything.
function AskFirst({ label, confirm, prompt, onYes, disabled }: {
  label: string; confirm: string; prompt: string; onYes: () => void; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!open)
    return <button type="button" className="btn btn-ghost flex-1" disabled={disabled} onClick={() => setOpen(true)}>{label}</button>;
  return (
    <div className="basis-full space-y-2 rounded-lg border border-[#2a3654] p-3">
      <p className="text-sm">{prompt}</p>
      <div className="flex gap-2">
        <button type="button" className="btn btn-danger flex-1" onClick={() => { setOpen(false); onYes(); }}>{confirm}</button>
        <button type="button" className="btn btn-ghost flex-1" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

// Permanent delete: they must type DELETE, because there's no undo.
function DeleteForever({ p, onYes, disabled }: { p: Profile; onYes: () => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  if (!open)
    return <button type="button" className="btn btn-ghost flex-1 text-red-300" disabled={disabled} onClick={() => setOpen(true)}>Delete</button>;
  return (
    <div className="basis-full space-y-2 rounded-lg border border-red-900 p-3">
      <p className="text-sm">
        Delete {displayName(p)} for good? Their login is removed and can't be brought back.
        Their chat messages stay. Type <b>DELETE</b> to confirm.
      </p>
      <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="DELETE" autoCapitalize="characters" aria-label="Type DELETE to confirm" />
      <div className="flex gap-2">
        <button type="button" className="btn btn-danger flex-1" disabled={typed.trim().toUpperCase() !== "DELETE"}
          onClick={() => { setOpen(false); setTyped(""); onYes(); }}>Delete forever</button>
        <button type="button" className="btn btn-ghost flex-1" onClick={() => { setOpen(false); setTyped(""); }}>Cancel</button>
      </div>
    </div>
  );
}
