// POST /api/push/test  { endpoint }   (approved leaders, from Settings)
//
// "Send a test": checks each piece notifications need, then sends one test
// notification to THIS device only. Returns a checklist so a leader (or the
// admin helping them) can see which piece is missing. Only says whether
// secrets are set, never what they are.
import { adminClient, caller, SetupError } from "@/lib/server/admin";
import { sendToSubs, unreadFor, vapidReady, type Sub } from "@/lib/server/push";

const json = (body: unknown, status = 200) => Response.json(body, { status });

export type Check = { ok: boolean; label: string; detail?: string };

type Status = {
  push_url: string | null;
  has_secret: boolean;
  pg_net: boolean;
  trigger: boolean;
  recent: { created: string; status_code: number | null; timed_out: boolean | null; error_msg: string | null }[];
};

export async function POST(req: Request) {
  let db;
  try { db = adminClient(); } catch (e) {
    if (e instanceof SetupError) return json({ error: "The server's Supabase key isn't set up yet." }, 503);
    throw e;
  }
  const me = await caller(req, db);
  if (!me || me.status !== "approved") return json({ error: "Not found" }, 404);

  let endpoint: string | undefined;
  try { ({ endpoint } = await req.json()); } catch { /* handled below */ }
  if (!endpoint) return json({ error: "This device has no notification address yet. Turn notifications on first." }, 400);

  const checks: Check[] = [];
  const add = (ok: boolean, label: string, detail?: string) => { checks.push({ ok, label, detail }); return ok; };

  // 1. Server settings (Vercel env vars).
  const vapid = add(vapidReady(), "Server has its notification keys",
    "Set NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY on Vercel, then redeploy.");
  add(!!process.env.PUSH_WEBHOOK_SECRET, "Server has the database's secret",
    "Set PUSH_WEBHOOK_SECRET on Vercel (the same value as push_secret in the database), then redeploy.");

  // 2. Database settings (v26 config, checked through v29).
  const { data: st, error: stErr } = await db.rpc("push_setup_status");
  if (stErr) {
    add(false, "Database push check",
      "Run supabase/v26_push_notifications.sql, then v29_chat_badges.sql, in the Supabase SQL Editor.");
  } else {
    const s = st as Status;
    add(s.pg_net && s.trigger, "Database calls the app on each new message",
      "Run supabase/v26_push_notifications.sql in the Supabase SQL Editor.");
    add(!!s.push_url && s.has_secret, "Database knows where to call",
      "Set push_url and push_secret in private.app_config (see the end of v26_push_notifications.sql).");
    if (s.push_url) {
      const here = new URL(req.url).host;
      let there = "";
      try { there = new URL(s.push_url).host; } catch { /* shown below */ }
      // On localhost the database still calls the live site, which is expected.
      if (!here.startsWith("localhost") && !here.startsWith("127.")) {
        add(there === here, "Database calls this site",
          `It calls ${s.push_url}. It should be https://${here}/api/push/chat (an address that redirects won't work).`);
      }
    }
    const last = s.recent?.[0];
    if (last) {
      const good = !last.timed_out && !last.error_msg && last.status_code !== null && last.status_code < 300;
      add(good, "Database's last call to the app worked",
        last.timed_out ? "It timed out." :
        last.error_msg ? last.error_msg :
        last.status_code === 404 ? "The app said Not found: the secret doesn't match PUSH_WEBHOOK_SECRET, or push_url is wrong." :
        `The app answered ${last.status_code}.`);
    }
  }

  // 3. This device.
  const { data: row } = await db.from("push_subscriptions")
    .select("endpoint, user_id, p256dh, auth").eq("endpoint", endpoint).maybeSingle<Sub>();
  const saved = add(!!row && row.user_id === me.id, "This device is signed up for your account",
    "Turn notifications off and on again on this device.");

  if (vapid && saved && row) {
    const unread = await unreadFor(db, [me.id]);
    const out = await sendToSubs(db, [row], () => ({
      title: "Test notification",
      body: "Notifications work on this device. 🎉",
      url: "/settings",
      badge: unread.get(me.id),
    }));
    add(out.sent === 1, "Test notification sent",
      out.removed ? "This device's push address has expired. Turn notifications off and on again." : out.errors[0] ??
        "The push service refused it.");
  }

  return json({ ok: checks.every((c) => c.ok), checks });
}
