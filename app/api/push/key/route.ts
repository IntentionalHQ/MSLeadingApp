// POST /api/push/key  ->  { key }
//
// The app's public VAPID key: phones need it to sign up for notifications.
// It's public by design (it only identifies the app). Made and saved in the
// database the first time anyone asks (v31), unless Vercel env vars set it.
// POST, not GET, so nothing (the service worker, a CDN) keeps an old copy.
import { adminClient, SetupError } from "@/lib/server/admin";
import { vapidKeys } from "@/lib/server/push";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST() {
  let db;
  try { db = adminClient(); } catch (e) {
    if (e instanceof SetupError) return json({ error: "The server isn't set up for notifications." }, 503);
    throw e;
  }
  const keys = await vapidKeys(db);
  if (!keys) return json({ error: "Notifications aren't set up yet (run supabase/v31_push_self_setup.sql)." }, 503);
  return json({ key: keys.publicKey });
}
