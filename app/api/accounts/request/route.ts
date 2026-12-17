// POST /api/accounts/request  { name, email, website }
// Someone asks for an account. Public sign-ups stay OFF in Supabase; instead
// the server creates the login here, the database trigger makes it a
// "pending" (requested) profile, and the admins get an email. The person can
// sign in with a code right away, but only sees the read-only Plans pages
// until an admin approves them.
import { adminClient, adminEmails, appUrl, SetupError, type Profile } from "@/lib/server/admin";
import { sendEmail } from "@/lib/server/email";

const json = (body: unknown, status = 200) => Response.json(body, { status });

// Every outcome a stranger could see gets the same answer, so the form can't
// be used to check whether an email belongs to a leader.
const DONE = { ok: true, state: "pending" as const };

// Most requests that may wait at once. Stops someone flooding the admins'
// inboxes with made-up emails; real people rarely hit it.
const MAX_WAITING = 20;

export async function POST(req: Request) {
  let body: { name?: string; email?: string; website?: string };
  try { body = await req.json(); } catch { return json({ error: "Bad request." }, 400); }

  // "website" is a hidden field people never see. Bots fill it in.
  if (body.website) return json(DONE);

  const name = (body.name ?? "").trim().slice(0, 80);
  const email = (body.email ?? "").trim().toLowerCase();
  if (!name) return json({ error: "Please add your name." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)
    return json({ error: "That email doesn't look right." }, 400);

  let db;
  try { db = adminClient(); } catch (e) {
    if (e instanceof SetupError) return json({ error: "Requests aren't switched on yet. Ask Kennen." }, 503);
    throw e;
  }

  const { data: existing } = await db.from("profiles").select("*").eq("email", email).maybeSingle<Profile>();
  if (existing) return json(DONE); // already has an account or already asked: no new email to the admins

  const { count: waiting } = await db.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pending");
  if ((waiting ?? 0) >= MAX_WAITING)
    return json({ error: "Too many requests are waiting right now. Ask Kennen directly." }, 429);

  const { data: created, error } = await db.auth.admin.createUser({
    email,
    email_confirm: true, // they prove the email is theirs when they sign in with the emailed code
    user_metadata: { full_name: name },
  });
  if (error || !created.user) {
    // A login exists with no profile (made before v22): give it a pending profile.
    const { data: list } = await db.auth.admin.listUsers({ perPage: 1000 });
    const user = list?.users.find((u) => u.email?.toLowerCase() === email);
    if (!user) {
      console.error("createUser failed:", error?.message);
      return json({ error: "Couldn't send the request. Try again in a minute." }, 500);
    }
    await db.from("profiles").upsert({ id: user.id, email, full_name: name, status: "pending" }, { onConflict: "id", ignoreDuplicates: true });
  } else {
    // The trigger made the profile; make sure the name is on it.
    await db.from("profiles").update({ full_name: name }).eq("id", created.user.id);
  }

  const admins = await adminEmails(db);
  if (admins.length) {
    await sendEmail({
      to: admins,
      subject: `New account request: ${name}`,
      lines: [
        `${name} (${email}) asked for an MS Leading account.`,
        "They can already sign in and view the plans. Approve them in Settings → Accounts to open chat, the calendar and editing, or deny to remove them.",
      ],
      button: { label: "Review the request", url: `${appUrl()}/settings#accounts` },
    });
  }
  return json(DONE);
}
