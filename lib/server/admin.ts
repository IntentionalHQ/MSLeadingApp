// SERVER ONLY. Never import this from a "use client" file: it uses the
// Supabase service role key, a master key that skips every database rule.
// The key lives in env vars (.env.local, Vercel), never in the repo.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export class SetupError extends Error {}

export function adminClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new SetupError("SUPABASE_SERVICE_ROLE_KEY is not set on the server.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const appUrl = () => (process.env.APP_URL || "https://chclead.com").replace(/\/$/, "");

export type Profile = {
  id: string;
  email: string;
  full_name: string;
  role: "user" | "manager" | "admin";
  status: "pending" | "approved" | "archived";
};

// Who is calling? Reads the signed-in person's access token from the
// Authorization header and returns their profile, or null.
export async function caller(req: Request, db: SupabaseClient): Promise<Profile | null> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  // The ChatGPT connector's token (it carries a client_id) is limited by the
  // database to the lesson-plan tables. These routes use the master key,
  // which skips those limits, so that token never counts as a caller here.
  if (jwtClientId(token)) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: p } = await db.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
  return (p as Profile) ?? null;
}

function jwtClientId(token: string): unknown {
  try {
    const part = token.split(".")[1] ?? "";
    return JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"))?.client_id ?? null;
  } catch { return null; }
}

export async function adminEmails(db: SupabaseClient): Promise<string[]> {
  const { data } = await db.from("profiles").select("email").eq("role", "admin").eq("status", "approved");
  return (data ?? []).map((r: { email: string }) => r.email).filter(Boolean);
}
