"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { storedSession, supabase } from "@/lib/supabase";
import { clearCache } from "@/lib/cache";
import { AppSkeleton } from "@/components/Skeleton";
import { MeContext, callApi, type Profile } from "@/lib/me";
import { DEFAULT_FEATURES, FEATURES, canUse, featureForPath, type FeatureKey, type FeatureMap } from "@/lib/features";

// Sign-in with an emailed code. Public sign-ups are OFF in Supabase, so only
// people with a login can get a code (shouldCreateUser: false). New people use
// "Request an account": the server makes them a login with a *pending*
// ("requested") profile and emails the admins. A requested person can sign in
// right away but only reaches the read-only Plans pages; approval unlocks the
// rest. The database refuses them chat and profile edits either way (v22).
// Archived people (also banned in Supabase) see only a "switched off" screen.
// Once signed in, the session is kept on the device and refreshed quietly.

const EMAIL_KEY = "msleading-last-email";
const ME_KEY = "msleading-me"; // last known profile, so a leader offline on Sunday isn't stuck
const RESEND_SECONDS = 60;
const REAL_LOGIN_KEY = "msleading-real-login"; // localhost only: "1" = show the real sign-in
const FEATURES_KEY = "msleading-features"; // last known admin-only switches (v28), for offline

// Running `npm run dev` on this computer? Then sign-in can be skipped, the way
// Scurry It Up does it. Never true on chclead.com or the live site: those are
// production builds, and the hostname check is a second lock.
function isLocalPreview(): boolean {
  return process.env.NODE_ENV === "development" &&
    typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname);
}

// Localhost only: ask the dev server for a one-time sign-in token and trade it
// for a real session. Returns false when auto sign-in isn't set up.
async function devAutoLogin(): Promise<boolean> {
  try {
    const res = await fetch("/api/dev/login", { method: "POST" });
    if (!res.ok) return false;
    const { token_hash } = await res.json();
    const { error } = await supabase.auth.verifyOtp({ token_hash, type: "magiclink" });
    return !error;
  } catch { return false; }
}

// Stand-in for "you" in the localhost preview. Not a real account: the
// database sees a visitor, so Chat and Accounts still need a real sign-in.
const LOCAL_PROFILE: Profile = {
  id: "local-preview", email: "local preview (not signed in)", full_name: "Local preview",
  role: "admin", status: "approved", requested_at: new Date(0).toISOString(), approved_at: null, archived_at: null,
};

type ProfileState = Profile | null | undefined; // undefined = still loading

export default function AuthGate({ children }: { children: React.ReactNode }) {
  // undefined = still checking the device for a saved session
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [profile, setProfile] = useState<ProfileState>(undefined);
  const [localPreview, setLocalPreview] = useState(false);
  const [legacy, setLegacy] = useState(false); // no profiles table yet (before v22): nowhere to save a name
  const [features, setFeatures] = useState<FeatureMap>(cachedFeatures);

  useEffect(() => {
    const wantsRealLogin = sessionStorage.getItem(REAL_LOGIN_KEY) === "1";
    // Open at once with the sign-in saved on this phone; it's renewed behind.
    // Waiting for the renewal left leaders on a blank screen on bad Wi-Fi.
    const saved = storedSession();
    if (saved) setSession(saved);
    supabase.auth.getSession().then(async ({ data }) => {
      // Localhost: sign in automatically as DEV_AUTO_LOGIN_EMAIL (see
      // app/api/dev/login) so the whole app works without an emailed code.
      // If that isn't set up, fall back to the not-signed-in preview.
      if (!data.session && isLocalPreview() && !wantsRealLogin) {
        const auto = await devAutoLogin();
        if (auto) return; // onAuthStateChange delivers the new session
        setLocalPreview(true);
      }
      setSession(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      // Signing out on localhost means "let me test the real sign-in":
      // don't sign straight back in automatically.
      if (event === "SIGNED_OUT" && isLocalPreview()) sessionStorage.setItem(REAL_LOGIN_KEY, "1");
      // "No session" while one is still saved here means the renewal couldn't
      // get through, not that they signed out.
      const now = s ?? (event === "SIGNED_OUT" ? null : storedSession());
      // Saved tab data (lib/cache) belongs to whoever was signed in.
      if (!now) clearCache();
      setSession(now);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;
  // The latest session, for refresh() without re-creating it on every token refresh.
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const refresh = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
    if (error) {
      // Before the v22 migration has run there's no profiles table: let
      // signed-in leaders straight in, the way it worked before.
      if (error.code === "PGRST205" || error.code === "42P01") {
        setLegacy(true);
        if (sessionRef.current) setProfile((p) => p ?? legacyProfile(sessionRef.current!));
        return;
      }
      // Offline or a hiccup: keep whoever is on screen rather than dropping
      // a signed-in leader onto the "Waiting for approval" screen.
      setProfile((p) => p ?? cachedProfile(userId) ?? null);
      return;
    }
    if (!data && !navigator.onLine) { setProfile((p) => p ?? cachedProfile(userId) ?? null); return; }
    if (data) localStorage.setItem(ME_KEY, JSON.stringify(data));
    else localStorage.removeItem(ME_KEY);
    // Keep the same object when nothing changed. A new one re-rendered every
    // page each time the app came back to the front, and pages whose loaders
    // depend on can() reloaded and wiped what the leader was typing (a kid's
    // care notes, for one).
    setProfile((prev) => (data && prev && same(prev, data) ? prev : (data as Profile) ?? null));
  }, [userId]);

  // Which parts the admin marked admin-only. Before v28 runs there's no
  // table: the starting values in lib/features.ts apply.
  const refreshFeatures = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase.from("feature_access").select("key, admin_only");
    if (error) { if (error.code === "PGRST205" || error.code === "42P01") setFeatures(DEFAULT_FEATURES); return; }
    const map = { ...DEFAULT_FEATURES };
    for (const r of (data ?? []) as { key: string; admin_only: boolean }[])
      if (r.key in map) map[r.key as FeatureKey] = r.admin_only;
    localStorage.setItem(FEATURES_KEY, JSON.stringify(map));
    setFeatures((prev) => (same(prev, map) ? prev : map));
  }, [userId]);

  useEffect(() => {
    if (!userId) { setProfile(undefined); return; }
    // Open straight away with the profile saved on this phone last time and
    // check it with the server in the background. (Every app open used to
    // show a blank screen until that round trip finished.) The database still
    // enforces approval and archiving on every read and write, and refresh()
    // swaps in the real profile, or the holding screen, a moment later.
    setProfile((p) => (p === undefined ? cachedProfile(userId) ?? undefined : p));
    refresh();
    refreshFeatures();
    // Re-check when they come back to the app: approval lets them in,
    // archiving puts them out, without a reload.
    const onFocus = () => { if (document.visibilityState === "visible") { refresh(); refreshFeatures(); } };
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [userId, refresh, refreshFeatures]);

  // Stable across re-renders, so pages can list can() in their effects'
  // dependencies without reloading (and losing input) when the app returns.
  const can = useCallback((key: FeatureKey) => !!profile && canUse(profile, features, key), [profile, features]);
  const me = useMemo(() => (session && profile ? { session, profile, refresh, features, refreshFeatures, can } : null),
    [session, profile, refresh, features, refreshFeatures, can]);

  if (session === undefined) return <AppSkeleton />;
  if (!session && localPreview) {
    const showSignIn = () => { sessionStorage.setItem(REAL_LOGIN_KEY, "1"); setLocalPreview(false); };
    return (
      <MeContext.Provider value={{
        session: null, profile: LOCAL_PROFILE, refresh: async () => {},
        features: DEFAULT_FEATURES, can: () => true, refreshFeatures: async () => {},
      }}>
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs bg-amber-900/90 text-amber-100">
          <span>Local preview, not signed in. Chat and Accounts need a real sign-in.</span>
          <button type="button" onClick={showSignIn} className="underline font-semibold shrink-0">Sign in</button>
        </div>
        {children}
      </MeContext.Provider>
    );
  }
  if (!session) return <SignedOut onSkip={isLocalPreview() ? async () => {
    sessionStorage.removeItem(REAL_LOGIN_KEY);
    if (!(await devAutoLogin())) setLocalPreview(true);
  } : undefined} />;
  if (profile === undefined) return <AppSkeleton />;
  if (!profile) return <Holding kind="pending" email={session.user.email ?? ""} onCheck={refresh} />;
  if (profile.status === "archived") return <Holding kind="archived" email={session.user.email ?? ""} onCheck={refresh} />;
  // Every account needs a name, not just an email. Requests already ask for
  // one; this catches older logins (and anyone whose name got blanked).
  // Requested people can't edit their profile yet, so only approved ones.
  if (!legacy && profile.status === "approved" && !profile.full_name.trim())
    return <AskName profile={profile} onSaved={refresh} />;
  return (
    <MeContext.Provider value={me!}>
      {profile.status === "pending"
        ? <ViewOnly>{children}</ViewOnly>
        : <FeatureGuard profile={profile} features={features}>{children}</FeatureGuard>}
    </MeContext.Provider>
  );
}

// Requested (not yet approved) accounts may only be on the Plans pages.
// Anything else sends them to /plans.
export const VIEW_ONLY_HOME = "/plans";
const viewOnlyAllowed = (path: string) => path === VIEW_ONLY_HOME || path.startsWith(VIEW_ONLY_HOME + "/");

function ViewOnly({ children }: { children: React.ReactNode }) {
  const path = usePathname() || "/";
  const router = useRouter();
  const ok = viewOnlyAllowed(path);
  useEffect(() => { if (!ok) router.replace(VIEW_ONLY_HOME); }, [ok, router]);
  return ok ? <>{children}</> : null;
}

// A page the admin marked admin-only sends users back to Today.
function FeatureGuard({ profile, features, children }: { profile: Profile; features: FeatureMap; children: React.ReactNode }) {
  const path = usePathname() || "/";
  const router = useRouter();
  const key = featureForPath(path);
  const ok = !key || canUse(profile, features, key);
  useEffect(() => { if (!ok) router.replace("/"); }, [ok, router]);
  return ok ? <>{children}</> : null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function cachedFeatures(): FeatureMap {
  if (typeof window === "undefined") return DEFAULT_FEATURES;
  try {
    const saved = JSON.parse(localStorage.getItem(FEATURES_KEY) ?? "null");
    if (!saved) return DEFAULT_FEATURES;
    return Object.fromEntries(FEATURES.map((f) => [f.key, typeof saved[f.key] === "boolean" ? saved[f.key] : f.adminOnly])) as FeatureMap;
  } catch { return DEFAULT_FEATURES; }
}

function cachedProfile(userId: string): Profile | null {
  try {
    const p = JSON.parse(localStorage.getItem(ME_KEY) ?? "null");
    return p?.id === userId ? p : null;
  } catch { return null; }
}

function legacyProfile(s: Session): Profile {
  return {
    id: s.user.id, email: s.user.email ?? "", full_name: "", role: "user", status: "approved",
    requested_at: s.user.created_at, approved_at: null, archived_at: null,
  };
}

function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("banned")) return "This account is switched off. Ask Kennen if that's a mistake.";
  if (m.includes("signup") || m.includes("not allowed") || m.includes("not found"))
    return "That email doesn't have an account yet. Request one below.";
  if (m.includes("rate") || m.includes("too many") || m.includes("seconds"))
    return "Too many tries. Wait a minute, then try again.";
  if (m.includes("expired") || m.includes("invalid"))
    return "That code didn't work. Check it, or send a new one.";
  return message;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-[100dvh] flex flex-col items-center justify-center px-6 py-10">
      <img src="/icon.svg" alt="" width={112} height={112} className="rounded-3xl mb-6" />
      <div className="card w-full max-w-sm p-5">{children}</div>
    </main>
  );
}

function SignedOut({ onSkip }: { onSkip?: () => void }) {
  const [mode, setMode] = useState<"signin" | "request">("signin");
  return (
    <>
      {mode === "signin"
        ? <SignIn onRequest={() => setMode("request")} />
        : <RequestAccount onBack={() => setMode("signin")} />}
      {onSkip && (
        <button type="button" onClick={onSkip}
          className="fixed bottom-3 inset-x-0 mx-auto w-fit text-xs text-amber-300 underline">
          Sign me in automatically (this computer only)
        </button>
      )}
    </>
  );
}

function SignIn({ onRequest }: { onRequest: () => void }) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [wait, setWait] = useState(0);

  useEffect(() => {
    setEmail(localStorage.getItem(EMAIL_KEY) ?? "");
  }, []);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    const addr = email.trim().toLowerCase();
    if (!addr) return;
    setBusy(true);
    setError("");
    const { error } = await supabase.auth.signInWithOtp({
      email: addr,
      options: { shouldCreateUser: false },
    });
    setBusy(false);
    if (error) { setError(friendly(error.message)); return; }
    localStorage.setItem(EMAIL_KEY, addr);
    setEmail(addr);
    setCode("");
    setStep("code");
    setWait(RESEND_SECONDS);
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    const token = code.replace(/\D/g, "");
    if (token.length < 6) return;
    setBusy(true);
    setError("");
    const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
    setBusy(false);
    if (error) setError(friendly(error.message));
    // On success onAuthStateChange swaps this screen for the app.
  }

  return (
    <Shell>
      {step === "email" ? (
        <form onSubmit={sendCode} className="space-y-4">
          <div>
            <h1>Sign in</h1>
            <p className="text-sm text-muted mt-1">We'll email you a code.</p>
          </div>
          <div>
            <label htmlFor="email">Email</label>
            <input
              id="email" type="email" inputMode="email" autoComplete="email" required autoFocus
              value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com"
            />
          </div>
          <button className="btn btn-primary w-full" disabled={busy || !email.trim()}>
            {busy ? "Sending…" : "Email me a code"}
          </button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-4">
          <div>
            <h1>Check your email</h1>
            <p className="text-sm text-muted mt-1">
              We sent a code to <span className="text-cream font-semibold">{email}</span>.
              It can take a minute. Check spam if it doesn't show.
            </p>
          </div>
          <div>
            <label htmlFor="code">Code</label>
            <input
              id="code" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={10}
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              placeholder="123456" className="text-center text-2xl tracking-[0.4em] font-semibold"
            />
          </div>
          <button className="btn btn-primary w-full" disabled={busy || code.length < 6}>
            {busy ? "Checking…" : "Sign in"}
          </button>
          <div className="flex justify-between text-sm">
            <button type="button" className="text-muted underline" onClick={() => { setStep("email"); setError(""); }}>
              Use a different email
            </button>
            <button type="button" className="text-muted underline disabled:no-underline disabled:opacity-60"
              disabled={wait > 0 || busy} onClick={() => sendCode()}>
              {wait > 0 ? `Resend in ${wait}s` : "Send a new code"}
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-red-400 mt-4">{error}</p>}
      {step === "email" && (
        <p className="text-sm text-muted mt-5 pt-4 border-t border-line2 text-center">
          New here?{" "}
          <button type="button" onClick={onRequest} className="text-cream font-semibold underline">
            Request an account
          </button>
        </p>
      )}
    </Shell>
  );
}

function RequestAccount({ onBack }: { onBack: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState(""); // hidden trap field for bots
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<"pending" | "approved" | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const out = await callApi<{ state: "pending" | "approved" }>("/api/accounts/request", {
      name: name.trim(), email: email.trim().toLowerCase(), website,
    }).catch(() => ({ error: "No connection. Try again when you're online." }) as any);
    setBusy(false);
    if (out.error) { setError(out.error); return; }
    localStorage.setItem(EMAIL_KEY, email.trim().toLowerCase());
    setDone(out.state);
  }

  if (done) {
    return (
      <Shell>
        <div className="space-y-4">
          {done === "approved" ? (
            <>
              <h1>You already have an account</h1>
              <p className="text-sm text-muted">Sign in with that email and we'll send you a code.</p>
            </>
          ) : (
            <>
              <h1>You're in</h1>
              <p className="text-sm text-muted">
                Sign in with that email to view the Sunday plans now. Kennen will
                approve your account soon to unlock chat, the calendar and the rest,
                and we'll email you when he does.
              </p>
            </>
          )}
          <button type="button" className="btn btn-primary w-full" onClick={onBack}>Sign in</button>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <h1>Request an account</h1>
          <p className="text-sm text-muted mt-1">You can view the plans right away. Kennen approves full access.</p>
        </div>
        <div>
          <label htmlFor="req-name">Your name</label>
          <input id="req-name" autoComplete="name" required autoFocus maxLength={80}
            value={name} onChange={(e) => setName(e.target.value)} placeholder="First and last name" />
        </div>
        <div>
          <label htmlFor="req-email">Email</label>
          <input id="req-email" type="email" inputMode="email" autoComplete="email" required
            value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        </div>
        <div aria-hidden className="absolute -left-[9999px] w-px h-px overflow-hidden">
          <label htmlFor="req-website">Website</label>
          <input id="req-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </div>
        <button className="btn btn-primary w-full" disabled={busy || !name.trim() || !email.trim()}>
          {busy ? "Sending…" : "Send request"}
        </button>
        <button type="button" className="text-sm text-muted underline w-full" onClick={onBack}>
          I already have an account
        </button>
      </form>
      {error && <p role="alert" className="text-sm text-red-400 mt-4">{error}</p>}
    </Shell>
  );
}

function AskName({ profile, onSaved }: { profile: Profile; onSaved: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const full = name.trim().replace(/\s+/g, " ");
    if (!full) return;
    setBusy(true);
    setError("");
    const { error } = await supabase.from("profiles").update({ full_name: full }).eq("id", profile.id);
    if (error) { setBusy(false); setError("Couldn't save your name. Try again."); return; }
    await onSaved();
  }

  return (
    <Shell>
      <form onSubmit={save} className="space-y-4">
        <div>
          <h1>What&apos;s your name?</h1>
          <p className="text-sm text-muted mt-1">
            So the team knows who <span className="text-cream font-semibold">{profile.email}</span> is in chat.
          </p>
        </div>
        <div>
          <label htmlFor="ask-name">Your name</label>
          <input id="ask-name" autoComplete="name" required autoFocus maxLength={80}
            value={name} onChange={(e) => setName(e.target.value)} placeholder="First and last name" />
        </div>
        <button className="btn btn-primary w-full" disabled={busy || !name.trim()}>
          {busy ? "Saving…" : "Continue"}
        </button>
        <button type="button" className="text-sm text-muted underline w-full" onClick={() => supabase.auth.signOut()}>
          Sign out
        </button>
      </form>
      {error && <p role="alert" className="text-sm text-red-400 mt-4">{error}</p>}
    </Shell>
  );
}

function Holding({ kind, email, onCheck }: { kind: "pending" | "archived"; email: string; onCheck: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Shell>
      <div className="space-y-4">
        {kind === "pending" ? (
          <>
            <h1>Waiting for approval</h1>
            <p className="text-sm text-muted">
              Your request for <span className="text-cream font-semibold">{email}</span> is in.
              Kennen will approve it soon, and we'll email you when you're in.
            </p>
          </>
        ) : (
          <>
            <h1>Account switched off</h1>
            <p className="text-sm text-muted">
              <span className="text-cream font-semibold">{email}</span> no longer has access.
              Ask Kennen if that's a mistake.
            </p>
          </>
        )}
        {kind === "pending" && (
          <button type="button" className="btn btn-primary w-full" disabled={busy}
            onClick={async () => { setBusy(true); await onCheck(); setBusy(false); }}>
            {busy ? "Checking…" : "Check again"}
          </button>
        )}
        <button type="button" className="btn btn-ghost w-full" onClick={() => supabase.auth.signOut()}>
          Sign out
        </button>
      </div>
    </Shell>
  );
}
