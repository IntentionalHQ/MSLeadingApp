// Requires a disposable LOCAL PostgreSQL server with permission to create a
// database and roles. Never uses the application's database environment variables.
import pg from "pg";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assistantOutlineRules } from "../lib/outlineRules.ts";
const host = process.env.GUIDE_TEST_SOCKET;
if (!host?.startsWith("/") || host.includes(",")) throw new Error("Set GUIDE_TEST_SOCKET to a disposable local PostgreSQL socket directory");
const db = "guide_test_" + process.pid;
const connect = async database => {
  const c = new pg.Client({ host, port: Number(process.env.GUIDE_TEST_PORT || 5432), database, user: process.env.USER });
  await c.connect();
  return c;
};
const control = await connect("postgres");
const clients = [];
const uid = crypto.randomUUID();
async function session(client, user = uid, admin = true) {
  const c = await connect(db);
  clients.push(c);
  await c.query("set role authenticated");
  await c.query("select set_config('test.claims',$1,false)", [JSON.stringify({ sub: user, client_id: client, admin })]);
  return async (action, args = {}) => (await c.query("select public.outline_rules($1,$2) as result", [action, args])).rows[0].result;
}
await control.query("create database " + db);
try {
  const c = await connect(db);
  clients.push(c);
  for (const role of ["anon", "authenticated"]) {
    if (!(await c.query("select from pg_roles where rolname=$1", [role])).rowCount) await c.query("create role " + role);
  }
  await c.query(`
    create schema auth;
    create function auth.jwt() returns jsonb language sql as $$select current_setting('test.claims')::jsonb$$;
    create function auth.uid() returns uuid language sql as $$select (auth.jwt()->>'sub')::uuid$$;
    create function public.is_admin() returns boolean language sql as $$select (auth.jwt()->>'admin')::boolean$$;
    create function public.is_approved() returns boolean language sql as $$select true$$;
  `);
  const sql = readFileSync(new URL("../supabase/v38_outline_guide.sql",import.meta.url), "utf8");
  await c.query(sql);
  const chat = await session("chat"), app = await session(null);
  const first = await chat("read");
  assert.equal(first.body, assistantOutlineRules().join("\n"));
  assert.equal((await chat("check", {guide_receipt:first.guide_receipt})).body, first.body);
  const proposal = {base:1, guide_receipt:first.guide_receipt, body:first.body+"\nAsk about timing.", summary:"Timing",reason:"Leave room for discussion"};
  const ref = ({ id, base, fingerprint }) => ({ id, base, fingerprint });
  const denied = ref(await chat("propose", proposal));
  await assert.rejects(chat("approve",denied), /app session/);
  await assert.rejects(chat("apply",denied), /approval/);
  await app("deny",denied);
  await assert.rejects(chat("apply",denied), /approval/);
  const revoked = ref(await chat("propose",proposal));
  await app("approve",revoked);
  await app("deny",revoked);
  await assert.rejects(chat("apply",revoked),/approval/);
  await assert.rejects(chat("propose",{...proposal,guide_receipt:undefined}),/latest/);
  const target = ref(await chat("propose",proposal));
  const other = await session(null,crypto.randomUUID());
  await assert.rejects(other("approve",target),/Wrong/);
  await assert.rejects(app("approve",{...target,fingerprint:"different"}),/Wrong/);
  assert.equal((await app("review")).pending[0].body,proposal.body);
  await app("approve",target);
  await assert.rejects(chat("apply",{...target,body:"swapped"}),/Unexpected/);
  await assert.rejects(chat("save",proposal),/app session/);
  await assert.rejects(chat("restore",proposal),/app session/);
  await assert.rejects((await session("other"))("apply",target),/Wrong/);
  const expired = ref(await chat("propose",proposal));
  await app("approve",expired);
  await c.query("update outline_guide.proposals set expires_at=now() where id=$1",[expired.id]);
  await assert.rejects(chat("apply",expired),/expired/);
  const stale = ref(await chat("propose",proposal));
  await app("approve",stale);
  assert.equal((await chat("apply",target)).version,2);
  await assert.rejects(chat("apply",target),/changed/);
  await assert.rejects(chat("apply",stale),/changed/);
  await assert.rejects(chat("check",proposal),/latest/);
  await c.query(sql);
  const fresh = await session("chat");
  assert.equal((await fresh("read")).body,proposal.body);
  const race = await Promise.allSettled([app("save",{base:2,body:"Edit A",summary:"A"}),other("save",{base:2,body:"Edit B",summary:"B"})]);
  assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
  assert.equal((await app("restore",{version:1,base:3})).body,first.body);
  assert.equal((await app("review")).history.length,4);
  assert.equal((await app("history",{version:2})).body,proposal.body);
  const reader = await session(null,uid,false);
  await assert.rejects(reader("save",proposal),/Admin/);
  assert.equal((await reader("read")).body,first.body);
  console.log("PASS approval, denial, isolation, expiry, tampering, replay, concurrent writes, new session, history and restore without lesson tables");
} finally {
  await Promise.all(clients.map(c => c.end()));
  await control.query("drop database " + db);
  await control.end();
}
