# Layout audit: screen fit and cut-off headers

December 2026. Scope: how every screen fits on a phone, tablet and desktop. Functional bugs
and feature ideas are covered elsewhere.

## The main complaint: headers getting cut off

**Cause.** `components/PageHeader.tsx` drew every page title with `truncate` (one line,
then "…"). Almost every sub-page uses it, so any Sunday, deck or series with a real name
lost most of it on a phone: "Christmas Sunday Morning Se…". The home screen's "This
Sunday" card did the same, squeezing the name into the space left beside Edit and Lead:
"Christmas Su…". From tablet width up, the header put its buttons beside the title with
`shrink-0`, so a long button row (the outline editor) could squeeze the title to a few
letters.

**Fix.**

- `PageHeader` titles wrap onto as many lines as they need (`break-words`, tight
  leading). Subtitles wrap too.
- From tablet width up the button group takes at most 60% of the row and the title takes the
  rest, so the title always keeps a readable width.
- The home card shows a short name beside Edit and Lead, and a long name on the full width
  with the buttons underneath. A `flex-wrap` row decides this from the name's length alone.

| | Before | After |
|---|---|---|
| Today, 375 px | ![](docs/layout-audit/today-before.png) | ![](docs/layout-audit/today-after.png) |
| Outline editor, 375 px | ![](docs/layout-audit/edit-before.png) | ![](docs/layout-audit/edit-after.png) |

## How it was checked

- No `.env.local`, so local dev ran in its built-in "local preview" mode. For the check,
  a temporary script (since deleted) answered the app's database calls in the browser with
  fake rows that had long names. Nothing reached Supabase or chclead.com, and no
  production data was read or changed.
- **Automated sweep.** Every route below was loaded at 375 px and 768 px wide. The sweep
  flagged horizontal overflow, elements past the screen edge, clipped or ellipsised
  H1–H3s, and buttons whose label had wrapped. The last run, after the fixes, flagged
  nothing on any route.
- **By eye.** I looked at screenshots at 375, 768 and 1280 px of Today, the outline
  editor, the deck editor, Lead mode, a game, the presenter and Chat.
- Chrome on this computer won't make a window narrower than ~717 px. The phone and tablet
  checks therefore used the app's built-in browser, which emulates 375×812 and 768×1024
  exactly.
- `npx tsc --noEmit` and `npm run build` pass.

## Screens checked

| Screen | Problem found | Fix |
|---|---|---|
| Today `/` | Sunday name truncated to ~10 letters beside Edit/Lead; lesson line truncated | Name wraps; buttons drop below a long name; lesson line gets 2 lines |
| Today calendar (also `/itineraries/calendar`) | Day view title ("Wednesday, December 23") truncated next to the Day/Month switch | Title wraps |
| Sundays `/itineraries` | Row titles cut to one line by the status tag | Titles get 2 lines; the tag no longer squeezes them |
| New Sunday, Summary, Verse check | Title truncate (short titles, so rarely visible) | Fixed by `PageHeader` |
| Outline editor `/itineraries/[id]/edit` | Title truncated; 5–6 header buttons wrapped into ragged rows; on tablet the title squeezed to a few letters; the "⋯" and Excel menus could open off the left edge; the "leave without marking" dialog had no scroll | Title wraps; buttons in two rows (status pair, then Excel · Lead · ⋯ with ⋯ last); "Saved ✓" moved into the subtitle; Excel menu opens to the right on phones; dialog scrolls |
| Lead mode `/itineraries/[id]/lead` | Title truncated; Prev/Next bar sat on the iPhone home indicator | Title wraps; bar pads for the home indicator |
| Games hub, all 11 games (standalone and inside a Sunday), Baseball, unknown game | "← All games" / "← Leader" button could break onto two lines beside a long game name | Back button stays one line; game name wraps |
| Cue cards `/cards`, deck editor `/cards/[id]` | Deck names truncated; 6 header buttons wrapped raggedly; Excel menu could open off-screen | Names wrap or get 2 lines; header is Review · Dry run · Present on one row, then Excel and delete |
| Presenter `/cards/[id]/present` (cards and outline, portrait and turned sideways) | On an iPhone Home Screen app the ✕ / Outline / clock row and the card text started under the status bar and notch, and "Up next" sat on the home indicator | Top row and cards pad for the notch (status bar upright; the matching side edge when turned sideways) and for the home indicator; same for the outline sheet |
| Dry-run quick editor | Cancel row under the status bar; Save bar on the home indicator | Both pad for the safe areas |
| Chat `/chat` | Message box had the home-indicator gap twice (its own plus the tab bar's) | Pads for the home indicator only while the tabs are hidden (typing) |
| Sermons, series, new series | Long series names truncated | Wrap or 2 lines |
| Plans `/plans`, `/plans/[id]` | Same as Sundays | Same fix |
| History `/summaries` | Lesson titles truncated | 2 lines |
| Check-in, Kid page, Prayer, Teams, Settings | No layout problems found (titles now wrap via `PageHeader`) | — |
| Question banks `/admin`, `/admin/pir`, `/admin/prompts`, `/admin/questions` | No layout problems found | — |
| Events new/edit, OAuth consent | No layout problems found | — |
| Offline/syncing banner | Rendered above the sticky header, so in the iPhone Home Screen app it sat under the status bar | Now under the header |

Shared chrome checked: `TopNav` (full, focus and pending modes) pads for the status bar, and its
sticky offset is correct. The bottom `TabBar` and the page's bottom padding (7rem plus the home
indicator) keep content clear of the tabs. `SectionTabs` fits four tabs at 375 px.

## Not changed / follow-ups

- **The safe-area fixes are checked in code only.** A desktop browser always reports 0
  for the iPhone safe areas. The CSS was checked to be valid, but the notch and home-bar
  padding still needs a look on a real iPhone running the Home Screen app.
- List-row subtitles (dates, passages) and the team names in the score strip still end in
  "…" when long. That is by design: they are secondary text in a tight row.
- **Local builds from a worktree get the wrong CSS.** Next picks the main checkout as the
  workspace root (two lockfiles), so Tailwind generates CSS from the main checkout's files.
  New classes from the worktree then never appear in local dev or a local build. The fix
  for this audit was a temporary `relative: true` in `tailwind.config.ts`, since reverted.
  Vercel builds from the repo root and is not affected.
- **The service worker caches dev CSS.** In local dev the service worker serves the
  `/_next/static` CSS cache-first under a file name that never changes, so CSS edits
  don't show until the service worker is removed. This only affects development.
