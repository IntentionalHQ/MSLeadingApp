// POST /api/dev/login   LOCAL DEVELOPMENT ONLY
// Signs this computer's browser in as DEV_AUTO_LOGIN_EMAIL without an emailed
// code, so `npm run dev` opens the whole app (chat and accounts included),
// the way Scurry It Up skips sign-in on localhost.
//
// Three locks, all required:
//   1. NODE_ENV is "development". Vercel builds (chclead.com, the live site)
//      are "production", so this route always answers Not found there.
//   2. DEV_AUTO_LOGIN_EMAIL is set in .env.local (never committed).
//   3. The request is addressed to localhost / 127.0.0.1.
import { adminClient } from "@/lib/server/admin";

const notFound = () => Response.json({ error: "Not found" }, { status: 404 });

export async function POST(req: Request) {
  if (process.env.NODE_ENV !== "development") return notFound();
  const email = process.env.DEV_AUTO_LOGIN_EMAIL?.trim().toLowerCase();
  if (!email) return notFound();
  const host = (req.headers.get("host") ?? "").split(":")[0];
  if (host !== "localhost" && host !== "127.0.0.1") return notFound();

  let db;
  try { db = adminClient(); } catch { return notFound(); }

  // A one-time sign-in token, the same kind an emailed link carries. Nothing
  // is emailed; the browser trades it for a normal session straight away.
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data.properties?.hashed_token) return notFound();
  return Response.json({ token_hash: data.properties.hashed_token });
}
