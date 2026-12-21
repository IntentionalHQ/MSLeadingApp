import { NextRequest, NextResponse } from "next/server";
import { oauthConfigured, protectedResourceMetadata } from "@/lib/mcp/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /.well-known/oauth-protected-resource[/api/mcp]: RFC 9728 metadata for
// the connector. ChatGPT calls /api/mcp, gets a 401 whose WWW-Authenticate
// header points here, reads `authorization_servers`, and goes to Supabase Auth
// to sign the person in. 404 while the connector is off, so an unconfigured
// deploy advertises nothing.
export async function GET(req: NextRequest) {
  if (!oauthConfigured()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const doc = protectedResourceMetadata(req.nextUrl.origin);
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(doc, {
    headers: { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" },
  });
}
