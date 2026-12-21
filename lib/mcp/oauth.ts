// OAuth for the CHC Lead connector endpoint (/api/mcp): how ChatGPT proves WHO
// it is acting for. Same design as the Task OS connector.
//
// Supabase Auth is the authorization server (Authentication → OAuth Server in
// the dashboard). It runs authorize / token / PKCE; this app supplies the
// consent screen (/oauth/consent) and this resource-server half. Access tokens
// are ordinary Supabase user tokens plus a `client_id` claim, so the database
// client built from one runs under RLS as that person. No service-role key is
// involved on this path.
//
// THE RULES
//   - identity comes from the verified token, never from tool arguments;
//   - only user ids in CHC_MCP_OAUTH_USER_IDS get in, and they must still be
//     an approved admin; everyone else is refused;
//   - the token must carry `client_id`, i.e. it came from an OAuth grant. A
//     normal app session pasted somewhere is not a connector grant.
//
// Verification calls Supabase (`auth.getUser`) instead of checking the
// signature locally, so a revoked grant stops working at once.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const APP_LABEL = "CHC Lead";

export type OAuthIdentity = { userId: string; clientId: string };

export type OAuthVerdict =
  | { ok: true; identity: OAuthIdentity }
  // `invalid` → 401 (bad, expired, revoked, not an OAuth grant);
  // `forbidden` → 403 (a real grant, for someone who is not allowed in).
  | { ok: false; reason: "invalid" | "forbidden" };

function supabaseUrl(): string | null {
  return process.env.NEXT_PUBLIC_SUPABASE_URL || null;
}
function publicKey(): string | null {
  return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || null;
}

function idList(raw: string | undefined): string[] {
  return (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

// Empty or unset = the OAuth door is shut (fail closed).
export function allowedOAuthUserIds(): string[] { return idList(process.env.CHC_MCP_OAUTH_USER_IDS); }
// Second lock, REQUIRED: only grants issued to this exact app (ChatGPT's client id) are accepted.
export function allowedOAuthClientIds(): string[] { return idList(process.env.CHC_MCP_OAUTH_CLIENT_IDS); }

export function oauthConfigured(): boolean {
  // BOTH lists are required: the person AND the exact app (ChatGPT's client id from Supabase). Fails closed.
  return allowedOAuthUserIds().length > 0 && allowedOAuthClientIds().length > 0 && !!supabaseUrl() && !!publicKey();
}

export function authorizationServerUrl(): string | null {
  const url = supabaseUrl();
  return url ? `${url.replace(/\/+$/, "")}/auth/v1` : null;
}

// The token's payload, read AFTER Supabase has verified it. Never used to
// make a trust decision on an unverified token.
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const payload = JSON.parse(json);
    return payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// The pure decision, separate from the network call so every branch is tested.
export function judgeIdentity(
  verifiedUserId: string | null,
  claims: Record<string, unknown> | null,
  allowedUsers: readonly string[],
  allowedClients: readonly string[]
): OAuthVerdict {
  if (!verifiedUserId || !claims) return { ok: false, reason: "invalid" };
  if (claims.sub !== verifiedUserId) return { ok: false, reason: "invalid" };
  const clientId = typeof claims.client_id === "string" ? claims.client_id : "";
  if (!clientId) return { ok: false, reason: "invalid" };
  if (!allowedUsers.includes(verifiedUserId)) return { ok: false, reason: "forbidden" };
  if (allowedClients.length > 0 && !allowedClients.includes(clientId)) return { ok: false, reason: "forbidden" };
  return { ok: true, identity: { userId: verifiedUserId, clientId } };
}

export async function verifyOAuthBearer(token: string): Promise<OAuthVerdict> {
  const url = supabaseUrl();
  const key = publicKey();
  if (!url || !key || !token) return { ok: false, reason: "invalid" };
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  let userId: string | null = null;
  try {
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) return { ok: false, reason: "invalid" };
    userId = data.user.id;
  } catch {
    return { ok: false, reason: "invalid" };
  }
  return judgeIdentity(userId, decodeJwtPayload(token), allowedOAuthUserIds(), allowedOAuthClientIds());
}

// A database client that acts AS the token's user, so RLS (and the connector
// guard in supabase/v29_mcp_guard.sql), not this code, keeps it in its lane.
export function userScopedClient(token: string): SupabaseClient | null {
  const url = supabaseUrl();
  const key = publicKey();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

// Is this person still an approved admin? Read through the token itself (the
// guard lets a connector token read its OWN profile row and nothing else).
export async function isStillAdmin(db: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await db.from("profiles").select("role,status").eq("id", userId).maybeSingle();
  if (error || !data) return false;
  return data.role === "admin" && data.status === "approved";
}

// ── Discovery (RFC 9728) ────────────────────────────────────────────────
// A client that gets a 401 from /api/mcp reads the WWW-Authenticate header,
// fetches this document, and from it finds Supabase as the authorization
// server. The origin is the one the request came in on, never hardcoded.

export const MCP_PATH = "/api/mcp";
export const RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";

export function resourceMetadataUrl(origin: string): string {
  return `${origin}${RESOURCE_METADATA_PATH}${MCP_PATH}`;
}

export function protectedResourceMetadata(origin: string): Record<string, unknown> | null {
  const as = authorizationServerUrl();
  if (!as) return null;
  return {
    resource: `${origin}${MCP_PATH}`,
    authorization_servers: [as],
    bearer_methods_supported: ["header"],
    scopes_supported: ["openid", "email", "profile"],
    resource_name: `${APP_LABEL} lesson plans`,
  };
}

export function wwwAuthenticate(origin: string, error?: "invalid_token"): string {
  const parts = [`resource_metadata="${resourceMetadataUrl(origin)}"`];
  if (error) parts.push(`error="${error}"`);
  return `Bearer ${parts.join(", ")}`;
}
