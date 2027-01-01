# ChatGPT connector (CHC Lead)

Lets ChatGPT read and edit **lesson plans, sermon series, cue cards and game
questions** from a normal chat. **Admin only.** Modeled on the Task OS connector
(`GitHub/task-os/docs/mcp-integration-plan.md` §16).

## How it works
1. ChatGPT calls `POST /api/mcp`. No token → `401` with a header pointing at
   `/.well-known/oauth-protected-resource/api/mcp`.
2. That document names Supabase Auth as the sign-in server. Supabase sends the
   browser to `/oauth/consent`, which only an **admin** can approve, and only for
   an app that returns to `chatgpt.com`.
3. ChatGPT gets a token (an ordinary Supabase user token plus a `client_id`).
4. Every call: Supabase verifies the token (revoked = refused at once) → the user
   id must be in `CHC_MCP_OAUTH_USER_IDS` → the person must **still be an approved
   admin** (checked every call) → tools run as that user under RLS.

## Rules that never bend
- **Admin only**, at four layers: consent screen, allowlist, per-call admin check,
  and the Settings card is shown to admins only.
- **Nothing is deleted.** No delete tools, and `supabase/v29_mcp_guard.sql` makes
  the database refuse a delete (or a trash) from a connector token.
- **Bible text** is copied only from what the leader pastes into the chat, never written
  from memory. The app no longer uses any publisher API.
- Plans the assistant makes are **drafts**; it never marks one "ready", and editing a
  ready plan puts it back to draft. It does not edit templates or trashed items.

## Service times
New Sundays default to 9:00 AM and 11:00 AM on one outline. Both
`create_plan` and `update_plan` accept up to six local times in `service_times`.
Read `get_plan` before editing, then pass the full list to keep, such as
`["11:00 AM"]` to remove the 9:00 service. Use `[]` to clear all starts.
The server sorts and deduplicates times and returns `plan.service_times`.
Omitting both time fields on update leaves the schedule alone.

Legacy `start_time` alone sets the first field and leaves later services intact.
Don't send both fields. To see the 11:00 schedule, call `get_plan` with
`plan_id` and `service_time: "11:00 AM"`. Section `starts_at` values follow
`selected_service_time`, which defaults to the earliest saved time.

Multiple starts require the existing `supabase/v37_service_times.sql`.
Without it, explicitly supply one service or no times.

## Outline preparation guide

Keep the working connector on its current release until the following checks pass.
Use an isolated preview host, OAuth client and disposable database. Confirm the
connector URL and Supabase project for each environment before activation.
A missing v38 function or stale API cache blocks guide reads, Excel downloads
and connector plan writes. Never substitute a built-in guide on a failed read.

On a fresh database the seed follows December 27, 2026. For an existing guide,
read its latest version and compare the seed with local instructions. Propose
only the relevant differences through the review flow below. Re-running SQL
will not replace a leader's guide. Before routing any users, verify the eight
steps via get_outline_rules and a fresh workbook, then create and update a
synthetic draft using its current receipt. Confirm a stale receipt fails.
Keep the previous release serving users if these checks fail. Production
migration, release and connector refresh require separate coordination.

Review and install `supabase/v38_outline_guide.sql` on the intended database
before enabling these tools. It requires v22 account functions. It seeds the
shared CHC guide once from the eight-step Sunday preparation process. Reapplying the
migration leaves later versions intact. No lesson records change.

The database is the source for Settings, `get_outline_rules` and new Excel
downloads. If it cannot be read, those features and connector plan writes
stop with an error. There is no fallback to a potentially outdated prompt.
The code in `lib/outlineRules.ts` is the original seed fixture for tests only.
Fixed safeguards in `lib/outlineGuide.ts` apply to every version.

1. Refresh tools on the connector pointing to the updated deployment.
   Start each planning conversation with `get_outline_rules`. Send its
   `guide_receipt` on every connector plan write. Receipts last two hours
   and are scoped to the user, OAuth client and current guide version.
2. Call `propose_outline_rules` with the version as `base`, receipt,
   summary, reason and exact changes. Explain the reason and show both
   passages. A proposal has no effect until approved and applied.
3. The proposing admin signs in to CHC Lead and opens **Settings → Outline
   preparation guide**. Review and approve, decline or revoke. OAuth
   clients cannot do this. Proposals expire after 24 hours.
4. Call `apply_outline_rules` with only the proposal id, base and fingerprint.
   The database applies the stored text once. Check `get_outline_rules`
   again. A conflicting edit requires a fresh proposal and approval.

Admins can also edit, review, save and restore here. Restoring appends a new
version. Ordinary approved users can read the current guide for Excel only.
Changes apply across this church's shared instance. Existing downloads are
snapshots. Refresh tools after schema changes, not after each guide edit.

To run the database tests with an isolated PostgreSQL cluster, set
`GUIDE_TEST_SOCKET` to its local Unix socket directory and optionally
`GUIDE_TEST_PORT`, then run `node scripts/test-guide.mjs`. The test creates
a temporary database and creates the anon and authenticated roles if absent.

## Setup, in order (Kennen)
1. **Supabase → Authentication → OAuth Server:** turn it on, set Authorization Path to
   `/oauth/consent`. Leave dynamic client registration **OFF** (it lets anyone register a look-alike app) and
   register ChatGPT as a manual public client named "ChatGPT" (PKCE, no secret); its redirect
   URI is the `https://chatgpt.com/connector/oauth/…` address ChatGPT shows when you add the connector.
2. **Supabase SQL editor:** run `supabase/v29_mcp_guard.sql`. It stops with an error
   if any table has row security off. Re-run it after any migration that adds a table.
3. **Vercel → Environment Variables (both required, or the connector stays off):**
   `CHC_MCP_OAUTH_USER_IDS` = the admin's Supabase user id (Authentication → Users), and
   `CHC_MCP_OAUTH_CLIENT_IDS` = the client id of the ChatGPT app you registered in step 1.
   Optional: `CHC_TIMEZONE` (default `America/Los_Angeles`). Redeploy.
4. **ChatGPT → Settings → Connectors / Plugins → add a custom MCP server:** URL
   `https://<the app's address>/api/mcp`, authentication OAuth. If ChatGPT can't
   register itself, use "User-Defined OAuth Client" with the client id from step 1;
   its redirect URI is the `https://chatgpt.com/connector/oauth/…` address ChatGPT shows.
5. Test: ask ChatGPT to list your plans, then create a draft plan, then read it back.
6. Disconnect any time: Settings → ChatGPT connection → Disconnect.

## Adding a part of the app later
New file `lib/mcp/stacks/<name>.ts` exporting a `StackModule` (with its `tables`),
register it in `lib/mcp/stacks/index.ts`, add its tables to `open_tables` in
`supabase/v29_mcp_guard.sql` with a no-delete policy, and run `npm run test:mcp`
(it fails if the module's tables and the SQL disagree). Check fields with
`lib/mcp/fieldKit.ts`.

## Known gaps
- v29 re-creates four app functions (push subscription save/remove, chat unread/mark read)
  with a connector-token check. If a later migration redefines them, keep that check.
- Adding a section or card has no retry guard (a plan may legitimately have two Prayers).
- The per-hour call brake is per server instance, not a true rate limit.
- No undo; ChatGPT's write tools may run without an approval prompt.
