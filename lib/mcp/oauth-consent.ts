// Pure rules for the OAuth consent screen (/oauth/consent). No browser or
// Supabase imports, so every branch is tested (scripts/test-mcp.mjs).
//
// A token from Supabase's OAuth server is an ordinary Supabase user token:
// whoever holds it acts as that person. So "Approve" must be strict.
//   1. Only admins can approve.
//   2. Only apps that return to ChatGPT's own host can be approved, so a
//      look-alike app can't receive the sign-in code.
// Denying is always allowed: it hands nothing out.

export const ALLOWED_REDIRECT_HOSTS: readonly string[] = ["chatgpt.com", "chat.openai.com"];

export function isAllowedRedirectUri(uri: string | null | undefined): boolean {
  if (!uri) return false;
  let u: URL;
  try { u = new URL(uri); } catch { return false; }
  if (u.protocol !== "https:") return false;
  if (u.username || u.password) return false;
  return ALLOWED_REDIRECT_HOSTS.includes(u.hostname.toLowerCase());
}

export type ConsentGate =
  | { kind: "missing-id" }
  | { kind: "not-admin" }
  | { kind: "untrusted-app" }
  | { kind: "ok" };

export function consentGate(input: {
  authorizationId: string | null;
  isAdmin: boolean;
  redirectUri: string | null;
}): ConsentGate {
  if (!input.authorizationId) return { kind: "missing-id" };
  if (!input.isAdmin) return { kind: "not-admin" };
  if (!isAllowedRedirectUri(input.redirectUri)) return { kind: "untrusted-app" };
  return { kind: "ok" };
}

// Supabase appends ?authorization_id=… to the configured Authorization Path.
export function readAuthorizationId(search: string): string | null {
  try {
    const id = new URLSearchParams(search).get("authorization_id");
    return id && /^[A-Za-z0-9._-]{1,200}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
