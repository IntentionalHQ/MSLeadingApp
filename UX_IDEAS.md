# UX ideas: making a Sunday easier

December 2026, against `main` at `f867011`. Ideas and suggestions only. No app code changed.

**The test for every idea:** a volunteer who has never seen the app opens it on their phone at 9:45 on a Sunday, with kids already arriving. Can they check kids in, lead the group, run a game and save the recap one-handed, without anyone explaining it?

**How this was put together:** I read every screen in `app/` and `components/`, plus `IDEAS.md`, `PLAN.md`, `PLAN_REWORK.md`, `PLAN_UI_OVERHAUL.md` and `UI_QUICK_WINS.md`. Anything already built, or already listed in `IDEAS.md`, is left out unless this list improves on it. I couldn't walk the live app signed in. chclead.com needs an emailed code, and the local dev server has no Supabase settings in this worktree. So everything after the sign-in screen comes from reading the code. Worth a 10-minute check on a real phone before building.

Value: how much it helps on an actual Sunday (H/M/L). Effort: S = an afternoon, M = a day or two, L = a week or more.

---

## 1. Intuitiveness changes

### Getting around (whole app)

| # | What's confusing | Change | Value | Effort |
|---|---|---|---|---|
| N1 | **You can't get back to the Sunday you're leading.** Leading hides the tabs. If you leave it (house icon, Chat for a message, Check-in for a late kid), nothing gets you back except Plans → find the Sunday → Lead. | While a Sunday is being led (started within the last 6 h and not finished), show a slim **"Leading: Discussion · 4:10 left ›"** strip above the tab bar on every screen. The Today card's button becomes **Resume**. | H | S |
| N2 | **The tab names don't say what's inside.** "Plans" and "Tools" are vague, and Check-in, the first job every Sunday, is the third switch inside "Tools". | Rename **Tools → Group** (Games · Teams · Check-in · Prayer), and put Check-in first on Sundays. Alternatively, five tabs: Today · Plans · Kids · Games · Chat. Rename the first switch under Plans from **List → Sundays**. | M | S |
| N3 | **One screen has several names.** Back links say "Outline", "Leader", "← Leader", "← All games", "Sundays". The end of a Sunday is "Summary" on one screen, "Score Recording" as a section type, and "History" in the list. | Use one word for each: **Plan** (editor), **Leading** (Lead screen), **Recap** (Summary, its section type, and History's list of Sundays). | M | S |
| N4 | **Most of the app has no undo.** Score taps, check-in taps and verse taps happen at once with no feedback, and the only way back is the opposite button. | One shared **toast with Undo** ("Bears +5 · Undo", "Maya checked in · Undo"). Use it for scores, check-in, verse check and section Next. The perf audit already listed toast/undo as not done. | H | M |

### Today

| # | What's confusing | Change | Value | Effort |
|---|---|---|---|---|
| T1 | **The Today card looks the same all day.** At 9:45 you need Check-in, at 10:30 you need Lead, and at 11:30 you need the recap. Today they're three different places. | Make the card follow the morning. **Before start:** "12 checked in · Check in" next to Lead. **During:** Resume (see N1). **After:** "Save the recap" (see L5). Every piece of data for this already exists. | H | M |
| T2 | **"Work in progress" doesn't say what's missing.** | Show what's missing under the title, worked out from the plan: "No game picked · No deck linked · No memory verse". Tapping it opens the editor at that section. *(This improves the "Supply checklist" idea in IDEAS.md.)* | H | S |

### Sundays list and the editor (Plan)

| # | What's confusing | Change | Value | Effort |
|---|---|---|---|---|
| P1 | **Every row has a 🗑 right beside Lead**, past Sundays included. It's easy to hit, and deleting also lives in the editor's ⋯ menu. | Take 🗑 off the list rows and keep it in ⋯. On past Sundays, swap Lead for **Recap** (or **Copy**). | M | S |
| P2 | **"New Sunday" copies last week's notes, discussion questions, script and cue deck word for word** (`itineraries/new`). A rushed leader can end up running last week's questions and message. | Copy the structure, game choice and timings. For the content, either leave it empty or copy it with an amber **"from Dec 14, check this"** tag that clears once it's edited. Leave section notes behind. | H | S |
| P3 | **The editor header has six controls** (save state, In progress, Ready, File, Lead, ⋯), so on a phone it wraps onto two or three lines above the content. | Keep **Lead** as the one main button and the saved/not-saved dot. Turn the two status buttons into one switch (In progress ⇄ Ready). Move File into ⋯. | M | S |
| P4 | **"Mark this outline before you go?" pops up every time you leave after editing**, even after fixing a single typo. | Drop the pop-up. Show the status switch from P3 at the bottom of the editor instead, and only ask when the Sunday is ≤ 2 days away and still In progress. | M | S |
| P5 | **Lesson title and passage are typed again** even when the sermon series already has them for that date. | See feature F2. | | |

### Leading a Sunday

| # | What's confusing | Change | Value | Effort |
|---|---|---|---|---|
| L1 | **Opening Lead starts the group clock.** Open it at 9:00 to look it over before a 10:30 group, and you get "Group 01:30:00" and every timer runs late. Nothing tells you this happened. | Open on a **Ready to start** screen: the first section, the total time and a big **Start group** button. The clock only starts on that tap. Looking around before then (**Preview**) writes nothing. | H | S |
| L2 | **The thing you need for this section is at the bottom of the card**, under Say, Discussion and Notes: Play game, Present cards, Open verse check. On a phone it's off screen. | Put the section's main action directly under the timer, or in the fixed bottom bar: **[🎮 Play Bible Taboo] [Next →]**. | H | S |
| L3 | **Empty boxes still show** ("— tap Edit to add a script —"), and the Notes box is always open, so one stray tap mid-lesson brings up the keyboard and pushes the screen around. | Hide empty Say and Discussion boxes, with one small "+ Add note or script" link at the bottom. Close Notes up the same way. PLAN_REWORK step 4 promised "Empty boxes don't show". | H | S |
| L4 | **You can't skip a section.** When you're running late, the only way past the game is Next, Next, which marks it as done and puts it in the recap as played. | Make the Upcoming rows tappable: **Skip to here**. Sections in between are marked *skipped* (not done), and the recap says so. | H | M |
| L5 | **The recap is still a separate step that gets skipped** (PLAN_REWORK, problem 4, still open). Coming back to Summary and pressing Save again **adds a second recap**. | The last **Next** saves the recap by itself, and the finish screen shows it with a "How did it go?" box that saves as you type. Summary opens the saved recap for editing instead of adding a new one. | H | M |
| L6 | **The scores in the header have − and + on every leading and game screen** (one mis-tap from changing a score; PLAN_REWORK problem 2). | Header shows the scores only. Tap a score to open a small panel with −1 / +1 / +5, a reason and Undo. | H | S |
| L7 | **The Prayer section doesn't show the prayer list**, and the Bible Reading section only shows the passage reference. | The Prayer section lists open requests (first names, only for people who can see Prayer). Bible Reading gets an **Open passage** link, like the sermon page's "Read (NLT)". | M | S |
| L8 | **Next and Prev need two thumbs and careful aim** when you're holding a Bible or a ball. | Swipe left for Next and right for Prev on the section card, as in the cue-card presenter. A short buzz on phones that support it. | M | S |

### Games

| # | What's confusing | Change | Value | Effort |
|---|---|---|---|---|
| G1 | **The Games list doesn't tell you what a game needs.** Four Corners and True/False need room to move, Pictionary needs a whiteboard, and nothing shows how long a game takes or when you last played it. | Add short tags to each game card: ⏱ 10–15 min · 🏃 needs room · ✏️ whiteboard. Add "Last played Nov 30" from `game_results`. Sort recently played games lower. | M | S |
| G2 | Every game screen has its own layout for points and finishing (PLAN_REWORK step 6, still open). | Same as that plan step. Listed here only so it isn't forgotten. | M | M |

*The games' final score write still overwrites points added during the game (AUDIT #10, "games still to do"). That's a bug, so it's left to the bug-fix session.*

### Teams

| # | What's confusing | Change | Value | Effort |
|---|---|---|---|---|
| E1 | **"End Season & Reset" is still the top-right button on Teams** (PLAN_REWORK problem 5). | Move it into a **Season** card at the bottom of the Scores view. Its confirmation should say what happens to the scores and the roster. | H | S |
| E2 | **"Reason for next point change" sits under the score buttons**, and whatever you type quietly sticks to later taps too. | Use the toast from N4 instead: "Bears +5 · Add reason · Undo". Remove the box. | M | S |
| E3 | **Recent score events have no undo** and show full timestamps with seconds. | Group the list by Sunday, show times as "10:42", and let a swipe or ⋯ on a row reverse it (logged as its own event). | M | S |

### Check-in, kids and the memory verse

| # | What's confusing | Change | Value | Effort |
|---|---|---|---|---|
| K1 | **A kid added at Check-in has no team.** They land in "Unassigned" on Teams, so they're left out of team games and verse-check points until someone finds them there. | Add a team picker to the "+ New kid" form (Bears / Lions / 🎲 random), and a small team-colour dot on each check-in row. Also show "3 kids without a team · Assign" on Check-in. | H | S |
| K2 | **Kids who are already checked in stay mixed into the list**, so with 40 names you scroll past them looking for who's left. | Split the list into **Not here yet** and **Here (18)**, with the second part folded away. Sort by first name. | M | S |
| K3 | **Memory Verse Check lists the whole roster**, including kids who aren't here, and taps don't count until you press **Sync to team totals**. | Show today's checked-in kids first and the rest folded away. Each tap adds its point straight away, with Undo, so there's nothing to sync. | H | S |

### Cue cards and sermons

| # | What's confusing | Change | Value | Effort |
|---|---|---|---|---|
| C1 | **Decks and Sundays only link one way.** A deck doesn't show which Sunday uses it, and you can't add it to a Sunday from the deck. "No deck linked · pick one in the outline" opens the whole editor. | On the deck page: "Used on Dec 28 · Add to a Sunday ›". On Lead: **Pick a deck**, which opens the deck picker right there. | M | S |
| C2 | **Sermon series are completely separate from Sundays** (there's no link in the data). | See feature F2. | | |

### New leaders

| # | What's confusing | Change | Value | Effort |
|---|---|---|---|---|
| O1 | **Once approved, a new leader lands on Today with no explanation.** The only guidance in the app is the "pending" banner. | Show four cards the first time (and again from Settings): *This is your Sunday · Check kids in · Lead it section by section · Chat with the team*. Each one ends on the real screen. | H | S |
| O2 | **Empty screens don't say what to do next.** Examples: Teams with no kids ("No students yet" under each team), Cards with no decks, the Games list when nobody has a team. | Each empty screen gets one sentence and one button that fixes it ("Add your kids · Open roster"). Part of this was in UI_QUICK_WINS "If there is time left". | M | S |

*Visual bugs (cut-off headers and similar) are being fixed in the parallel layout session, so they're left out here.*

---

## 2. New feature ideas

These are new, or improve on something in `IDEAS.md` (marked ↗).

| # | Idea | Who it helps on an actual Sunday | Value | Effort | How it fits what's already there |
|---|---|---|---|---|---|
| F1 | **Practice Sunday**: a demo plan, demo teams and demo kids that write nothing real. | A new leader can try Lead, a game and Verse Check at home on Saturday. Right now test points are real points, because there's one shared database. | H | M | A `practice` flag kept in the app: score, check-in and verse writes go to memory only. Reuses every screen. It also gives O1 something to point at. |
| F2 | **Sermon week → Sunday**: making a Sunday on a date that has a sermon week fills in lesson title, passage and big idea. Lead's Bible Reading section shows the big idea. | Whoever plans the Sunday: one less thing to type, and the kids' lesson matches the main service. | H | S | Match by date first (no migration). Later, an optional `itineraries.sermon_week_id`. The sermon pages already know each week's date. |
| F3 | **Scoreboard on the big screen**: a read-only `/scoreboard` page, full screen, team mascots and scores updating live, with a celebration when points land. Cast it to the room TV. | The room. Middle schoolers care about points far more when they can see them. Leaders stop reading scores out. | M | S | The `useTeams()` store already has Realtime on `teams` (v29). A page with no chrome, like the presenter. ↗ A simpler, safe-for-the-room version of IDEAS' "Run-of-show live". |
| F4 | **Ready for bad Wi-Fi**: the Today card shows "Saved for offline ✓" once the plan, its deck, its game and the roster are on the phone, with a "Save now" button. | Anyone leading where church Wi-Fi drops. Right now you only find out what works offline once you're offline. | H | M | The service worker already stores visited pages and Supabase reads. This visits (prefetches) the Sunday's own pages in the background and reports when it's done. |
| F5 | **Skip, trim and running late**: when Lead says "running late", offer "Trim Discussion to 8 min" or "Skip Free Hangout" so you still finish on time. | The person leading, when the game ran long. | M | M | Builds on L4 (skip) and the timeline maths in `lib/schedule.ts`. |
| F6 | **This week for parents**: one-tap share text or image with the lesson, passage, memory verse and one car-ride question. No kid names. | Parents, through leaders, by text or the church's channels. Extends Sunday into the week. | M | S | Everything comes from the itinerary and its Discussion section. Uses the phone's share menu (Web Share), so the app sends nothing itself. |
| F7 | **Post the plan to Chat**: "Share to Chat" on a Sunday posts a card (title, time, sections, who's leading) that opens the plan. | The leader team on Saturday night. They see the plan without hunting for it, and comments stay with it. | M | S | Chat already has messages and push. This is a new message type with a link. |
| F8 | **Game picker that rotates**: "Pick for me" chooses a ready game not played in the last 4 weeks that fits the room and the time left. | The leader on a Sunday with no game chosen. | M | S | Uses `game_results` plus the tags from G1. Also the fallback for "Let leader pick during group". |
| F9 | **Kid shout-outs**: from any kid's row (Check-in, Verse Check), tap ⭐ for "Kid of the week" or a one-line shout-out. Shows on Today and in the recap. | Leaders noticing kids. Kids hearing their name. A gentle counterweight to team points. | M | S | One small table (`shoutouts`: kid, Sunday, note, by), with the same approved-leaders rule as the v29 kid tables. ↗ Goes well with IDEAS' "Memory verse progress per kid". |
| F10 | **Saturday reminder**: one push to the team on Saturday evening: "Tomorrow: Prodigal Son, plan is ready ✓" or "plan still in progress". | Whoever owns the Sunday, and the rest of the team. | M | M | Push is already set up (`lib/server/push.ts`). Needs a scheduled job (Vercel Cron). ↗ Gets much better once IDEAS' "Who's covering what" exists ("you're on games"). |
| F11 | **Season wrap-up screen**: before End Season, a big screen with the winner, total points, top verse reciters and Sundays played. Then reset. | The last Sunday of a season, which becomes an event instead of a settings button. | L–M | M | Reads `score_events`, `memory_verse_recites` and `summaries`. Fixes E1 at the same time: End Season lives at the end of this screen. |

**From `IDEAS.md`, still worth building and not repeated above:** *Who's covering what* (still the best of those, and it powers F10), *Handoff notes*, *Small groups for discussion* (would sit well in the Discussion section on Lead), *Attendance trends*.

---

## 3. Top 5 to build next

Picked for payoff on the very next Sunday, then for low effort. Each one stands on its own.

| Rank | What | Items | Value | Effort | Why now |
|---|---|---|---|---|---|
| 1 | **Lead screen: start on purpose, main action up top, no empty boxes** | L1 + L2 + L3 | H | S | Every Sunday, every leader. Fixes clocks that run wrong and a game button you have to scroll for. All in one file. |
| 2 | **Recap saves itself, and Resume from anywhere** | L5 + N1 (+ T1 "after" state) | H | M | The recap habit has been an open problem since PLAN_REWORK. Without it, History and the planned attendance and season features have nothing to work from. |
| 3 | **Check-in, teams and verse check work together** | K1 + K3 (+ K2) | H | S | Kids added at the door already slip out of games and points, and it gets worse as check-in gets used. |
| 4 | **Scores you can't fat-finger, and Undo** | L6 + N4 + E1 + E2 | H | M | Points are what the kids care about. This removes the − / + on every screen, the reset button at the top of Teams and the reason box that sticks to later taps. |
| 5 | **A Sunday that plans itself: sermon autofill + "what's missing"** | F2 + T2 + P2 | H | S | Planning gets faster, and last week's questions stop coming back. All from data the app already has. |

Next after these: **O1 + F1** (onboarding plus Practice Sunday) before any new volunteers are invited, and **F3** (scoreboard on the TV), a cheap way to make Sundays feel bigger.
