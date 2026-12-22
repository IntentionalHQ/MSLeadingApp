// POST /api/accounts/manage  { action, userId }   (admins only)
//   approve  pending (requested, view-only) → approved, email them they're in
//   deny     delete a requested account's login completely
//   archive  approved → archived, and ban the login so it can't sign in
//   restore  archived → approved, un-ban (no email)
//   delete   permanently delete the login and profile (chat messages stay,
//            under the name they were sent with)
//   role     { role: 'user' | 'manager' | 'admin' } for an approved account
//   rename   { name } change someone else's display name
//
// Not about one account (no userId):
//   push-status    how many approved leaders have chat notifications on, and
//                  the names of those who don't
//   push-reminder  email each approved leader without notifications, asking
//                  them to turn them on. Only ever sent when an admin taps it.
//
// Runs with the service key, after checking the caller is an approved admin.
// The database rules (v22) already refuse archived people, even before their
// current login expires; the ban stops them getting a new one.
import { adminClient, appUrl, caller, SetupError, type Profile } from "@/lib/server/admin";
import { sendEmail, sendEmails } from "@/lib/server/email";
import type { SupabaseClient } from "@supabase/supabase-js";

const json = (body: unknown, status = 200) => Response.json(body, { status });
const FOREVER = "876000h"; // 100 years: Supabase's way of saying "banned until un-banned"
const nameOf = (p: Pick<Profile, "full_name" | "email">) => p.full_name.trim() || p.email.split("@")[0];

// Approved leaders with no phone or computer signed up for chat notifications.
async function withoutPush(db: SupabaseClient): Promise<{ total: number; missing: Profile[] } | null> {
  const [people, subs] = await Promise.all([
    db.from("profiles").select("*").eq("status", "approved"),
    db.from("push_subscriptions").select("user_id"),
  ]);
  if (people.error || subs.error) return null; // e.g. v26 not run yet
  const on = new Set((subs.data as { user_id: string }[]).map((s) => s.user_id));
  const all = people.data as Profile[];
  return { total: all.length, missing: all.filter((p) => !on.has(p.id)) };
}

export async function POST(req: Request) {
  let db;
  try { db = adminClient(); } catch (e) {
    if (e instanceof SetupError) return json({ error: "Not found" }, 404); // fail closed: no key, no admin actions
    throw e;
  }

  const me = await caller(req, db);
  // Same rule as Scurry It Up: anyone who isn't a verified admin gets "Not found",
  // so the route doesn't even admit it exists. Unverifiable = not an admin.
  if (!me || me.role !== "admin" || me.status !== "approved") return json({ error: "Not found" }, 404);

  let body: { action?: string; userId?: string; role?: string; name?: string };
  try { body = await req.json(); } catch { return json({ error: "Bad request." }, 400); }
  const { action, userId } = body;

  if (action === "push-status" || action === "push-reminder") {
    const out = await withoutPush(db);
    if (!out) return json({ error: "Couldn't read notification sign-ups. Is the v26 database update in?" }, 500);
    if (action === "push-status")
      return json({ ok: true, total: out.total, without: out.missing.map(nameOf).sort((a, b) => a.localeCompare(b)) });
    if (out.missing.length === 0) return json({ ok: true, sent: 0 });
    const settings = `${appUrl()}/settings`;
    const sent = await sendEmails(out.missing.map((p) => ({
      to: p.email,
      subject: "Turn on chat notifications in MS Leading",
      lines: [
        `Hi ${nameOf(p).split(" ")[0]}, please turn on notifications in MS Leading so you can use the Chat tab to its fullest.`,
        "With them on, your phone tells you the moment someone posts or @mentions you, so you don't miss plans, changes or prayer needs.",
        `On iPhone: open ${appUrl().replace(/^https?:\/\//, "")} in Safari, tap Share, then Add to Home Screen. Open MS Leading from your Home Screen, go to Settings, and tap Turn on under Notifications.`,
        "On Android or a computer: open MS Leading, go to Settings, and tap Turn on under Notifications.",
      ],
      button: { label: "Open Settings", url: settings },
    })));
    if (sent === 0) return json({ error: "The emails didn't send. Check that RESEND_API_KEY is set on the server." }, 500);
    return json({ ok: true, sent, of: out.missing.length });
  }

  if (!userId) return json({ error: "Missing account." }, 400);
  if (userId === me.id) return json({ error: "You can't change your own account here." }, 400);

  const { data: target } = await db.from("profiles").select("*").eq("id", userId).maybeSingle<Profile>();
  if (!target) return json({ error: "That account no longer exists." }, 404);

  const now = new Date().toISOString();

  switch (action) {
    case "approve":
    case "restore": {
      const { error } = await db.auth.admin.updateUserById(userId, { ban_duration: "none" });
      if (error) return json({ error: error.message }, 500);
      const upd = await db.from("profiles").update({ status: "approved", approved_at: now, archived_at: null }).eq("id", userId);
      if (upd.error) return json({ error: upd.error.message }, 500);
      let emailed = false;
      if (action === "approve") {
        const first = target.full_name.split(" ")[0] || "there";
        emailed = await sendEmail({
          to: target.email,
          subject: "You're in: MS Leading",
          lines: [
            `Hi ${first}, your MS Leading account is approved.`,
            "Chat, the calendar, your profile and editing are open to you now.",
            `Sign in with ${target.email}. We'll email you a code each time you sign in on a new device.`,
          ],
          button: { label: "Open MS Leading", url: appUrl() },
        });
      }
      return json({ ok: true, emailed });
    }

    case "archive": {
      const { error } = await db.auth.admin.updateUserById(userId, { ban_duration: FOREVER });
      if (error) return json({ error: error.message }, 500);
      const upd = await db.from("profiles").update({ status: "archived", archived_at: now }).eq("id", userId);
      if (upd.error) return json({ error: upd.error.message }, 500);
      return json({ ok: true });
    }

    case "deny":
      if (target.status !== "pending") return json({ error: "Only pending requests can be denied." }, 400);
    // falls through: denying a request deletes its login
    case "delete": {
      const { error } = await db.auth.admin.deleteUser(userId);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true }); // profile goes with it (on delete cascade)
    }

    case "role": {
      const role = body.role;
      if (role !== "user" && role !== "manager" && role !== "admin") return json({ error: "Unknown role." }, 400);
      if (target.status !== "approved") return json({ error: "Approve them first." }, 400);
      const { error } = await db.from("profiles").update({ role }).eq("id", userId);
      if (error) {
        // The Manager role arrives with the v28 database change.
        if (error.code === "23514") return json({ error: "Run the v28 database update in Supabase first." }, 400);
        return json({ error: error.message }, 500);
      }
      return json({ ok: true });
    }

    case "rename": {
      const name = (body.name ?? "").replace(/\s+/g, " ").trim();
      if (!name) return json({ error: "Type a name." }, 400);
      if (name.length > 80) return json({ error: "That name is too long (80 letters at most)." }, 400);
      const { error } = await db.from("profiles").update({ full_name: name }).eq("id", userId);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    default:
      return json({ error: "Unknown action." }, 400);
  }
}
