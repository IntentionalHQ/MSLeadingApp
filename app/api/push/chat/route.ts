// POST /api/push/chat  { id }   (called by the database, not by people)
//
// Every new chat message makes the database (v26 trigger) call this route
// with the message id and a shared secret. We look the message up with the
// master key and send a push notification to every approved leader who
// turned notifications on, except whoever sent it. Anyone the message
// @mentions (v27) gets "<name> mentioned you" instead of just the name.
// Each notification carries that person's unread count (v29), which the
// service worker puts on the Home Screen app icon.
//
// Env (Vercel and .env.local):
//   PUSH_WEBHOOK_SECRET            must match push_secret in private.app_config
//   NEXT_PUBLIC_VAPID_PUBLIC_KEY   VAPID keys: the app's "return address" for
//   VAPID_PRIVATE_KEY              push, proving notifications come from us
//   SUPABASE_SERVICE_ROLE_KEY      already used by the accounts routes
import { timingSafeEqual } from "node:crypto";
import { adminClient, SetupError } from "@/lib/server/admin";
import { sendToSubs, unreadFor, vapidReady, type Sub } from "@/lib/server/push";

export const maxDuration = 30;

const json = (body: unknown, status = 200) => Response.json(body, { status });

function secretMatches(given: string | null): boolean {
  const want = process.env.PUSH_WEBHOOK_SECRET;
  if (!want || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  // Anyone without the secret gets "Not found", like the admin routes.
  if (!secretMatches(req.headers.get("x-push-secret"))) {
    if (!process.env.PUSH_WEBHOOK_SECRET) console.error("[push] PUSH_WEBHOOK_SECRET is not set on the server");
    return json({ error: "Not found" }, 404);
  }

  if (!vapidReady()) {
    console.error("[push] VAPID keys are not set on the server");
    return json({ error: "VAPID keys are not set on the server." }, 503);
  }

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
  if (!targets.length) return json({ ok: true, sent: 0, failed: 0, removed: 0 });

  const unread = await unreadFor(db, [...new Set(targets.map((s) => s.user_id))]);

  const text: string = msg.body ?? "";
  const body = text.length > 180 ? text.slice(0, 177) + "…" : text;
  const title = msg.is_bot ? `🤖 ${msg.sender_name}` : msg.sender_name || "MS School Leading";
  const mentioned = new Set<string>(Array.isArray(msg.mentions) ? msg.mentions : []);

  const out = await sendToSubs(db, targets, (s) => ({
    title: mentioned.has(s.user_id) ? `${msg.sender_name || "Someone"} mentioned you` : title,
    body,
    url: "/chat",
    badge: unread.get(s.user_id),
  }));
  return json({ ok: true, ...out });
}
