# Performance audit: load speed and tab switching

December 2026, against `main` at v28 (`805ad07`). Branch: `claude/perf-audit-d5b2ce`.

The app is a phone-first PWA: every page is a client component behind `AuthGate`, data comes straight from Supabase in the browser, and a service worker (`public/sw.js`) handles offline. Most of the slowness a leader feels comes from that setup, not from heavy code. Each tab tap mounted a fresh page that started empty and waited for Supabase, the app waited on a network round trip before drawing anything, and the service worker could turn tab taps into full page reloads.

Ranked by how much a leader on a phone feels it. **Fixed** items are on this branch; the rest are recommendations.

| # | Problem | Impact | Status |
|---|---------|--------|--------|
| 1 | Service worker served Next's page data (RSC) cache-first, forever | High: after any deploy, tab taps could become full page reloads | **Fixed** |
| 2 | Blank screen on every app open until the profile query answered | High: every cold open | **Fixed** |
| 3 | Every tab started empty and refetched before showing anything | High: every tab switch | **Fixed** |
| 4 | Score bar polled Supabase every 2 s, once per score view | High: battery and data, free-tier load | **Fixed** (needs SQL) |
| 5 | Plans and Cards lists waited for a DELETE before reading | Medium: every visit to those tabs | **Fixed** |
| 6 | Edit and Lead screens made two reads one after the other | Medium: opening a Sunday | **Fixed** |
| 7 | Lists flashed "No Sundays yet" / "No past seasons" while loading | Medium: looks broken | **Fixed** (skeletons) |
| 8 | Admin badge count ran a query on every page change | Low | **Fixed** |
| 9 | Lead screen re-renders the whole page every second | Low to medium | Recommended |
| 10 | Score writes race (`total_score + delta` from a stale value) | Correctness, not speed | Recommended (PLAN 0.2) |
| 11 | Service worker cache grows without limit | Low | Recommended |
| 12 | Offline banner checks IndexedDB every 3 s | Low | Recommended |
| 13 | Cards list downloads every card's `deck_id` to count cards | Low | Recommended |
| — | Section editor saved on every keystroke (PLAN 0.4) | — | Already fixed on `main`: fields save on blur |
| — | `xlsx` (about 400 KB) in the bundle | — | Already fixed on `main`: `import("xlsx")` only when you download or upload a file |

## Details

### 1. Service worker kept stale page data (fixed)

`sw.js` (v5) treated every same-origin GET that wasn't a full page load as a static asset: cache-first, never refreshed. That includes the RSC requests Next makes on every in-app navigation (`?_rsc=…`). Next 16 checks the build ID in that payload (`fetch-server-response.js`: `if (… flightResponse.b !== getNavigationBuildId()) return doMpaNavigation(…)`). After a deploy, every saved payload has the old build ID, so each tab tap to a screen visited before the deploy did a **full page reload**. The reload fetched fresh HTML (network-first), and the next tab tap hit another stale payload and reloaded again, until `CACHE` was bumped by hand.

Fix (`public/sw.js`, cache `msleading-v6`, which also drops v5's stale entries):
- `/_next/static/*` (hashed file names) stays cache-first.
- Pages and RSC payloads are network-first, with the saved copy used when offline **or when the network hangs for more than 4 s** (bad church Wi-Fi), so offline Leader Mode keeps working.
- Router prefetches pass straight through (Next keeps them in memory).
- Icons, manifest and other public files: saved copy at once, refreshed in the background.
- `/api/*` is never cached.
- Supabase reads that fail with nothing saved now get a `504` error instead of a fake empty `[]`. The fake list told every screen "no Sundays, no teams", so a phone offline (or on a dead Wi-Fi) would replace the data it had saved with empty lists. With an error, screens keep what they have. `504` rather than `503` because supabase-js retries 503s, and the service worker has already tried the network.
- Fixed a race where the Supabase branch cloned a response after it might already have been read.

### 2. Blank screen until the profile loads (fixed)

`AuthGate` rendered `null` until `profiles` answered, on every open, even though it already saved the profile to `localStorage` for offline use. It now opens with the saved profile and checks with the server in the background (`refresh()` swaps in the real profile or the holding screen). The database still enforces approval and archiving on every read and write, so an archived account that briefly sees the shell can't read or change anything. While the saved session is being read, the app shows a skeleton (header and card shapes) instead of a black screen.

### 3. Tabs refetch from scratch (fixed)

New `lib/cache.ts`: `useCachedState(key, initial)` is `useState` that keeps its value in memory and `localStorage`. Pages show what they showed last time on the first render, and their existing `load()` replaces it with fresh rows a moment later. Loading and saving logic didn't change. Cleared on sign-out. Applied to:
- Today: hero card, calendar (per month, plus events and day tiles), score card
- Plans: Sundays list, Cue Cards list, Sermons, History, read-only Plans
- Tools: Teams (season, scores, roster, history)

Failed reads (offline) now keep what's on screen instead of replacing it with an empty list.

Not cached: Chat (task #1's area; it has its own Realtime feed), the editors (they must show the live row), and the games (task #4).

### 4. Score bar polling (fixed, run the SQL)

`useTeams()` polled `teams` every 2 seconds per mounted score view (ScoreBar on Lead, games and Verse Check; ScoreCard on Today). That's about 1,800 requests an hour per open phone. It's now one shared store for the whole app:
- one Supabase Realtime subscription on `teams` (needs `supabase/v29_perf_realtime_teams.sql`, which adds `teams` to the `supabase_realtime` publication),
- a 20-second poll as a safety net (and the only source until that SQL runs),
- a refresh when the app comes back to the front, and on a `teams-changed` event (Teams page fires it after adding points),
- the connection stays open 5 s after the last score view unmounts, so switching screens doesn't reconnect,
- last known scores are saved, so the bar shows numbers at once.

### 5. DELETE before read on Plans and Cards (fixed)

Both lists ran `purgeOld()` (deletes rows trashed more than 30 days ago) and only then read the list: two round trips in series on every visit. The purge now runs at most once per app open, alongside the read (`purgeOldOnce()` in `lib/trash.ts`), and the lists hide expired rows themselves (`expired()`).

### 6. Serial reads on Edit and Lead (fixed)

Both read the Sunday, waited, then read its sections. They now run together (`Promise.all`), like the other detail pages already did.

### 7. Loading states (fixed)

`components/Skeleton.tsx`: `AppSkeleton` (app shell), `ListSkeleton` (card rows), `SkeletonBlock`. Used for the first-ever load of a list (after that, the cache shows real data). Plans no longer shows "No Sundays yet. Plan your first one." while loading.

### 8. Admin pending-requests badge (fixed)

`TopNav` re-counted pending account requests on every page change. Now at most once a minute on page changes, plus at once when the app returns to the front or accounts change.

### 9. Lead screen re-renders every second (recommended)

`app/itineraries/[id]/lead/page.tsx` keeps `now` in page state with a 1-second interval, so the whole Lead page (timeline, notes, script) re-renders each second. Fine on a new phone; on an older one it can make typing in the inline editors feel sticky. Fix: move the ticking clock into a small `<Elapsed since=… />` component so only the numbers re-render. Same pattern in `CardPresenter`. Left alone here because it touches Leader Mode logic that task #3 may be changing.

### 10. Score write race (recommended, correctness)

ScoreBar, Teams, Verse Check and the games write `total_score: team.total_score + delta` from the value on screen. Two quick taps, or two phones, can lose points. Realtime makes the on-screen value fresher but doesn't remove the race. The fix in PLAN 0.2 (an `add_points` Postgres function) needs a schema change and touches the games (task #4), so it's not on this branch.

### 11–13. Smaller items (recommended)

- **SW cache growth**: every Supabase GET response and every build's static files are kept until the cache version changes. Add a size cap or prune `/_next/static` entries not referenced by the current build on `activate`.
- **Offline banner**: `OfflineBanner` re-counts the IndexedDB queue every 3 s; `onPendingChange` already notifies on every change in this tab, so 15–30 s would do.
- **Cards counts**: `cue_cards.select("deck_id")` downloads one row per card just to count. `cue_decks.select("*, cue_cards(count)")` returns counts directly (check it works on this Supabase project first).

## Bundle

Turbopack build, no route-level size table in Next 16. Measured from `.next/static` after `npm run build` on this branch:

| What | Raw | Gzipped |
|------|-----|---------|
| JavaScript loaded by Today (`/`), 11 scripts | 899 KB | 260 KB |
| Plans, Teams, Games, Chat: about the same | 888–896 KB | 257–259 KB |
| Biggest pieces of that: React DOM | 222 KB | 69 KB |
| Supabase client (auth, realtime, REST) | 205 KB | 52 KB |
| Next.js runtime (two chunks) | 248 KB | 77 KB |
| `xlsx`, loaded only when you download or upload a plan or deck | 402 KB | 137 KB |
| All JavaScript in the build, 66 files | 2,045 KB | 638 KB |

The first load is mostly framework (React, Next, Supabase): about 200 of the 260 KB gzipped. The app's own code per tab is small. The bundle is fine for a PWA whose files are cached after the first visit; the speed problems were in data loading and the service worker, not the code size. Nothing here was worth a risky change.

What's in good shape already: each game is its own route, so its question data (`lib/guessTheFake.ts` is 1,100 lines) loads only on that game; `xlsx` is dynamically imported; `lucide-react` is used with named imports (tree-shaken); the Outfit font is self-hosted by `next/font`.

## What was checked, and what wasn't

Checked: `npx tsc --noEmit` and `npm run build` pass. In Chrome against `npm run dev` (localhost preview mode, Supabase unreachable because no `.env.local` was available): the app-shell skeleton shows while the session is read; with saved data, Today (hero card, calendar dot, scores), Plans and Teams show it straight away and keep it when the refresh fails; a game screen's score bar shows saved scores and made one `teams` request about every 20 s (it was every 2 s); no console errors.

Not checked, because nothing could reach a real Supabase project:
- Realtime score updates between two phones (run `v29_perf_realtime_teams.sql` first).
- Fresh data replacing saved data after a real load, sign-out clearing the saved data, and the cached-profile start for a pending or archived account.
- The service worker on a real deploy (the stale-RSC reloads), and offline Leader Mode with the new worker.

Timings in this audit come from the code (request counts, round trips in series), not stopwatch numbers on a phone.
