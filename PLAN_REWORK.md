# CHC Lead: rework plan

Draft for Kennen to approve. Nothing here is built yet.

## The goal

A leader who has never seen the app can walk in on Sunday, open it on their phone, and run the whole group without anyone explaining it.

## What's wrong today

From using the live app at phone size and reading the code.

1. **You have to know what the icons mean.** The menu is six emoji with no words.
2. **Kids' scores are one mis-tap away on every screen.** The − and + buttons sit at the top of planning, history, question banks, everything.
3. **Running a Sunday is split across five places.** Lead, Verse Check, Games, Cue Cards and Summary are separate screens you bounce between.
4. **The recap doesn't get saved.** It's a separate step at the end, so it gets skipped. History's newest entry is Oct 4, even though you've had Sundays since.
5. **Dangerous and everyday buttons look alike.** "End Season & Reset" is the first button on Teams.
6. **Two phones can lose points.** Each phone works out the new score itself and overwrites the other one.

## Where we're going

Five tabs along the bottom, with words. Everything else lives inside one of them.

| Tab | What's in it |
| --- | --- |
| **Today** | This Sunday, one big Start button |
| **Sundays** | Upcoming, calendar, past Sundays and their recaps, messages (today's cue cards) |
| **Games** | Play anything |
| **Teams** | Scores, roster, seasons |
| **Chat** | Leaders (already being built in another session) |

Settings, question banks and accounts go behind your initials in the top corner.

Look: black and cream to match the church logo and the new icon. Fewer boxes, bigger type, one obvious button per screen.

## The steps

Each step ends with you trying it on your phone at chclead.com and saying "yes" or "change this". We don't start the next one until you say yes.

### Step 1: See it before I build it
Mockups of the two screens that matter most: **Today** and **Leading a Sunday**. No code.
*You approve: does this look and feel right?*

### Step 2: New look and new menu
Colors, type, buttons, the bottom tabs, scores moved off the header. Every screen keeps working as it does now; it just looks new and you can find things.
*You approve: can you find everything?*

### Step 3: The Today screen
This Sunday up top: lesson, passage, time, whether the plan is ready, one Start button. If nothing is planned, the button says Plan this Sunday.
*You approve: is this what you want to see when you open the app?*

### Step 4: Leading, start to finish on one screen
Press Start and stay there. One section at a time, big timer, Next at the bottom. Verse check, the game and the message open inside it and drop you back where you were. Empty boxes don't show. The last Next saves the recap for you: what you did, who won, the points.
*You approve: run a pretend Sunday with it.*

### Step 5: Planning in two minutes
"Copy last week" or pick a template, change the lesson and passage, done. Sections drag to reorder. Writing the message happens from inside the Sunday it belongs to.
*You approve: plan next Sunday with it and see how long it takes.*

### Step 6: Games
All games get the same layout: same place for the question, the reveal, the points and the way out. Rules stay as they are.
*You approve: play two of them.*

### Step 7: Teams and history
Big scores, fast points with Undo, roster that's easy to edit. End Season moves out of the way. History reads like a timeline of the year.
*You approve: give and undo some points.*

### Step 8: Safe to hand to other leaders
Fix the two-phones score bug, lock the database so only approved leaders can read or change anything, test it all, then move dev to the live site.
*You approve: going live.*

## Rules while we do this

- All work is on `dev` (chclead.com). The live site doesn't change until Step 8.
- Nothing you use today gets removed, and no Sundays, kids, scores or questions get deleted.
- dev and the live site share one database. Test points and test edits are real, so we test on a throwaway Sunday and undo after.
- Chat, Settings and account approvals are being built in a separate session. That merges into `dev` before Step 2, so the two jobs don't rewrite the same menu.

## Not in this rework

The public-speaking "Talk" app, new games, attendance tracking. Good ideas, separate jobs.

## Relationship to the older plans

This replaces the direction in `PLAN.md` (Plan 1), `PLAN_UI_OVERHAUL.md` and `UI_QUICK_WINS.md`. Parts of those are already built; what's still useful from them is folded into the steps above.
