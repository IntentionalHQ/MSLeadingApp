import { NextRequest, NextResponse } from "next/server";
import { listTools, callTool } from "@/lib/mcp/tools";
import { guideInstructions } from "@/lib/mcp/guide";
import {
  APP_LABEL, isStillAdmin, oauthConfigured, userScopedClient, verifyOAuthBearer, wwwAuthenticate,
} from "@/lib/mcp/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/mcp: the CHC Lead connector. JSON-RPC 2.0 over streamable HTTP.
// ChatGPT signs in through Supabase's OAuth server (/oauth/consent), then calls
// this with the access token.
//
// ADMIN-ONLY, failing closed at every step:
//   1. connector not configured (no allowlist)  → 404, as if it didn't exist
//   2. no / bad / expired / revoked token       → 401 + WWW-Authenticate
//   3. real grant, person not on the allowlist  → 403
//   4. on the list but no longer an approved admin → 404
//   5. too many calls                           → JSON-RPC error
//   6. dispatch
// The database client runs AS the admin under RLS, and the connector guard
// (supabase/v29_mcp_guard.sql) keeps the token to the plan tables.

const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

// A brake on a runaway loop (per server instance), not a true rate limit.
const MAX_CALLS_PER_WINDOW = 240;
const WINDOW_MS = 60 * 60 * 1000;
let windowStart = Date.now();
let callsThisWindow = 0;
function underRateLimit(): boolean {
  const now = Date.now();
  if (now - windowStart > WINDOW_MS) { windowStart = now; callsThisWindow = 0; }
  callsThisWindow += 1;
  return callsThisWindow <= MAX_CALLS_PER_WINDOW;
}

const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });
const rpcError = (id: unknown, code: number, message: string) =>
  NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const rpcResult = (id: unknown, result: unknown) =>
  NextResponse.json({ jsonrpc: "2.0", id: id ?? null, result });

function unauthorized(origin: string, invalid: boolean) {
  return NextResponse.json(
    { error: invalid ? "invalid_token" : "unauthorized" },
    { status: 401, headers: { "WWW-Authenticate": wwwAuthenticate(origin, invalid ? "invalid_token" : undefined) } }
  );
}

// "Today" in the church's time zone (Pacific unless CHC_TIMEZONE says otherwise).
function today(): string {
  const tz = process.env.CHC_TIMEZONE || "America/Los_Angeles";
  try {
    return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: tz }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "America/Los_Angeles" }).format(new Date());
  }
}

export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

export async function POST(req: NextRequest) {
  if (!oauthConfigured()) return notFound();
  const origin = req.nextUrl.origin;
  const header = req.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!given) return unauthorized(origin, false);

  const verdict = await verifyOAuthBearer(given);
  if (!verdict.ok) {
    return verdict.reason === "forbidden"
      ? NextResponse.json({ error: "forbidden" }, { status: 403 })
      : unauthorized(origin, true);
  }
  const { userId, clientId } = verdict.identity;
  const db = userScopedClient(given);
  if (!db) return notFound();
  // Re-checked on EVERY call: losing the admin role closes the door at once.
  if (!(await isStillAdmin(db, userId))) return notFound();

  let body: { id?: unknown; method?: unknown; params?: unknown };
  try { body = await req.json(); } catch { return rpcError(null, -32700, "Parse error"); }
  const { id, method, params } = body;
  if (typeof method !== "string") return rpcError(id, -32600, "Invalid Request");
  if (method.startsWith("notifications/")) return new NextResponse(null, { status: 202 });

  if (method === "initialize") {
    const asked = (params as { protocolVersion?: string } | undefined)?.protocolVersion;
    return rpcResult(id, {
      protocolVersion: asked && PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: `${APP_LABEL} lesson plans`, version: "0.1.0" },
      instructions: guideInstructions(),
    });
  }
  if (method === "ping") return rpcResult(id, {});

  if (method === "tools/list") {
    return rpcResult(id, {
      tools: listTools().map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        annotations: { readOnlyHint: t.readOnly, destructiveHint: false, openWorldHint: false },
      })),
    });
  }

  if (method === "tools/call") {
    if (!underRateLimit()) return rpcError(id, -32000, "Too many calls in the last hour. Try again later.");
    const p = (params ?? {}) as { name?: unknown; arguments?: unknown };
    if (typeof p.name !== "string") return rpcError(id, -32602, "params.name is required");
    let out;
    try {
      out = await callTool(p.name, p.arguments, { db, userId, today: today() });
    } catch (err) {
      console.error(`[mcp] ${p.name} threw:`, err);
      return rpcError(id, -32603, `${APP_LABEL} could not complete that.`);
    }
    // Log who and what, not the content (plans can hold private notes).
    console.log(`[mcp] ${p.name} ok=${out.ok} client=${clientId} user=${userId}`);
    // A tool error goes INSIDE the result so the model can read it and adjust.
    return rpcResult(id, {
      content: [{ type: "text", text: JSON.stringify(out.payload, null, 2) }],
      ...(out.ok ? {} : { isError: true }),
    });
  }

  return rpcError(id, -32601, `Method not found: ${method}`);
}
