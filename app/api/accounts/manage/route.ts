// POST /api/accounts/manage  { action, userId }   (admins only)
//   approve  pending (requested, view-only) → approved, email them they're in
//   deny     delete a requested account's login completely
//   archive  approved → archived, and ban the login so it can't sign in
//   restore  archived → approved, un-ban (no email)
//   delete   permanently delete the login and profile (chat messages stay,
//            under the name they were sent with)
//   role     { role: 'user' | 'manager' | 'admin' } for an approved account
//
// Runs with the service key, after checking the caller is an approved admin.
// The database rules (v22) already refuse archived people, even before their
// current login expires; the ban stops them getting a new one.
import { adminClient, appUrl, caller, SetupError, type Profile } from "@/lib/server/admin";
import { sendEmail } from "@/lib/server/email";

const json = (body: unknown, status = 200) => Response.json(body, { status });
const FOREVER = "876000h"; // 100 years: Supabase's way of saying "banned until un-banned"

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

  let body: { action?: string; userId?: string; role?: string };
  try { body = await req.json(); } catch { return json({ error: "Bad request." }, 400); }
  const { action, userId } = body;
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
      await db.from("profiles").update({ status: "approved", approved_at: now, archived_at: null }).eq("id", userId);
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
      await db.from("profiles").update({ status: "archived", archived_at: now }).eq("id", userId);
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

    default:
      return json({ error: "Unknown action." }, 400);
  }
}
