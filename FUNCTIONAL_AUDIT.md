# Functional audit: does everything work?

December 2026, against `main` at `f867011`. Branch: `claude/function-audit-1e538c`. Covers function and correctness only; screen layout is a separate audit.

**What was checked:**
- **Build:** `npx tsc --noEmit` and `npm run build` pass, before and after the fixes. The build's one warning ("inferred your workspace root… multiple lockfiles") only appears because this checkout is nested inside the main one; Vercel doesn't see it.
- **Code read:** every route under `app/`, the shared code in `lib/` and `components/`, the `app/api` routes, `public/sw.js` and the `supabase/` SQL.
- **Browser:** clicked through in Chrome against `npm run dev`. There is no `.env.local`, so the local app runs in its signed-out preview mode with no database. That still shows how each screen behaves when a read fails or a row is missing, and that is how three of the bugs below were found.
- **Live site:** chclead.com was not signed in on this Chrome, so it was only looked at up to the sign-in page (no console errors).

**Ranked by impact on a leader.** "Fixed" items are committed on this branch. "Recommended" items are written up but not changed: they need a design decision or a live database to test, or they are low value.

## Needs you: database changes (not run)

`supabase/v32_audit_fixes.sql` is new and has **not** been run on the live database. Run it in the Supabase SQL editor. It:
1. Removes the stray "approved may do anything" rules that a re-run of v23 adds to the newer tables (#3).
2. Only accepts real push-service addresses for notifications (#16).

It ends with two read-only queries:
- one confirms v23 ran (nothing open to visitors);
- one confirms the ChatGPT connector guard covers the kids' tables (#4). Run those queries whether or not you run the fixes.

`supabase/v23_lock_old_tables.sql` was also edited: a re-run now skips the newer tables. It isn't a migration to run.

## Issues

| # | Severity | Problem | Where | Status |
|---|----------|---------|-------|--------|
| 1 | **High** | Four games never added their points to the team totals | Auction, Hangman, Pictionary, Price Is Right | **Fixed** |
| 2 | **High** | Every other game overwrote points added during the game (AUDIT #10) | Baseball, Four Corners, Guess the Fake, Taboo, Verse Hunt | **Fixed** |
| 3 | **High** | Re-running v23 cancels the v28/v29 role checks | `supabase/v23_lock_old_tables.sql` | **Fixed** (run v32) |
| 4 | **High** (check) | The ChatGPT connector guard may not cover check-in, care notes and prayer | `supabase/v29_mcp_guard.sql` | Check query in v32 |
| 5 | **High** | Game saves ignored errors: "Saved ✓" with nothing saved; Baseball could be saved twice | all games | **Fixed** |
| 6 | **High** | Kid care notes being typed were wiped whenever the app came back to the front | `AuthGate`, `kids/[id]` | **Fixed** |
| 7 | **High** | Changing a sermon series' First Sunday could scramble every week's date | `sermons/[id]` | **Fixed** |
| 8 | **High** | Check-in dropped taps while an earlier tap was saving | `checkin` | **Fixed** |
| 9 | **High** | Offline queue: queued points could be replayed twice; one refused write blocked the queue forever | `lib/offline.ts`, `lib/supabase.ts` | **Fixed** |
| 10 | **Medium** | The admin routes accepted the ChatGPT connector's token | `lib/server/admin.ts` | **Fixed** |
| 11 | **Medium** | Verse Check lost check marks on quick taps; ±1 could apply twice | `itineraries/[id]/verse` | **Fixed** |
| 12 | **Medium** | "Loading…" forever when a Sunday or deck is missing or a read fails | Edit, Lead, Summary, Verse, deck editor, presenter | **Fixed** |
| 13 | **Medium** | Failed reads said "Nothing planned yet" / "No Sundays" / "Need two teams" | Today, Plans, History, 5 games, Four Corners | **Fixed** |
| 14 | **Medium** | Lead-mode progress wasn't saved on flaky Wi-Fi, silently | `itineraries/[id]/lead` | **Fixed** |
| 15 | **Medium** | Summary saved a duplicate on each tap or visit, and said "Saved" on failure | `itineraries/[id]/summary` | **Fixed** |
| 16 | **Medium** | Any approved user could make the server POST to any web address | `save_push_subscription` | **Fixed** (run v32) |
| 17 | **Medium** | The service worker served stale code under `npm run dev` | `components/nav/TopNav.tsx` | **Fixed** |
| 18 | **Medium** | Plan import: a failure left a half-replaced outline; detail fields showed old values and wrote them back | `itineraries/[id]/edit` | **Fixed** |
| 19 | **Medium** | No way to record a game that ran out of time before the win target | Hangman, Pictionary, Price Is Right, Taboo | **Fixed** |
| 20 | **Medium** | Teams: new-season dates in UTC; a failed read offered "+ New Season" | `teams` | **Fixed** |
| 21 | **Medium** | Admin question editors closed and lost the typing when a save failed | `admin/questions`, `admin/pir`, `admin/prompts` | **Fixed** |
| 22 | **Medium** | Opening Lead mode just to look starts the group clock | `itineraries/[id]/lead` | Recommended |
| 23 | **Medium** | Text typed but not blurred is lost on Android back / Next Section | Edit, Lead | Recommended |
| 24 | **Medium** | Reorders: writes can land out of order; "Saved ✓" on failure | Edit, deck editor | **Half fixed** |
| 25 | **Low–medium** | Dev sign-in route was reachable from the local network | `package.json` | **Fixed** |
| 26 | **Low** | Price Is Right gave every tie to the first team | `PriceIsRightGame` | **Fixed** |
| 27 | **Low** | Card counts stopped at 1,000 cards (AUDIT #13) | `cards` | **Fixed** |
| 28 | **Low** | Smaller fixes | several | **Fixed** |
| 29 | **Low** | Smaller things left | several | Recommended |

## Details

### 1–2, 5, 19, 26. Game scores (fixed)

**Bug 1.** Auction, Hangman, Pictionary and Price Is Right only inserted a `score_events` row. Nothing in the database turns those rows into `teams.total_score`.
- The season scoreboard never moved for those games.
- The Summary page's "points this group", which adds up `score_events`, disagreed with the team totals.

**Bug 2.** The other games wrote `total_score: <total when the game opened> + points`. Any points added during the game were wiped when it ended: score bar taps, Verse Check, or another phone. A season reset made mid-game was also undone.

**Bug 5.** No game checked the result of its writes. `setSaved(true)` ran first, so a failed save showed "Saved ✓" and the button locked. Baseball had no saved-state guard at all: a second tap added the runs and the win bonus again.

**Fix.**
- New `lib/gameSave.ts` (`saveGame()`) adds each team's points with `safeAddPoints()`. The database adds them, and they queue when offline. It then records the `game_results` row.
- If the database refuses, the leader gets an alert and the button unlocks so they can retry.
- All ten games use it.

**Also fixed in the games:**
- **Finish button (19).** Hangman, Pictionary, Price Is Right and Taboo only offered Save after someone reached the win target. If group time ran out at 4–3, nothing could be recorded. They now have "Out of time? Finish the game now".
- **Price Is Right ties (26).** Equally close bids used `<=`, which handed the point to the first team every time. Now nobody scores on a tie.
- **Taboo:** the winning "Got it" no longer draws and uses up one more card.

### 3–4, 10, 16, 25. Access (fixed; run v32)

**3. v23 re-runs.**
- **Problem:** v23's loop adds `<table>_approved_only FOR ALL using (is_approved())` to every public table, and its header says it's safe to re-run. Run after v28/v29, it also hits the newer tables. Postgres ORs permissive rules together, so this cancelled their own checks.
- **Effect:** any approved user could:
  - flip the admin-only switches (`feature_access`);
  - edit or delete other people's prayer requests;
  - write sermon plans;
  - read care notes marked admin-only.
- **Fix:** v32 drops those rules (each of those tables has its own), and v23 now skips the newer tables.

**4. Connector guard coverage (check only).** `v29_mcp_guard.sql` only guards tables that exist when it runs. v29_leader_tools came from another branch, so if it ran after the guard, `attendance`, `student_care` and `prayer_requests` have no connector rule. The second query in v32 lists any table without the guard. If the kids' tables show up, re-run `v29_mcp_guard.sql`.

**10. Connector token on admin routes.** `caller()` accepted any valid Supabase token, including the ChatGPT connector's token (the one with a `client_id`). `/api/accounts/manage` and `/api/push/test` run with the service key, which skips the connector guard. A leaked connector token could have changed roles or approved accounts. `caller()` now refuses tokens that carry a `client_id`.
- Also: approve, restore and archive now report a failed profile update, instead of answering "ok".

**16. Push addresses.** `save_push_subscription` accepted any web address, and the server POSTs to every saved one on each chat message. v32 accepts only:
- FCM (Chrome, Android, Edge on Android);
- Mozilla;
- Apple;
- Windows push.

If a phone ever fails to turn on notifications after v32, its push service is missing from that list.

**25. Dev sign-in.** `npm run dev` now listens on 127.0.0.1 only. `/api/dev/login` trusted the Host header, and the dev server listened on every network interface. Someone on the same Wi-Fi could have sent `Host: localhost` and got a sign-in for `DEV_AUTO_LOGIN_EMAIL`.

### 6. Typing lost on the kid page (fixed)

**Cause:**
- `AuthGate` built a new `can()` function on every render, and set a new profile object on every background profile check: each app return, and each token refresh.
- The kid page's loader depends on `can`, so it re-ran and reset the form.

**Effect:** a leader typing allergies who switched apps for a second came back to an empty form.

**Fix:** `can()` and the context value are now stable, and the profile and switches keep the same object when nothing changed.

Also: a failed profile check no longer drops a signed-in leader onto the "Waiting for approval" screen.

### 7. Sermon dates (fixed)

**Cause:** each change of the First Sunday field shifted every week by "new date minus the first date on screen". The screen only updated after a reload, so a second change measured from the same stale date and the shifts added up.
- Quick picks triggered this.
- So did typing a year on desktop, where Chrome reports 0002, 0020, 0202, then 2027.
- Every week ended up far off.

**Fix:**
- Moves run one at a time.
- The new dates show at once.
- A date only counts once it's a whole date from year 2000 on.

### 8. Check-in at the door (fixed)

**Cause:** one busy flag for the whole list. A tap on kid B while kid A's save was in flight was silently ignored.

**Fix:** the flag is per kid now. "Add as first-timer" can't create the same kid twice on a double tap.

### 9. Offline queue (fixed)

- **Double replay:** the `online` and `load` events could start two drains over the same queue, and each replayed every queued change. Queued points were added twice. Only one drain runs at a time now.
- **Blocked queue:** the drain stopped at the first failure, so one write the database refused (say, from a since-archived account) blocked every later write for good, and the offline banner never cleared. Refused writes are now dropped and logged. A lost connection still stops the drain to retry later.
- **No queueing refusals:** the `safeInsert`/`safeUpdate` helpers now queue only lost connections. A refusal throws, so the screen can say so.

### 11. Verse Check (fixed)

**Check marks.** `toggle` saved first, then put back the set of marks it started with. Tapping kid B before kid A's save came back wiped A's mark from the screen, though A was still in the database. Sync then gave the team a point too few. The tap now shows at once, and is undone if the save fails.

**±1 buttons.** These are now one change per team at a time, so a double tap can't apply twice from the same count.

### 12–13. Loading and empty states that weren't true (fixed)

**Loading forever (12).** Six pages showed "Loading…" for good when their row was missing (deleted, purged from the trash, a bad link) or the read failed: Edit, Lead, Summary, Verse Check, the deck editor and the presenter. They now say which it is, with Try again and Back (`components/LoadFailed.tsx`). Checked in the browser.

**Wrong empty states (13).** With no connection and nothing saved, screens claimed there was nothing:
- Today said "Nothing planned yet".
- Plans said "No Sundays planned yet".
- History said "No past seasons yet".
- Five games said "Need two teams to play".
- Four Corners said "Loading questions…" forever.

They now say they couldn't load. Checked in the browser.

### 14–15, 18. Leading and summaries (fixed)

**14. Lead mode on flaky Wi-Fi.** Next, Previous, Start over and the group start time were plain updates with the result ignored. They now queue when offline, and the save indicator shows a refusal.

**15. Summary duplicates.** Each tap or visit inserted another summary, so duplicate Sundays showed up in History. There is now one per Sunday (a second save updates it). Double taps are guarded and errors are shown.

**18. Plan import.**
- A failure part way (for example after the old sections were deleted) now reloads what the database actually has.
- Deck and card errors stop the import, so it can't leave two sets of cards.
- The detail fields remount after an import, so tapping through one no longer writes the old title back.

### 17. Service worker under `npm run dev` (fixed)

The worker serves `/_next/static` cache-first. That's right for production, where file names change every build. Under `npm run dev` the names stay the same between edits, so the browser kept running old code.

This hid my own fixes until the worker was removed by hand. The app now doesn't register the worker in development, and removes one left from an earlier run. Production is unchanged.

### 20–21, 24, 27–28. Smaller fixes

**20. Teams.**
- **New-season start date:** it used `toISOString()` (UTC), so on US evenings it defaulted to tomorrow.
- **End date:** "start + N months" was off by a day across a daylight-saving change and overflowed month ends (Dec 31 + 2 months came out as Mar 3). Both now use local dates.
- **Two active seasons:** once two seasons were active, `maybeSingle()` errored and the page offered "+ New Season", making it worse. It now reads the newest active season.
- **Failed reads:** a failed read now keeps the season and roster on screen.
- **Roster errors:** adding, moving and removing kids report errors.

**21. Admin question editors.** Baseball, Price Is Right and the other prompts keep the form open when a save fails.

**24. Reorders.** The save indicator now finds an error inside a batch of writes, so a failed reorder no longer shows "Saved ✓". Writes landing out of order is still open (see #24 under Recommended).

**27. Card counts (AUDIT #13).** The Cards list now gets counts with the decks (`cue_cards(count)`). Reading every card's `deck_id` stopped at PostgREST's 1,000-row cap, so later decks showed "0 cards" and couldn't be presented. The old query is the fallback if the embedded count is refused.

**28. Also fixed:**
- **Double taps:** "Add section" and "+ Add card" no longer add two rows.
- **Wake lock:** a lock granted after leaving Lead or the presenter is released, so the screen doesn't stay awake.
- **Presenter back link:** `?back=` only accepts in-app paths, so a crafted link can't send people to another site. Checked in the browser.
- **Chat:** a failed "Load earlier messages" no longer hides that button for good.
- **New Sunday:** says so when copying a template's sections fails, instead of opening an empty outline.
- **New sermon series:** the "weeks didn't save" message is now shown. It used to be set just before the page changed.
- **Games library switch:** it now also covers the stand-alone `/games/<game>` pages. Games inside a Sunday still run.

## Recommended (not changed)

**22. Lead mode starts the clock on open.**
- **Problem:** opening Lead with nothing completed stamps `led_at` (the group start).
- **Scenario:** a leader previews at 9:00 for a 10:30 group. At 10:30 the clock reads 1:30:00 and the first section shows as far over.
- **Fix:** stamp on the first Next or a Start button, or show "Start over" whenever `led_at` is set. Needs a decision on how Lead should feel, so it was left.

**23. Unsaved typing.** Fields save on blur, and React doesn't blur an input that's removed. On Edit and Lead, text typed and then:
- left with Android back or swipe-back, or
- replaced by Next Section (Lead notes)

is lost. Fix: also save on input with a short debounce, and flush on `pagehide` and unmount.

**24. Reorder writes.** Each move sends one position update per row, in parallel. Rapid ↑↑↑ taps can land out of order and leave duplicate positions, so the order changes on reload. Fix: write all positions in one call (an RPC or a single upsert), one move at a time.

**29. Smaller things:**
- **Deck editor after import:** the deck editor's title, passage, subtitle and goal fields show old values after a deck import. Same fix as #18: a `key` on the details block.
- **Dry-run edit drops a bullet:** in the dry run (`CardQuickEdit`), the save can miss the last bullet edit if Save didn't blur the field first. Fix: read the bullets from a ref.
- **Cue-card spreadsheet import:** a blank Order can collide with a typed one, putting the same bullets on two cards. Fix: warn on duplicate Orders.
- **Baseball:**
  - In sudden death only Home Run is enabled. If those questions run out there's no way to finish; add an End button.
  - In development a tie shows its alert twice (`setTimeout` inside a state updater).
- **Auction:** a team at $0 can never bid, so the leader must notice and tap "End game now". Fix: end automatically.
- **Wrong route:** `/itineraries/<id>/games/bible_baseball` (typed by hand) shows "not built yet". Fix: redirect it to `/itineraries/<id>/baseball`.
- **Request queue:** 20 made-up account requests fill the pending cap and block real ones. Fix: a rate limit, or an admin "deny all pending".
- **Supabase sign-ups:** confirm "Allow new users to sign up" is OFF in the Supabase dashboard (the app's `shouldCreateUser: false` is only client-side).
- **Most admin-only switches only hide menus.** Only sermons, check-in, care and prayer are enforced in the database:
  - `questions`, `games`, `cards` and `history` stay readable and writable by any approved user, whatever the switches say;
  - so does `students` (names and teams);
  - any approved user can delete students, teams or plans.

  If that matters, add `can_use()` / `is_staff()` rules (test the games first; they read `students`).
- **Shared phone, offline:** the service worker's saved Supabase answers aren't cleared on sign-out. On a shared phone, the next person signing in while offline could see the last person's saved lists.
- **True/False Showdown:** its result row is best-effort, and an error there is silently ignored. No team points are involved.

## Not checked

- Anything that needs a signed-in session against the real database:
  - Realtime between two phones;
  - push delivery;
  - the offline queue replaying for real;
  - the embedded card count (#27; it has a fallback).
- Running v32. Run it in Supabase, then the two read-only checks at its end.
