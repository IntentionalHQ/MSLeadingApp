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
- **Bible wall** (see `BIBLE_RULES.md`: ESV text may never reach any AI):
  - nothing under `lib/mcp`, `app/api/mcp`, `app/oauth`, `app/.well-known` may import
    Bible code or name a Bible key (`npm run test:mcp` scans for it);
  - the database guard blocks the token from every table except the open list, so a
    Bible cache table added later is closed to it (re-run v29 after adding tables);
  - tools take and return **references** ("John 3:16") only. Verse-wording fields
    (script of memory verse / memory verse check / bible reading sections) are hidden
    and refused; any text that looks like pasted Scripture (verse numbers like `[1]`,
    a publisher notice) is hidden on the way out and refused on the way in;
  - **Limit, stated plainly:** the filter catches text pasted from the Bible tab. It
    cannot tell that a leader *hand-typed* a verse into a note. If you do that, the
    assistant can read that note. Keep verse wording out of the free-text fields.
- Plans the assistant makes are **drafts**; it never marks one "ready", and editing a
  ready plan puts it back to draft. It does not edit templates or trashed items.

## Outline rules
`lib/outlineRules.ts` is the one copy of how a Sunday outline gets written. The
Excel template's READ ME FIRST page and the connector's `get_outline_rules` tool
are both built from it, so edit rules there. After changing a tool, press
**Refresh tools** in ChatGPT.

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
(it fails if the module's tables and the SQL disagree). Route every text field
through `lib/mcp/fieldKit.ts` so the Bible wall applies automatically.

## Known gaps
- v29 re-creates four app functions (push subscription save/remove, chat unread/mark read)
  with a connector-token check. If a later migration redefines them, keep that check.
- The Bible filter is a heuristic (see the limit above). Titles, notes, bullets and questions
  are all masked on the way out when they look like pasted Scripture, and long quotations are
  refused on the way in, but hand-typed verse text can't be recognised.
- Adding a section or card has no retry guard (a plan may legitimately have two Prayers).
- The per-hour call brake is per server instance, not a true rate limit.
- No undo; ChatGPT's write tools may run without an approval prompt.
