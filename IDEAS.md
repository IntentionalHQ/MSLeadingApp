# Leader tools: ideas

What a middle-school leader team needs on a Sunday morning that the app
doesn't do yet. Value = how much it helps the team on an actual Sunday.
Effort = rough build size in this codebase (S = an afternoon, M = a day or
two, L = a week or more).

The app already covers: planning a Sunday, leading it section by section,
games and points, team rosters, cue cards, sermon series, the calendar,
chat and push. What's missing is mostly about **the kids as people**: who
came, who's new, who we haven't seen, what we need to know about them, and
what we're praying about.

## Built in this round

| # | Idea | Value | Effort | Why it was picked |
| --- | --- | --- | --- | --- |
| 1 | **Check-in** (attendance) | High | S–M | The first thing that happens every Sunday. Today it's a head count or nothing. Builds straight on the existing student roster, and everything below (visitors, "haven't seen lately", birthdays) needs it. |
| 2 | **First-timers and follow-up** | High | S | A new kid who isn't followed up rarely comes back. Adding a new kid at the door marks them as a first-timer; the follow-up list shows who still needs a hello this week and who did it. Same table as check-in, so it's nearly free. |
| 3 | **Haven't seen lately** | High | S | Kids drift away quietly. Worked out from check-ins alone: anyone who was coming regularly and has missed the last three Sundays shows up, with the date they were last here. No new data. |
| 4 | **Kid care notes**: birthdays, allergies, good to know | High | S | Snacks and games with food are a real allergy risk, and a birthday shout-out is the easiest win of the year. Birthday is month and day only (no year). Allergy badges show on the check-in list; birthdays this week show on Today. |
| 5 | **Prayer requests** | Medium–High | S | Leaders already share these in chat and they scroll away. A short list the team can keep praying through, marked answered when it is. |

All five are approved-leaders-only in the database (row-level security), and
each part has a switch in Settings → What users can see, so the admin can
make Check-in, Kid care notes or Prayer requests admin-and-manager-only.

## Good ideas, not built yet

| Idea | Value | Effort | Notes |
| --- | --- | --- | --- |
| **Who's covering what** (serving schedule) | High | M | Per Sunday: who's leading, who's on games, who's at the door, who's out. Fits on the Sunday plan or the calendar. Needs a leader picker and a "can't make it" flow to be worth it. Best next build. |
| **Run-of-show live on every phone** | Medium | M | Leader Mode already runs the Sunday on one phone. Broadcasting the current section (Supabase Realtime) would let the other leaders see "we're on Discussion, 4 min left". Mostly plumbing; needs care so a second phone can't skip the leader's section. |
| **Handoff notes** | Medium | S | "Next week: Jake had a rough day, check in." A note on the Sunday recap that shows on the next Sunday's Today card. Small, but overlaps with the recap and with kid care notes. |
| **Small groups for discussion** | Medium | S–M | Split today's checked-in kids into discussion groups with a leader each, reshuffle with one tap. Needs check-in (now built). |
| **Supply checklist** | Medium | S | Per Sunday: prizes, snacks, markers, the ball. Could live on the Sunday plan as a checklist section type. |
| **Attendance trends** | Medium | S | Kids per Sunday over the season, first-timers who came back. All the data is in check-ins now; just a chart. |
| **Parent contact / pickup** | Medium | M | Useful, but phone numbers and pickup permissions are better kept in the church's own check-in system. Don't duplicate them here without a clear reason and the church's OK. |
| **Incident notes** (safeguarding) | High when needed | M | These belong in the church's official process, in person and on paper, not in a group app. Deliberately not built. If wanted later: staff-only, write-once, never in chat. |
| **Memory verse progress per kid** | Low–Medium | S | `memory_verse_recites` already records who said the verse. A per-kid streak on the kid's page would be cheap. |
| **Kid photos on the roster** | Low | M | Helps new leaders learn names, but photos of minors need parent consent. Skip. |

## Care rules for kid data

- Approved leaders only, enforced by the database, not just hidden in the app.
- Birthday is month and day, never the year.
- Allergies and notes stay short and practical ("peanuts, has an EpiPen",
  "sit near a leader during games"). No medical history, no family details,
  no parent contact info.
- Prayer requests: first names only. Anything about a kid's safety goes to
  the staff person in charge, in person, never into the app.
