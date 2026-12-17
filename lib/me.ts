"use client";
import { createContext, useContext } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import type { FeatureKey, FeatureMap } from "@/lib/features";

export type Role = "user" | "manager" | "admin";
export type Status = "pending" | "approved" | "archived";

export type Profile = {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  status: Status;
  requested_at: string;
  approved_at: string | null;
  archived_at: string | null;
  avatar_path?: string | null; // v25: profile photo in Storage
  about?: string | null;       // v25: one short line about them
};

// session is null only in the localhost preview (see AuthGate), where nobody
// is signed in and the database treats the app as a visitor.
// features: which switchable parts are admin-only (v28); can(key) answers
// "may I see it?" for this person (admins and managers always may).
export type Me = {
  session: Session | null;
  profile: Profile;
  refresh: () => Promise<void>;
  features: FeatureMap;
  can: (key: FeatureKey) => boolean;
  refreshFeatures: () => Promise<void>;
};

export const MeContext = createContext<Me | null>(null);

// The signed-in person and their profile. Only usable inside AuthGate.
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe() used outside AuthGate");
  return me;
}

// Calls a server route with the signed-in person's login attached, so the
// server can check who is asking.
export async function callApi<T = any>(path: string, body: unknown): Promise<T & { error?: string }> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok && !out.error) out.error = `Something went wrong (${res.status}).`;
  return out;
}

export const displayName = (p: Pick<Profile, "full_name" | "email">) =>
  p.full_name.trim() || p.email.split("@")[0];
