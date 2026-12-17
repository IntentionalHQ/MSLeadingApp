// POST /api/push/chat  { id }   (called by the database, not by people)
//
// Every new chat message makes the database (v26 trigger) call this route
// with the message id and a shared secret. We look the message up with the
// master key and send a push notification to every approved leader who
// turned notifications on, except whoever sent it. Anyone the message
// @mentions (v27) gets "<name> mentioned you" instead of just the name.
//
// Env (Vercel and .env.local):
//   PUSH_WEBHOOK_SECRET            must match push_secret in private.app_config
//   NEXT_PUBLIC_VAPID_PUBLIC_KEY   VAPID keys: the app's "return address" for
//   VAPID_PRIVATE_KEY              push, proving notifications come from us
//   SUPABASE_SERVICE_ROLE_KEY      already used by the accounts routes
import { timingSafeEqual } from "node:crypto";
import webpush from "web-push";
import { adminClient, appUrl, SetupError } from "@/lib/server/admin";

const json = (body: unknown, status = 200) => Response.json(body, { status });

function secretMatches(given: string | null): boolean {
  const want = process.env.PUSH_WEBHOOK_SECRET;
  if (!want || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

type Sub = { endpoint: string; user_id: string; p256dh: string; auth: string };

export async function POST(req: Request) {
  // Anyone without the secret gets "Not found", like the admin routes.
  if (!secretMatches(req.headers.get("x-push-secret"))) return json({ error: "Not found" }, 404);

  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return json({ error: "VAPID keys are not set on the server." }, 503);
  webpush.setVapidDetails(appUrl(), pub, priv);

  let db;
  try { db = adminClient(); } catch (e) {
    if (e instanceof SetupError) return json({ error: e.message }, 503);
    throw e;
  }

  let id: string | undefined;
  try { ({ id } = await req.json()); } catch { /* handled below */ }
  if (!id) return json({ error: "Missing message id." }, 400);

  const { data: msg } = await db.from("chat_messages")
    .select("*").eq("id", id).maybeSingle(); // "*": works before and after v27 adds mentions
  if (!msg) return json({ error: "No such message." }, 404);

  // Approved leaders only: an archived person's old phone gets nothing.
  const [{ data: subs }, { data: approved }] = await Promise.all([
    db.from("push_subscriptions").select("endpoint, user_id, p256dh, auth"),
    db.from("profiles").select("id").eq("status", "approved"),
  ]);
  const ok = new Set((approved ?? []).map((p: { id: string }) => p.id));
  const targets = ((subs ?? []) as Sub[]).filter((s) => ok.has(s.user_id) && s.user_id !== msg.user_id);

  const body = msg.body.length > 180 ? msg.body.slice(0, 177) + "…" : msg.body;
  const title = msg.is_bot ? `🤖 ${msg.sender_name}` : msg.sender_name || "MS School Leading";
  const mentioned = new Set<string>(Array.isArray(msg.mentions) ? msg.mentions : []);
  const payloadFor = (userId: string) => JSON.stringify({
    title: mentioned.has(userId) ? `${msg.sender_name || "Someone"} mentioned you` : title,
    body,
    url: "/chat",
  });

  const gone: string[] = [];
  const results = await Promise.allSettled(targets.map((s) =>
    webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payloadFor(s.user_id), { TTL: 60 * 60 * 24 })
      .catch((err: { statusCode?: number }) => {
        // 404/410: that phone turned notifications off or the app was removed.
        if (err?.statusCode === 404 || err?.statusCode === 410) gone.push(s.endpoint);
        throw err;
      })
  ));
  if (gone.length) await db.from("push_subscriptions").delete().in("endpoint", gone);

  const sent = results.filter((r) => r.status === "fulfilled").length;
  return json({ ok: true, sent, failed: targets.length - sent, removed: gone.length });
}
