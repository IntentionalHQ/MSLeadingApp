// SERVER ONLY. Sending web push notifications, shared by the chat route
// (app/api/push/chat) and Settings' "Send a test" (app/api/push/test).
import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { appUrl } from "@/lib/server/admin";

export type Sub = { endpoint: string; user_id: string; p256dh: string; auth: string };

/** What the service worker (public/sw.js) reads from each push. */
export type PushPayload = {
  title: string;
  body: string;
  url: string;
  /** The recipient's unread chat count, for the app icon. Left out when unknown. */
  badge?: number;
};

type ServerConfig = { push_secret?: string; vapid_public_key?: string; vapid_private_key?: string };

// The push settings the database keeps for the server (v31). Empty before
// v31 runs.
async function serverConfig(db: SupabaseClient): Promise<ServerConfig> {
  const { data, error } = await db.rpc("push_server_config");
  return error || !data ? {} : (data as ServerConfig);
}

export type VapidKeys = { publicKey: string; privateKey: string };

/**
 * The app's VAPID key pair: from Vercel env vars if both are set, otherwise
 * the pair kept in the database (v31), made the first time it's needed.
 * Null when neither is possible (v31 not run).
 */
export async function vapidKeys(db: SupabaseClient): Promise<VapidKeys | null> {
  const envPub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const envPriv = process.env.VAPID_PRIVATE_KEY;
  if (envPub && envPriv) return { publicKey: envPub, privateKey: envPriv };
  let conf = await serverConfig(db);
  if (!conf.vapid_public_key || !conf.vapid_private_key) {
    const made = webpush.generateVAPIDKeys();
    const { data, error } = await db.rpc("push_save_vapid", { p_public: made.publicKey, p_private: made.privateKey });
    if (error || !data) return null;
    conf = data as ServerConfig; // the first pair ever saved, which may not be ours
  }
  return conf.vapid_public_key && conf.vapid_private_key
    ? { publicKey: conf.vapid_public_key, privateKey: conf.vapid_private_key }
    : null;
}

/** Gets the VAPID keys ready for sending. Returns false when there are none. */
export async function vapidReady(db: SupabaseClient): Promise<boolean> {
  const keys = await vapidKeys(db);
  if (!keys) return false;
  // The "subject" must be an https: address or mailto:. Apple's push service
  // turns away localhost, so a dev APP_URL falls back to the real site.
  const site = appUrl();
  const subject = /^https:\/\//.test(site) && !/localhost|127\.0\.0\.1/.test(site) ? site : "https://chclead.com";
  webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
  return true;
}

/** Secrets the database's calls may carry: Vercel's PUSH_WEBHOOK_SECRET and/or the database's own (v31). */
export async function webhookSecrets(db: SupabaseClient): Promise<string[]> {
  const conf = await serverConfig(db);
  return [process.env.PUSH_WEBHOOK_SECRET, conf.push_secret].filter((s): s is string => !!s);
}

/**
 * Each person's unread chat count (v29 chat_unread_for), for the icon badge.
 * Before v29 runs this is an empty map and pushes go out without a number.
 */
export async function unreadFor(db: SupabaseClient, userIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!userIds.length) return out;
  const { data, error } = await db.rpc("chat_unread_for", { p_users: userIds });
  if (error || !Array.isArray(data)) return out;
  for (const r of data as { user_id: string; unread: number }[]) out.set(r.user_id, r.unread ?? 0);
  return out;
}

export type SendResult = { sent: number; failed: number; removed: number; errors: string[] };

/** Sends to each subscription, and forgets phones that have switched push off. */
export async function sendToSubs(db: SupabaseClient, subs: Sub[], payloadFor: (s: Sub) => PushPayload): Promise<SendResult> {
  const gone: string[] = [];
  const errors: string[] = [];
  const results = await Promise.allSettled(subs.map((s) =>
    webpush.sendNotification(
      { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
      JSON.stringify(payloadFor(s)),
      { TTL: 60 * 60 * 24, urgency: "high" },
    ).catch((err: { statusCode?: number; body?: string }) => {
      // 404/410: that phone turned notifications off or the app was removed.
      if (err?.statusCode === 404 || err?.statusCode === 410) gone.push(s.endpoint);
      else {
        // Anything else (403 = wrong VAPID keys, 400 = bad request...) is a setup
        // problem worth seeing in the Vercel logs. The push service's host and
        // reply only: never the keys.
        const msg = `${new URL(s.endpoint).host}: ${err?.statusCode ?? "?"} ${String(err?.body ?? err).slice(0, 160)}`;
        errors.push(msg);
        console.error("[push] send failed", msg);
      }
      throw err;
    })
  ));
  if (gone.length) await db.from("push_subscriptions").delete().in("endpoint", gone);
  const sent = results.filter((r) => r.status === "fulfilled").length;
  return { sent, failed: subs.length - sent, removed: gone.length, errors };
}
