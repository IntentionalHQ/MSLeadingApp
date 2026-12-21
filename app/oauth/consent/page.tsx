"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useMe } from "@/lib/me";
import { consentGate, isAllowedRedirectUri, readAuthorizationId } from "@/lib/mcp/oauth-consent";

// /oauth/consent: Supabase's OAuth server sends the browser here when ChatGPT
// asks to connect. "Approve" hands ChatGPT a token that acts as this account,
// so see lib/mcp/oauth-consent.ts for why only an admin can approve, and only
// an app that returns to ChatGPT. This page sits inside the normal sign-in
// (AuthGate): if you're signed out, sign in and this page carries on.

type View =
  | { kind: "loading" }
  | { kind: "missing-id" }
  | { kind: "not-admin" }
  | { kind: "untrusted-app"; clientName: string }
  | { kind: "ready"; clientName: string; email: string }
  | { kind: "working" }
  | { kind: "error"; message: string };

export default function OAuthConsentPage() {
  const { profile } = useMe();
  const isAdmin = profile.role === "admin" && profile.status === "approved";
  const [view, setView] = useState<View>({ kind: "loading" });
  const [authorizationId, setAuthorizationId] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const id = readAuthorizationId(window.location.search);
      setAuthorizationId(id);
      const early = consentGate({ authorizationId: id, isAdmin, redirectUri: "https://chatgpt.com/" });
      if (early.kind === "missing-id") return setView({ kind: "missing-id" });
      if (early.kind === "not-admin") return setView({ kind: "not-admin" });

      const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id!);
      if (error || !data) {
        return setView({ kind: "error", message: "This request expired or was already used. Start the connection again from ChatGPT." });
      }
      // Already approved earlier: Supabase gives the redirect straight back.
      if (!("authorization_id" in data)) {
        if (!isAllowedRedirectUri(data.redirect_url)) return setView({ kind: "untrusted-app", clientName: "Unknown app" });
        setView({ kind: "working" });
        window.location.replace(data.redirect_url);
        return;
      }
      const gate = consentGate({ authorizationId: id, isAdmin, redirectUri: data.redirect_uri });
      if (gate.kind === "untrusted-app") return setView({ kind: "untrusted-app", clientName: data.client.name });
      setView({ kind: "ready", clientName: data.client.name || "An app", email: data.user.email || profile.email });
    })();
  }, [isAdmin, profile.email]);

  async function decide(approve: boolean) {
    if (!authorizationId) return;
    setView({ kind: "working" });
    const res = approve
      ? await supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true });
    if (res.error || !res.data?.redirect_url) {
      return setView({ kind: "error", message: "That didn't go through. Start the connection again from ChatGPT." });
    }
    // A deny always goes back to the app; an approve only to a host we trust.
    if (approve && !isAllowedRedirectUri(res.data.redirect_url)) {
      return setView({ kind: "error", message: "The app's return address changed, so nothing was sent." });
    }
    window.location.replace(res.data.redirect_url);
  }

  return (
    <div className="flex min-h-[70dvh] items-center justify-center">
      <div className="card w-full max-w-sm p-5 space-y-3">
        {(view.kind === "loading" || view.kind === "working") && <p className="text-sm text-muted">One moment…</p>}
        {view.kind === "missing-id" && (<>
          <h1 className="text-lg font-semibold">Nothing to approve</h1>
          <p className="text-sm text-muted">ChatGPT opens this page when it asks to connect to CHC Lead. Start there.</p>
        </>)}
        {view.kind === "not-admin" && (<>
          <h1 className="text-lg font-semibold">Not available on this account</h1>
          <p className="text-sm text-muted">Connecting ChatGPT is limited to CHC Lead administrators.</p>
        </>)}
        {view.kind === "untrusted-app" && (<>
          <h1 className="text-lg font-semibold">This app can&rsquo;t be approved</h1>
          <p className="text-sm text-muted">&ldquo;{view.clientName}&rdquo; would send your access somewhere that isn&rsquo;t ChatGPT, so CHC Lead won&rsquo;t approve it. If you didn&rsquo;t start this, deny it.</p>
          <button type="button" className="btn btn-ghost w-full" onClick={() => decide(false)}>Deny</button>
        </>)}
        {view.kind === "ready" && (<>
          <h1 className="text-lg font-semibold">Connect {view.clientName} to CHC Lead?</h1>
          <p className="text-sm text-muted">
            It will be able to read and edit lesson plans, sermon series, cue cards and game questions in the account {view.email}.
            It cannot delete anything, and it never sees Bible verse text.
          </p>
          <p className="text-sm text-muted">You can disconnect it any time in Settings.</p>
          <button type="button" className="btn btn-primary w-full" onClick={() => decide(true)}>Approve</button>
          <button type="button" className="btn btn-ghost w-full" onClick={() => decide(false)}>Deny</button>
        </>)}
        {view.kind === "error" && (<>
          <h1 className="text-lg font-semibold">Couldn&rsquo;t connect</h1>
          <p className="text-sm text-muted">{view.message}</p>
        </>)}
      </div>
    </div>
  );
}
