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

/** Sets up the VAPID keys. Returns false when they're missing on the server. */
export function vapidReady(): boolean {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  // The "subject" must be an https: address or mailto:. Apple's push service
  // turns away localhost, so a dev APP_URL falls back to the real site.
  const site = appUrl();
  const subject = /^https:\/\//.test(site) && !/localhost|127\.0\.0\.1/.test(site) ? site : "https://chclead.com";
  webpush.setVapidDetails(subject, pub, priv);
  return true;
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
