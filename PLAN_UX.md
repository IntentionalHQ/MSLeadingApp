# CHC Lead: easier Sundays (build plan)

A draft for Kennen to approve. None of it is built yet. This plan builds the top 5 from `UX_IDEAS.md`; the item numbers in brackets (L1, K3, …) point to that file.

## The goal

A new leader can walk in on Sunday and run the whole morning on their phone with no help: check kids in, lead the group, play the game and get the recap saved.

## Before Step 1: merge the two audit branches

Two other sessions already changed many of the same files:

- **`claude/function-audit-1e538c`** fixed game scores, the duplicate-summary bug, Verse Check taps, Lead on flaky Wi-Fi and more. It also has a database file (`v32`) that hasn't been run yet.
- **`claude/layout-audit-f84dc8`** fixed cut-off headers and tidied the editor header and the Lead bottom bar.

These go into `main` first, and every step below starts from there. If this plan starts on the old code, it will clash with both branches.

*You decide: merge both, then start Step 1.*

---

## Step 1: Leading screen (one afternoon)

**What changes** (`app/itineraries/[id]/lead/page.tsx` only)
1. **The clock waits for you** [L1]. Opening a Sunday shows a **Ready to start** card: how many sections, total minutes, planned finish time and a big **Start group** button. The clock starts only when you tap Start, so you can look the plan over on Saturday, or at 9:00, without spoiling the timers. A Sunday already in progress opens where you left off, as it does today.
2. **The button you need comes first** [L2]. Play the game, Present cards or Open verse check moves directly under the timer. On game, cards and verse sections, the bottom bar becomes **[Play Bible Taboo] [Next →]**.
3. **No empty boxes** [L3]. "Say" and "Discussion" only show when they have words in them. The notes box is closed until you tap **+ Add a note**, so a stray tap can't pop the keyboard up mid-lesson.

**You check:** open next Sunday's plan today. The clock shouldn't move. Tap Start and it should. On a game section, the Play button should be visible without scrolling.

---

## Step 2: The recap saves itself, and you can always get back (a day)

**What changes**
1. **No separate recap step** [L5]. When you press Next on the last section, the recap saves on its own: date, lesson, game played, winner and points. The finish screen shows the recap with a **How did it go?** box that saves as you type. Opening Summary later lets you edit the same recap (the function audit already stopped it saving twice).
   - Files: the save code moves out of `summary/page.tsx` into a shared `lib/recap.ts`, used by both Lead and Summary.
2. **Back to leading, from anywhere** [N1]. While a Sunday is being led, a slim strip sits above the bottom tabs on every screen: **Leading: Discussion · 4:10 left ›**. One tap takes you back. On Today, the Lead button reads **Resume**.
   - Files: new `components/nav/LeadingStrip.tsx` in `app/layout.tsx`. The Lead page saves "what's being led" on the phone (no extra database reads). The strip clears when the Sunday finishes or after 6 hours.

**You check:** lead a pretend Sunday to the end without touching Summary, and History should have it. In the middle of the Sunday, go to Chat and come back using the strip.

---

## Step 3: Check-in, teams and verse check work together (an afternoon)

**What changes**
1. **New kids get a team** [K1]. The **+ New kid** form on Check-in picks a team (default: random). Each row shows a small team dot. If any kids have no team, a line says **3 kids without a team · Assign** and takes you to the roster.
   - File: `app/checkin/page.tsx`
2. **Shorter check-in list** [K2]. Kids who aren't here yet come first. **Here (18)** is folded away underneath.
3. **Verse Check shows who's actually here** [K3]. Today's checked-in kids come first, everyone else is folded away. Each tap gives the team its point straight away (untap takes it back), so the **Sync to team totals** button goes. The ±1 buttons stay for fixing mistakes.
   - File: `app/itineraries/[id]/verse/page.tsx`
   - If Check-in is switched off for someone, Verse Check shows the whole roster as it does now.

**You check:** add a pretend kid at Check-in, and they should show up on a team. In Verse Check, tap a kid and the team score should move at once. Untap and it should drop back.

---

## Step 4: Scores you can't fat-finger, with Undo (a day)

**What changes**
1. **Undo everywhere** [N4]. New `components/Toast.tsx`: a small message at the bottom with an **Undo** button for about 5 seconds, e.g. "Bears +5 · Undo". Used by scores, check-in and verse check. Undo adds a matching minus entry, so the score history stays honest.
2. **No − / + in the header** [L6]. The score strip on Lead and the games just shows the scores. Tap a team to open a small panel with −1, +1, +5, an optional reason and Undo.
   - File: `components/ScoreBar.tsx`
3. **Teams page tidy-up** [E1–E3].
   - **End Season** moves from the top of the page into a **Season** card at the bottom, and its confirmation says what will happen.
   - The "reason for next point change" box goes, because the toast asks for a reason instead.
   - Recent score events are grouped by Sunday, show times like "10:42", and each one has Undo.
   - File: `app/teams/page.tsx`

**You check:** give some points and undo them. Try to change a score by accident from the Lead screen, and you shouldn't be able to.

---

## Step 5: A Sunday that half-plans itself (a day)

**What changes**
1. **Lesson and passage come from the sermon series** [F2]. On **New Sunday**, picking a date that has a sermon week fills in the lesson title and passage, with a note: "From the series *Philippians*". The Bible Reading section on Lead also shows that week's big idea.
   - Files: `app/itineraries/new/page.tsx`, Lead page
   - Matched by date, so no database change.
2. **Last week's content isn't copied by accident** [P2]. "Start from" still copies last week's sections, timings and game. Notes, the script, discussion questions and the cue deck are only copied if you tick **Also copy last week's words**, which starts unticked.
   - File: `app/itineraries/new/page.tsx`
3. **What's missing** [T2]. The Today card lists what isn't done yet: "No game picked · No deck linked · No memory verse". Tap a line to open the editor at that section.
   - Files: `app/page.tsx`, plus a `?section=` link in the editor.

**You check:** plan next Sunday. Lesson and passage should fill in, last week's questions shouldn't appear, and Today should say what's still missing.

---

## Questions for you before starting

1. **Sermon series are admin-only right now.** The database hides them from plain users, so the auto-fill in Step 5 would only work for admins and managers. Should all approved leaders be able to *read* the series, with editing still admin-only? That's a one-line database change.
2. **Verse Check without "Sync".** Points would land as each kid is tapped. Is that OK, or do you like giving the points all at once at the end?
3. **Copying last week.** Should the default be "don't copy last week's words"?

## Rules while building

- One step at a time, each on its own branch. You try it on your phone before the next one starts.
- Nothing gets removed: no Sundays, kids, scores or questions.
- dev and the live site share one database, so testing uses a pretend Sunday and pretend kids, which get deleted afterwards.
- Each step gets `npx tsc --noEmit` and `npm run build`, plus a click-through on a phone-sized screen.

## Not in this plan

These are in `UX_IDEAS.md`, for later: Practice Sunday and a welcome for new leaders (next in line), the scoreboard on the TV, the offline check, skipping sections, the parent share card and the Saturday reminder.
