# MS Leading App — Setup

Fast, cheap, single-leader Sunday-school app: Next.js + Supabase + Vercel.

## 1. Supabase (5 min)

1. Go to your project → SQL Editor.
2. Paste and Run `supabase/schema.sql`.
3. Paste and Run `supabase/seed_questions.sql` (404 Bible Baseball questions from your xlsx).

That's it — the schema seeds default Bears/Dinos teams and a Default Sunday Template.

## 2. Local dev

```bash
npm run dev
```

Open http://localhost:3000.

Env is in `.env.local`; both URL and publishable key are already set.

## 3. Deploy to Vercel

```bash
npx vercel      # first time: link the repo
npx vercel --prod
```

In the Vercel dashboard for the project, add these env vars (same as `.env.local`):

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

## Chat notifications and unread badges

Every new chat message makes the database call `/api/push/chat`, which sends
a notification (with that person's unread count for the app icon) to every
approved leader who turned notifications on, except the sender.

No keys to copy by hand: the database makes its own secret, and the app makes
its VAPID keys the first time they're needed and keeps them in the database's
private settings (v31).

1. SQL Editor: run `supabase/v26_push_notifications.sql`, `v27_chat_mentions_unread.sql`,
   `v29_chat_badges.sql` and `v31_push_self_setup.sql` (each is safe to re-run).
2. Vercel needs `SUPABASE_SERVICE_ROLE_KEY` (already there for accounts).
3. On a phone: Settings → Notifications → Turn on, then **Send a test**. It
   lists anything that's still missing.

The database calls `https://chclead.com/api/push/chat` (`push_url` in
`private.app_config`). If the site moves, update that row: an address that
redirects (for example to `www.`) silently drops every notification.

Optional: Vercel env vars `NEXT_PUBLIC_VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY`
and `PUSH_WEBHOOK_SECRET` still work and win if set. Changing the VAPID keys
later is fine: each device signs up again with the new key the next time the
app opens.

## Screens

| Path | Purpose |
| ---- | ------- |
| `/` | Dashboard |
| `/itineraries` | List all Sundays |
| `/itineraries/new` | Create Sunday (from template or previous) |
| `/itineraries/[id]/edit` | Itinerary Builder |
| `/itineraries/[id]/lead` | Leader Mode |
| `/itineraries/[id]/verse` | Memory Verse Check |
| `/itineraries/[id]/baseball` | Bible Baseball |
| `/itineraries/[id]/summary` | End-of-group summary |
| `/teams` | Teams & students, +/- points |
| `/summaries` | History of past Sundays |
| `/admin/questions` | Shared question bank (all games pull from here) |
| `/checkin` | Check-in: who's here, first-timers to follow up, kids we haven't seen lately (v29) |
| `/kids/[id]` | One kid: birthday, allergies, good-to-know notes, check-in history (v29) |
| `/prayer` | The leader team's prayer requests (v29) |

## Re-import questions later

Update the xlsx, then:

```bash
node scripts/import_questions.mjs "path/to/updated.xlsx"
```

Paste the regenerated `supabase/seed_questions.sql` into Supabase SQL Editor.

Or just edit questions in the app at `/admin/questions`.

## Adding a new game

The `questions` table is game-agnostic. Each game filters by whatever it needs (difficulty, format, tags). Use `question_game_uses(question_id, game_type, role)` if one question needs a different "role" in a different game.
