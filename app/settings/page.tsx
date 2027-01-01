"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { callApi, displayName, useMe, type Profile } from "@/lib/me";
import { disablePush, enablePush, pushState, testPush, type PushCheck, type PushState } from "@/lib/push";
import PageHeader from "@/components/PageHeader";
import AssistantConnection from "@/components/AssistantConnection";
import OfflineReady from "@/components/OfflineReady";
import Avatar from "@/components/Avatar";
import { announceProfileChange, preparePhoto, removeProfilePhoto, saveProfilePhoto } from "@/lib/avatar";
import { FEATURES, ROLE_LABEL, type FeatureKey } from "@/lib/features";

export default function SettingsPage() {
  const { profile, session } = useMe();
  if (!session) return (
    <div className="space-y-4">
      <PageHeader title="Settings" />
      <p className="card p-4 text-sm text-muted">
        Local preview: you're not signed in, so there's no profile or Accounts list to show.
        Tap "Sign in" in the yellow bar to use them.
      </p>
      <Link href="/admin" className="btn btn-ghost">Question banks</Link>
    </div>
  );
  return (
    <div className="space-y-4">
      <PageHeader title="Settings" />
      <MyAccount />
      <Notifications />
      <OfflineReady />
      {profile.role === "admin" && <Accounts />}
      {profile.role === "admin" && <PushReminder />}
      {profile.role === "admin" && <WhatUsersSee />}
      {profile.role === "admin" && <Link href="/settings/outline-guide" className="btn btn-ghost w-full">Outline preparation guide</Link>}
      {profile.role === "admin" && <AssistantConnection />}
    </div>
  );
}

function MyAccount() {
  const { profile, refresh, can } = useMe();
  const [name, setName] = useState(profile.full_name);
  const [about, setAbout] = useState(profile.about ?? "");
  const [saved, setSaved] = useState<"" | "saving" | "saved" | "error">("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [photoNote, setPhotoNote] = useState("");
  // A picked photo, already shrunk, waiting for "Use this photo".
  const [preview, setPreview] = useState<{ blob: Blob; url: string } | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  const dirty = name.trim() !== profile.full_name || about.trim() !== (profile.about ?? "");
  const photoReady = profile.avatar_path !== undefined; // the v25 columns exist

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return; // every account keeps a name
    setSaved("saving");
    const row: Record<string, string | null> = { full_name: name.trim() };
    if (photoReady) row.about = about.trim() || null;
    const { error } = await supabase.from("profiles").update(row).eq("id", profile.id);
    if (error) { setSaved("error"); return; }
    await refresh();
    announceProfileChange();
    setSaved("saved");
  }

  // Picking a photo only shrinks it and shows it; nothing uploads until
  // "Use this photo".
  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // picking the same photo again still works
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError("");
    setPhotoNote("");
    const out = await preparePhoto(file);
    setPhotoBusy(false);
    if ("error" in out) { setPhotoError(out.error); return; }
    setPreview({ blob: out.blob, url: URL.createObjectURL(out.blob) });
  }

  async function keepPreview() {
    if (!preview) return;
    setPhotoBusy(true);
    setPhotoError("");
    const out = await saveProfilePhoto(profile.id, preview.blob, profile.avatar_path ?? null);
    if ("error" in out) { setPhotoError(out.error); setPhotoBusy(false); return; }
    await refresh();
    setPreview(null);
    setPhotoBusy(false);
    setPhotoNote("Photo saved.");
  }

  async function onRemove() {
    setPhotoBusy(true);
    setPhotoError("");
    setPhotoNote("");
    const err = await removeProfilePhoto(profile.id, profile.avatar_path ?? null);
    if (err) setPhotoError(err);
    else setPhotoNote("Photo removed.");
    await refresh();
    setPhotoBusy(false);
  }

  return (
    <section className="card p-4 space-y-4">
      <h2>Your profile</h2>

      <div className="flex items-center gap-4">
        <button type="button" onClick={() => pick.current?.click()} disabled={!photoReady || photoBusy}
          aria-label="Change your photo" className="relative rounded-full active:scale-95 transition-transform">
          {preview
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={preview.url} alt="Your new photo" width={88} height={88} className="rounded-full object-cover shrink-0 ring-2 ring-cream" style={{ width: 88, height: 88 }} />
            : <Avatar name={displayName(profile)} path={profile.avatar_path} size={88} />}
          {photoBusy && <span className="absolute inset-0 rounded-full bg-ink/70 flex items-center justify-center text-sm">…</span>}
        </button>
        <div className="space-y-2 min-w-0">
          {!photoReady ? (
            <p className="text-xs text-muted">Profile photos aren&apos;t switched on in the database yet (v25).</p>
          ) : preview ? (
            <>
              <p className="text-xs text-muted">This is how your new photo will look.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary text-sm" disabled={photoBusy} onClick={keepPreview}>
                  {photoBusy ? "Saving…" : "Use this photo"}
                </button>
                <button type="button" className="btn btn-ghost text-sm" disabled={photoBusy} onClick={() => setPreview(null)}>Cancel</button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-ghost text-sm" disabled={photoBusy} onClick={() => pick.current?.click()}>
                {profile.avatar_path ? "Change photo" : "Add a photo"}
              </button>
              {profile.avatar_path && (
                <button type="button" className="btn btn-ghost text-sm" disabled={photoBusy} onClick={onRemove}>Remove</button>
              )}
            </div>
          )}
          {photoError && <p role="alert" className="text-xs text-red-400">{photoError}</p>}
          {photoNote && <p role="status" className="text-xs text-green-400">{photoNote}</p>}
        </div>
        <input ref={pick} type="file" accept="image/*" className="hidden" onChange={onPhoto} />
      </div>

      <form onSubmit={save} className="space-y-3">
        <div>
          <label htmlFor="my-name">Name (shown in chat)</label>
          <input id="my-name" value={name} maxLength={80} autoComplete="name" required
            onChange={(e) => { setName(e.target.value); setSaved(""); }} placeholder="Your name" />
        </div>
        {photoReady && (
          <div>
            <label htmlFor="my-about">About you</label>
            <input id="my-about" value={about} maxLength={120}
              onChange={(e) => { setAbout(e.target.value); setSaved(""); }} placeholder="e.g. 6th grade boys leader" />
          </div>
        )}
        <button className="btn btn-primary" disabled={!dirty || !name.trim() || saved === "saving"}>
          {saved === "saving" ? "Saving…" : "Save"}
        </button>
        {saved === "saved" && <p className="text-xs text-green-400">Saved.</p>}
        {saved === "error" && <p className="text-xs text-red-400">Couldn&apos;t save. Try again.</p>}
      </form>

      <dl className="text-sm grid grid-cols-[auto,1fr] gap-x-4 gap-y-1">
        <dt className="text-muted">Email</dt><dd className="truncate">{profile.email}</dd>
        <dt className="text-muted">Role</dt><dd>{ROLE_LABEL[profile.role] ?? "User"}</dd>
      </dl>
      <div className="flex flex-wrap gap-2 pt-1">
        {can("questions") && <Link href="/admin" className="btn btn-ghost">Question banks</Link>}
        <button type="button" className="btn btn-ghost" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </section>
  );
}

// Phone notifications for chat, for this device only.
function Notifications() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { pushState().then(setState); }, []);

  async function toggle() {
    setBusy(true);
    setError("");
    const out = state === "on" ? await disablePush() : await enablePush();
    setBusy(false);
    if (typeof out === "string") setState(out);
    else setError(out.error);
  }

  const note: Record<PushState, string> = {
    on: "On for this device. You'll get a notification when someone posts in chat.",
    off: "Get a notification on this device when someone posts in chat.",
    denied: "Blocked. Allow notifications for this site in your phone or browser settings, then come back.",
    "needs-install": "On iPhone, add the app to your Home Screen first (Share, then Add to Home Screen), open it from there, and turn this on.",
    unsupported: "This browser can't show notifications.",
    "not-set-up": "Notifications aren't set up for this app yet. It may be offline, or an admin needs to run the latest database update (see SETUP.md).",
  };

  return (
    <section className="card p-4 space-y-3">
      <h2>Notifications</h2>
      {!state ? <p className="text-sm text-muted">Checking…</p> : (
        <>
          <p className="text-sm text-muted">{note[state]}</p>
          {(state === "on" || state === "off") && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={"btn " + (state === "on" ? "btn-ghost" : "btn-primary")} disabled={busy} onClick={toggle}>
                {busy ? "…" : state === "on" ? "Turn off" : "🔔 Turn on"}
              </button>
              {state === "on" && <PushTest />}
            </div>
          )}
        </>
      )}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </section>
  );
}

// "Send a test": checks each piece notifications need (server keys, the
// database's settings, this device's sign-up) and sends one to this device.
function PushTest() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; checks: PushCheck[] } | { error: string } | null>(null);
  async function run() {
    setBusy(true);
    setResult(null);
    setResult(await testPush());
    setBusy(false);
  }
  return (
    <>
      <button type="button" className="btn btn-ghost" disabled={busy} onClick={run}>{busy ? "Checking…" : "Send a test"}</button>
      {result && (
        <div role="status" className="basis-full text-sm space-y-1.5">
          {"error" in result ? <p className="text-red-400">{result.error}</p> : (
            <>
              <p className={result.ok ? "text-cream" : "text-red-400"}>
                {result.ok ? "All set. A test notification is on its way." : "Something's not set up yet:"}
              </p>
              <ul className="space-y-1">
                {result.checks.map((c) => (
                  <li key={c.label} className="flex gap-2">
                    <span aria-hidden>{c.ok ? "✓" : "✗"}</span>
                    <span>
                      <span className={c.ok ? "text-muted" : ""}>{c.label}</span>
                      {!c.ok && c.detail && <span className="block text-xs text-muted">{c.detail}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </>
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

  async function setRole(p: Profile, role: Profile["role"]) {
    if (role === p.role) return;
    setBusyId(p.id);
    setError("");
    setNote("");
    const out = await callApi("/api/accounts/manage", { action: "role", userId: p.id, role })
      .catch(() => ({ error: "No connection." }) as any);
    setBusyId(null);
    if (out.error) { setError(out.error); return; }
    setNote(`${displayName(p)} is now ${role === "admin" ? "an admin" : role === "manager" ? "a manager" : "a user"}.`);
    load();
  }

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
        {p.role !== "user" && <span className="ml-2 text-xs text-cream">{ROLE_LABEL[p.role]}</span>}
        {p.id === me.id && <span className="ml-2 text-xs text-muted">(you)</span>}
      </div>
      <div className="text-xs text-muted truncate">{p.email}</div>
    </div>
  );

  return (
    <section id="accounts" className="card p-4 space-y-4 scroll-mt-28">
      <h2>Accounts</h2>
      <p className="text-xs text-muted">
        <b className="text-cream">Admin</b>: everything, plus this list.{" "}
        <b className="text-cream">Manager</b>: sees and edits everything, can&apos;t manage accounts.{" "}
        <b className="text-cream">User</b>: everything you haven&apos;t marked admin-only below.
      </p>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {note && <p role="status" className="text-sm text-green-400">{note}</p>}
      {!people ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : (
        <>
          <div>
            <h3 className="text-sm font-semibold text-muted mb-1">Requested, view-only ({pending.length})</h3>
            {pending.length === 0 ? (
              <p className="text-sm text-muted">No requests right now.</p>
            ) : (
              <ul className="divide-y divide-line2">
                {pending.map((p) => (
                  <li key={p.id} className="py-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      {who(p)}
                      <span className="text-xs text-muted shrink-0">{when(p.requested_at)}</span>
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
            <h3 className="text-sm font-semibold text-muted mb-1">Approved ({approved.length})</h3>
            <ul className="divide-y divide-line2">
              {approved.map((p) => (
                <li key={p.id} className="py-3 space-y-2">
                  {who(p)}
                  {p.id !== me.id && (
                    <div className="flex flex-wrap gap-2">
                      <label className="sr-only" htmlFor={`role-${p.id}`}>Role for {displayName(p)}</label>
                      <select id={`role-${p.id}`} value={p.role} disabled={busy(p)} className="flex-1 min-w-[8rem]"
                        onChange={(e) => setRole(p, e.target.value as Profile["role"])}>
                        <option value="user">User</option>
                        <option value="manager">Manager</option>
                        <option value="admin">Admin</option>
                      </select>
                      <Rename p={p} disabled={busy(p)} onSaved={(name) => {
                        setError("");
                        setNote(`${displayName(p)} is now called ${name}.`);
                        load();
                        announceProfileChange(); // chat names and faces reload
                      }} />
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
              <button type="button" className="text-sm font-semibold text-muted underline"
                onClick={() => setShowArchived((s) => !s)}>
                {showArchived ? "Hide" : "Show"} archived ({archived.length})
              </button>
              {showArchived && (
                <ul className="divide-y divide-line2 mt-1">
                  {archived.map((p) => (
                    <li key={p.id} className="py-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        {who(p)}
                        <span className="text-xs text-muted shrink-0">Archived {when(p.archived_at)}</span>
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

// Which parts plain users can see. Admins and managers always see all of it.
function WhatUsersSee() {
  const { features, refreshFeatures } = useMe();
  const [busy, setBusy] = useState<FeatureKey | null>(null);
  const [error, setError] = useState("");

  async function flip(key: FeatureKey, adminOnly: boolean) {
    setBusy(key);
    setError("");
    const { error } = await supabase.from("feature_access")
      .upsert({ key, admin_only: adminOnly, updated_at: new Date().toISOString() });
    if (error) setError(error.code === "PGRST205" || error.code === "42P01"
      ? "Run the v28 database update in Supabase first." : "Couldn't save. Try again.");
    await refreshFeatures();
    setBusy(null);
  }

  return (
    <section className="card p-4 space-y-3">
      <div>
        <h2>What users can see</h2>
        <p className="text-xs text-muted mt-1">Admin-only parts are hidden from users. Admins and managers always see everything.</p>
      </div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <ul className="divide-y divide-line2">
        {FEATURES.map((f) => {
          const adminOnly = features[f.key];
          return (
            <li key={f.key} className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold">{f.label}</div>
                <div className="text-xs text-muted">{f.note}</div>
              </div>
              <button type="button" role="switch" aria-checked={!adminOnly} disabled={busy === f.key}
                aria-label={`${f.label}: ${adminOnly ? "admin-only" : "everyone"}`}
                onClick={() => flip(f.key, !adminOnly)}
                className={"btn shrink-0 min-w-[7.5rem] " + (adminOnly ? "btn-ghost" : "btn-primary")}>
                {busy === f.key ? "…" : adminOnly ? "Admin-only" : "Everyone"}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Admin: change someone else's display name, in place.
function Rename({ p, disabled, onSaved }: { p: Profile; disabled?: boolean; onSaved: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(p.full_name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) return;
    setBusy(true);
    setError("");
    const out = await callApi("/api/accounts/manage", { action: "rename", userId: p.id, name: n })
      .catch(() => ({ error: "No connection." }) as any);
    setBusy(false);
    if (out.error) { setError(out.error); return; }
    setOpen(false);
    onSaved(n);
  }

  if (!open)
    return (
      <button type="button" className="btn btn-ghost flex-1" disabled={disabled}
        onClick={() => { setName(p.full_name); setError(""); setOpen(true); }}>Rename</button>
    );
  return (
    <form onSubmit={save} className="basis-full space-y-2 rounded-lg border border-line3 p-3">
      <label htmlFor={`rename-${p.id}`}>New name for {displayName(p)}</label>
      <input id={`rename-${p.id}`} value={name} maxLength={80} required autoFocus
        onChange={(e) => setName(e.target.value)} placeholder="Their name" />
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button className="btn btn-primary flex-1" disabled={busy || !name.trim() || name.trim() === p.full_name}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className="btn btn-ghost flex-1" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

// Admin: who has chat notifications on, and a button that emails everyone
// who doesn't. Emails go out only when the admin taps it and confirms.
function PushReminder() {
  const [status, setStatus] = useState<{ total: number; without: string[] } | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const out = await callApi<{ total: number; without: string[] }>("/api/accounts/manage", { action: "push-status" })
      .catch(() => ({ error: "No connection." }) as any);
    if (out.error) { setError(out.error); return; }
    setError("");
    setStatus({ total: out.total, without: out.without });
  }, []);
  useEffect(() => { load(); }, [load]);

  async function send() {
    setBusy(true);
    setError("");
    setNote("");
    const out = await callApi<{ sent?: number; of?: number }>("/api/accounts/manage", { action: "push-reminder" })
      .catch(() => ({ error: "No connection." }) as any);
    setBusy(false);
    if (out.error) { setError(out.error); return; }
    const sent = out.sent ?? 0;
    setNote(
      sent === 0 ? "Everyone already has notifications on, so nothing was sent."
      : out.of && sent < out.of ? `Emailed ${sent} of ${out.of}. The rest didn't send; try again later.`
      : `Emailed ${sent} ${sent === 1 ? "person" : "people"}.`,
    );
    load();
  }

  const n = status?.without.length ?? 0;
  return (
    <section className="card p-4 space-y-3">
      <h2>Chat notifications</h2>
      {!status && !error && <p className="text-sm text-muted">Checking…</p>}
      {status && (
        <p className="text-sm text-muted">
          {status.total - n} of {status.total} approved {status.total === 1 ? "leader has" : "leaders have"} notifications on.
        </p>
      )}
      {status && n > 0 && (
        <>
          <p className="text-xs text-muted">Not on yet: {status.without.join(", ")}</p>
          <div className="flex flex-wrap gap-2">
            <AskFirst label={busy ? "Sending…" : `✉️ Email the ${n} without them`} confirm="Yes, send" disabled={busy} onYes={send}
              prompt={`Email ${n} ${n === 1 ? "person" : "people"} asking them to turn on notifications so they can use Chat to its fullest? Each gets their own email.`} />
          </div>
        </>
      )}
      {status && n === 0 && <p className="text-xs text-muted">Everyone has them on.</p>}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {note && <p role="status" className="text-sm text-green-400">{note}</p>}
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
    <div className="basis-full space-y-2 rounded-lg border border-line3 p-3">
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
