"use client";
import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

// Sign-in with an emailed code. Only leaders already added in Supabase
// (Authentication → Users) can sign in: shouldCreateUser is off, so a stranger
// who types their email gets a polite "not on the list" instead of an account.
// Once signed in, the session is kept on the device and refreshed quietly.

const EMAIL_KEY = "msleading-last-email";
const RESEND_SECONDS = 60;

export default function AuthGate({ children }: { children: React.ReactNode }) {
  // undefined = still checking the device for a saved session
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return null;
  if (!session) return <SignIn />;
  return <>{children}</>;
}

function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("signup") || m.includes("not allowed") || m.includes("not found"))
    return "That email isn't set up as a leader yet. Ask Kennen to add you.";
  if (m.includes("rate") || m.includes("too many") || m.includes("seconds"))
    return "Too many tries. Wait a minute, then try again.";
  if (m.includes("expired") || m.includes("invalid"))
    return "That code didn't work. Check it, or send a new one.";
  return message;
}

function SignIn() {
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
    <main className="min-h-[100dvh] flex flex-col items-center justify-center px-6 py-10">
      <img src="/icon.svg" alt="" width={112} height={112} className="rounded-3xl mb-6" />
      <div className="card w-full max-w-sm p-5">
        {step === "email" ? (
          <form onSubmit={sendCode} className="space-y-4">
            <div>
              <h1>Sign in</h1>
              <p className="text-sm text-[#9fb0d3] mt-1">We'll email you a code.</p>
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
              <p className="text-sm text-[#9fb0d3] mt-1">
                We sent a code to <span className="text-[#e6ecf5] font-semibold">{email}</span>.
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
              <button type="button" className="text-[#9fb0d3] underline" onClick={() => { setStep("email"); setError(""); }}>
                Use a different email
              </button>
              <button type="button" className="text-[#9fb0d3] underline disabled:no-underline disabled:opacity-60"
                disabled={wait > 0 || busy} onClick={() => sendCode()}>
                {wait > 0 ? `Resend in ${wait}s` : "Send a new code"}
              </button>
            </div>
          </form>
        )}
        {error && <p role="alert" className="text-sm text-red-400 mt-4">{error}</p>}
      </div>
    </main>
  );
}
