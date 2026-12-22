# Fresh-eyes bug review: `claude/audit-combined`

December 2026. Covers `git diff main...refs/heads/claude/audit-combined` at `5a80514`. I read it with git and changed no app code.

Every finding below was checked against the code on that branch. Line numbers are in the branch's version of each file. None were clicked through: the local app has no database, and chclead.com needs a sign-in. Ranked by how badly it hurts a leader on a Sunday.

| # | Severity | Area | One line |
|---|---|---|---|
| 1 | **High** | Copy last week | Starting from a **template** drops all its words |
| 2 | **High** | Teams Undo | The same score change can be undone again after the page reloads |
| 3 | **Medium-high** | Game save | A save that fails partway, then is retried, gives the first team its points twice |
| 4 | **Medium** | Resume strip | Opening any unfinished old Sunday brings the strip back for 6 h, showing hours "over" |
| 5 | **Medium** | Check-in Undo | Undoing an accidental un-check loses "First time" and the follow-up |
| 6 | **Medium** | Verse check | On a Sunday checked before this change, unticking takes a point the team never got |
| 7 | **Medium** | Toast | On Lead and game screens the toast covers the Prev/Next bar for 5 s |
| 8 | **Medium** | Recap | Saving rewrites old Sundays' "new total" with today's totals |
| 9 | **Medium-low** | End Season | Final scores come from what this screen loaded, not a fresh read |
| 10 | **Low-medium** | Today | "No game picked" nags about plans set to "pick during group" |
| 11 | **Low** | Recap | Live points from the score strip aren't counted in "Points today" |
| 12 | **Low** | Recap | Duplicate recaps are still possible (no unique key, first row picked at random) |
| 13 | **Low** | Resume strip | Survives sign-out on a shared phone |

Checked and fine:
- Start group, Resume with an old start time, and the clock maths.
- ScorePanel and Teams Undo apply the right sign.
- The Verse Check toast Undo reads the latest state, so its sign is right.
- Check-in's per-kid busy flags.
- The offline queue: one drain at a time, refused writes dropped, `safe*` refusals now thrown.
- `lib/server/admin.ts` turns away the ChatGPT connector's token.
- The account approve/archive routes check their errors.
- Plain users: the sermon reads fail quietly before v33. Verse Check falls back to the whole roster when Check-in is admin-only. Recap writes go to `summaries`, which any approved leader may write.

---

## 1. High: starting from a template drops its words

**Where:** `app/itineraries/new/page.tsx:38` (`copyWords` starts `false` and nothing changes it), `:137-138` (the section copy), `:204` (the checkbox). Entry point: `app/itineraries/page.tsx:62`, the template row's **Use** button links to `/itineraries/new?from=<template>`.

**What goes wrong:** the "Also copy last week's words" box starts unticked whatever the source is. Pick a **template** and the new Sunday loses the template's script, discussion questions, notes and cue deck. Carrying those is the whole point of a template. The label also says "last week's words" when the source is a template.

**How to trigger:** Plans → Templates → **Use** → Create. The outline has empty Say and Discussion boxes and no deck.

**Fix:** set it from the source. In the `[sourceId]` effect, add `setCopyWords(!!src?.is_template)`, and only show the checkbox when the source isn't a template.

## 2. High: Teams Undo can take back the same change twice

**Where:** `app/teams/page.tsx:40` (`undone` is screen state only), `:65-77` (`reverse`), and the Undo button in `RecentEvents` (around `:315-330`), which hides only rows whose reason starts with "Undo" or that are in `undone`.

**What goes wrong:** Undo writes a new opposite event, `Undo: …`, but the original event stays in the list. `undone` forgets it on the next visit, so the original row offers **Undo** again. The same goes for changes undone from the ScorePanel or the toast. A second tap takes the points away again.

**How to trigger:** Teams → Recent points → **Undo** on "Bears +5". Leave Teams and come back. "Bears +5" has an **Undo** button again. Tap it, and Bears are 10 down from where they started.

**Fix:** when building the list, hide Undo on any event that already has a matching reversal. Either look for an `Undo:` event with the same team, opposite points and `itinerary_id` created after it, or (better) store the original event's id in the reversal, e.g. `reverses_event_id`, a small migration. Doing it in the database makes it safe across phones too.

## 3. Medium-high: a failed game save, then a retry, double-counts

**Where:** `lib/gameSave.ts:23-29`

**What goes wrong:** awards are added one team at a time. If team A's `safeAddPoints` succeeds and team B's is refused, `saveGame` returns `false`. The game unlocks Save for a retry, which adds team A's points **again**.

**How to trigger:** any refusal part way, for example a signed-out or archived session, or an RLS refusal on the second call. The leader taps Save, sees "Couldn't save the points", and taps Save again.

**Fix:** remember which awards already went in (a `Set` of team ids kept between calls in the game, or returned by `saveGame` so the retry skips them). Or send all the awards in one `add_points_many` RPC so it's all or nothing.

*Also: `safeInsert("game_results", …)` now throws on a refusal, so the `catch` at `:33-36` does run. That's correct.*

## 4. Medium: the Resume strip comes back for unfinished old Sundays

**Where:** `app/itineraries/[id]/lead/page.tsx:84` (`runningNow` is true whenever `doneSecs > 0`, however old `led_at` is), `:88-91` (`setLeading`), and `components/nav/LeadingStrip.tsx:30` (the 6-hour limit counts from when the strip was *written*, not from the group start).

**What goes wrong:** leaders often never tap the last Next. Opening that Sunday's Lead page any day later, even just to look, while the "You're partway through" screen is up, writes the strip again. It then shows on every screen for 6 hours as "Leading: Discussion · 10,082:15 over". The time is that far over because `endsAt` is worked out from last week's `completed_at`.

**How to trigger:** lead a Sunday partway and leave it. A day later, open its Lead page and go back to Today.

**Fix:** treat it as running only while the gate isn't showing and `led_at` is within 6 hours: `runningNow = … && gateDismissedOrNoGate && ledMsNow != null && Date.now() - ledMsNow <= SIX_HOURS`. Also save `ledAt` in the strip and expire it 6 hours after the *group start*, not after the last write.

## 5. Medium: Check-in Undo of an accidental un-check loses "First time"

**Where:** `app/checkin/page.tsx:117` (the toast's Undo calls `setPresent(s, !!row, day)`), `:122-126` (`setPresent` inserts `{ student_id, service_date }` only).

**What goes wrong:** un-checking deletes the attendance row, along with its `first_visit` flag and follow-up details. The toast's Undo puts back a *plain* check-in, so a first-timer drops off the follow-up list and the "First time" badge and count. This is the exact mistake Undo is there to fix.

**How to trigger:** add a first-timer, tap their row by accident (unchecked), then tap **Undo**.

**Fix:** in `toggle`, keep the deleted row and have Undo re-insert it as it was: `insert({ student_id, service_date, first_visit: row.first_visit, …follow-up columns })`. Or skip the delete for first-visit rows and ask "Remove Sam's first visit?".

## 6. Medium: Verse Check on Sundays checked before this change

**Where:** `app/itineraries/[id]/verse/page.tsx:92-98` (`toggle` always adds ±1). The old **Sync** button is gone and nothing replaces it.

**What goes wrong:** on any Sunday whose ticks were saved before per-tap points, either because Sync was never pressed or because the Sunday was in progress at deploy time:
- the ticks show, but the team never got those points, and there's no way left to give them;
- unticking one of those kids takes away a point the team never got. `bump` has a 0 floor (`:116`); `toggle` doesn't.

**How to trigger:** a Sunday with ticks and no "Memory verse recites" score events. Untick a kid and the team total drops by 1.

**Fix:** if a team's ticks number more than its applied points, show a one-off "Give the missing N points" button (my branch did this, `ce5055f`). In `toggle`, only take a point back if `applied[team] > 0`.

## 7. Medium: the toast covers the Lead bottom bar

**Where:** `components/Toast.tsx:70-71` (bottom is `--tabbar-h` + 0.75 rem). On focus screens (Lead, Verse Check, games) the tab bar is hidden, so `--tabbar-h` is 0. The Lead bar is `fixed bottom-0 z-40` (`lead/page.tsx:498`); the toast is `z-[80]`.

**What goes wrong:** for 5 seconds after any score change from the header strip (or a Verse Check tap), the toast sits on top of **← / Play / Next →**. A leader tapping Next hits the toast instead.

**How to trigger:** on Lead, tap a team in the header, then +1, then Done. Try to tap Next straight away.

**Fix:** on focus screens, lift the toast above the bar, e.g. `bottom: calc(6rem + env(safe-area-inset-bottom))` when `chromeFor(pathname) === "focus"` (my branch did this in `components/Toast.tsx`). Or have pages with a bottom bar set a `--bottombar-h` variable.

## 8. Medium: saving rewrites old Sundays' history

**Where:**
- `lib/recap.ts:68-99`: `saveRecap` always writes `team_points.new_total = t.total_score` (today's total), `verseCounts` from today's team list, and the current game list.
- `app/itineraries/[id]/summary/page.tsx:31`: saving only the notes still calls `saveRecap`.
- `lead/page.tsx:120-122`: opening a finished Sunday that has no recap saves one there and then.

**What goes wrong:**
- Opening the Summary of a Sunday from weeks ago and saving a note changes its History numbers to today's totals.
- After End Season, totals are 0 and kids have no team, so "new total" becomes 0 and the verse counts disappear.
- Simply opening Lead on an old finished Sunday with no recap (every Sunday since October, per PLAN_REWORK) creates a recap with today's numbers.

**How to trigger:** End Season, then open last month's Summary and save a note. History shows 0 totals and 0 verses for that Sunday.

**Fix:**
- When a recap row exists and only the notes changed, call `saveRecapNotes` (Summary page).
- Only auto-create a recap when the Sunday was *just* finished on this screen (`justFinished`), not on a later visit.
- Keep the stored `team_points` when updating an existing row, unless it's a re-finish.

## 9. Medium-low: End Season saves the scores from screen state

**Where:** `app/teams/page.tsx:119-131` (`snapshot` built from `teams` and `students` state). The page has no Realtime and no `teams-changed` listener.

**What goes wrong:** points added on another phone, or a game finished, after Teams loaded are left out of the Past Seasons snapshot. They're then wiped by the reset. The per-team reset loop also ignores errors, so a dropped connection leaves the season archived with only some teams reset.

**Fix:** read `teams` and `students` fresh inside `archive()` before taking the snapshot. Check each update's error and stop with a message. Best of all, one `end_season()` RPC that does the whole thing in one go.

## 10. Low-medium: Today nags about "pick during group"

**Where:** `app/page.tsx:29`, which treats `chosen_game === "pick_at_time"` as missing.

**What goes wrong:** "Let leader pick during group" is a choice made on purpose, but Today shows **No game picked** on every such plan for good.

**Fix:** only flag `!s.chosen_game`.

## 11. Low: live points aren't in the recap

**Where:** `components/ScoreBar.tsx:176`. ScorePanel calls `safeAddPoints` without `p_itinerary_id`. The recap's "Points today" sums `score_events` by `itinerary_id` (`lib/recap.ts:32`).

**What goes wrong:** bonus points given from the header strip during a Sunday (the most common way now) don't show in that Sunday's recap.

**Fix:** pass the Sunday's id into `ScorePanel` on Lead, Verse and the game routes (`TopNav` can read it from the path `/itineraries/<id>/…`), and send `p_itinerary_id`.

## 12. Low: duplicate recaps are still possible

**Where:** `lib/recap.ts:34`, `:90`: look up, then insert, with `limit(1)` and no `order`. There is no unique constraint on `summaries.itinerary_id`.

**What goes wrong:** two phones finishing at once can both insert. Sundays that already have duplicates (from the old bug) get one of the copies updated at random, so History can show the stale one. Separately, on the Lead finish screen, if the first save failed (no `summaryId`), the 900 ms timer and the blur handler (`lead/page.tsx:129-141`) can each call `saveFullRecap` and insert twice.

**Fix:** a migration that removes existing duplicates and adds `unique (itinerary_id)`, then use `upsert(..., { onConflict: "itinerary_id" })`. Order lookups by `created_at desc`.

## 13. Low: the Resume strip survives sign-out

**Where:** `components/nav/LeadingStrip.tsx:13` stores `msl-leading`, but `clearCache()` (`lib/cache.ts:54`) only removes `msl-cache:*` keys on sign-out.

**What goes wrong:** on a shared church phone, the next leader to sign in sees the last one's "Leading: …" strip for up to 6 hours.

**Fix:** rename the key under the cache prefix, or call `setLeading(null)` on `SIGNED_OUT` in `AuthGate`.

---

### Where to route the fixes

| Findings | Files | Branch that built them |
|---|---|---|
| 1, 4, 8, 10, 12, 13 | `itineraries/new`, `lead`, `summary`, `app/page.tsx`, `lib/recap.ts`, `LeadingStrip.tsx` | function audit (PLAN_UX steps 1, 2, 5) |
| 2, 5, 6, 7, 9, 11 | `teams`, `checkin`, `verse`, `Toast.tsx`, `ScoreBar.tsx` | layout audit (PLAN_UX steps 3, 4) |
| 3 | `lib/gameSave.ts` | function audit |
