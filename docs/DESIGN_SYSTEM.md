# Haven design system (v2)

Replaces the dark "emerald glass" idea in `REDESIGN_PLAN.md`. Status: design only. No app code changed yet.
Work happens on `design/ios-premium-rebuild`, never straight on `main`.

## 1. Direction

A light, friendly, content-first system modelled on the patterns social apps use to feel instant (checked in Refero: Instagram feed, stories row, post menu sheet, insights, desktop three-column layout; plus TikTok profile and Canopi/Google Maps sheets). Not a copy: our own colours, type, names and layout, translated to running a guest house.

What we take, as principles:

| Pattern | Our use |
|---|---|
| Stories row with status rings | **Room rings**: gradient ring = needs you (arriving, leaving, to clean), grey = fine, teal = done today. Tap to act. |
| Feed post (header, big media, action row, count, caption) | **Booking card**: guest + room, big room number panel, action icons (check in, pay, message, note), money line, one-line note. |
| Story progress segments | **Day progress bar** under the header: moves done vs total. |
| Five icon-only tab bar, bold when active, centre create | Home, Rooms, + Book, Bookings, Me. Dot under active tab. |
| Post menu bottom sheet (two big tiles, grouped rows, red destructive) | One **action sheet** for every booking: Take payment, Message, then Check out, Move room, Edit, Add note, red Cancel. |
| Dark pill toast with a ring icon | Confirmation after every action ("Checked in · Room 04"). |
| "You're all caught up" check ring | **All clear** and **All paid** moments. |
| Insights page (big number, plain rows) | Owner and reports pages. |
| Three-column web layout (nav, one feed, right rail) | Desktop: labelled nav, one centre feed, right rail "Needs you today". |

## 2. Tokens

**Colour (light, never flat white everywhere)**
- Canvas `#F3F4F8` with a very soft peach and lilac wash at the top corners. Surface `#FFFFFF`. Ink `#0B0B12`, secondary `#5F6472`, tertiary `#9298A6`, line `#E6E8EF`.
- Sunrise gradient `#FFB800 → #FF5A3C → #E0197D`: **only** for room rings, active tab dot, progress, success ring. Never on large areas or buttons.
- Status: due `#E5384F`, done `#0E9F8E`, info `#2F6BFF`, warning `#F59E0B`.
- Primary button is ink black. Secondary is soft grey `#ECEEF4`. Destructive is red text in a sheet row.
- Money is ink, bold, tabular numbers. Due amounts are red. (Gold is dropped.)
- Contrast target: WCAG AA on every text/background pair.

**Type: Figtree** (fallback SF Pro, Segoe UI). Weights 400, 600, 700, 800.
Title 34/38 (800, tight), section 20/26 (700), body 16/24, caption 13/18, big money 40–52 (800).

**Shape and space:** radius 12 (buttons), 18 (cards), 22 (sheets), full for chips and rings. Spacing 4/8/12/16/24. Hairline borders (1px) instead of shadows; one soft shadow only for sheets and phones frames.

**Icons:** outline, 24px, 1.8 stroke, 2.6 when active. One set (lucide). Same size everywhere.

**Controls:** 50px primary button on phone, 38px on desktop. Inputs 48px. Minimum tap target 44px.

## 3. Sound and feel (staff tool, not a slot machine)

Synthesised in the browser (Web Audio), no audio files, under 30 ms to start, all quiet.

| Event | Sound | Also |
|---|---|---|
| Tap (button, tab, chip) | 40 ms soft tick | Light haptic where supported |
| Done (check-in, check-out, room cleaned) | Two rising notes | Ring turns teal, progress bar moves, toast |
| Payment received | Two bright coin-like notes | Success screen with gradient check ring |
| Sent (WhatsApp receipt, reminder) | Short whoosh | Toast |
| Needs you (new arrival, reminder due) | Soft two-note pop | Red dot on bell |
| Problem | Low soft thud | Inline message, never a harsh buzzer |

Levels: **Off / Subtle (default) / Full**, per device, in Settings. Subtle plays only for done, payment and sent. Full adds taps. Never loops, never autoplays, never plays when the app is in the background.

"Addictive" here means satisfying and quick: instant feedback, visible progress through the day, clear "all clear" endings. No streaks, no infinite scroll, no guilt notifications.

## 4. Layout rules

- No horizontal scrolling on any page. Rings row is the only sideways scroller and it snaps and fades at the edge.
- One black action per screen. Everything else is grey or inside the action sheet.
- Phone: large wordmark header, tab bar fixed at the bottom, primary action pinned above the keyboard.
- Tablet: two panes (list left, detail right).
- Desktop: nav 210px, feed column 560px, right rail 300px. The rail holds the account, three numbers and "Needs you today".
- Max 3 lines of text per card. Numbers big, labels small.

## 5. Page by page: purpose, layout, flow

1. **Login**: wordmark, two fields, one black button. "Test accounts" collapses into one row. Enter key submits. Error text under the field.
2. **Today** (home): rings row (Book, then rooms that need you), day progress bar, feed of booking cards for arriving, leaving, to clean. Done cards collapse to a one-line "Done" row. Ends with "All clear". Right rail on desktop.
3. **Rooms**: rings row on top, then floor sections as a grid of room cards (big number, guest, status). Tap opens the action sheet. Filter is one pill control (All, Needs me, Ready).
4. **Bookings**: pill tabs (Upcoming, In house, Past), search, rows with guest, room, dates and money chip. Tap opens the booking card. Desktop: list left, detail right.
5. **New booking** (the + tab): Dates and room, Guest, Review. Sticky bar with total and one button. Prefills last used price and guests. Optional advance on the review step. Confirm sends the WhatsApp booking note.
6. **Booking detail**: the booking card in full: media panel, action row, money rows (total, paid, due), timeline below. The ⋯ opens the action sheet.
7. **Check-in**: ID photo, collect balance (optional), done. Ring turns teal, chime, toast.
8. **Take payment**: big amount, Full/Half/Other chips, Cash/UPI/Card tiles, one button. Success screen "All paid" offers the next step (Check out or Back to Today).
9. **Check-out**: shows bill and due first, then Take payment if needed, then Check out. Room moves to the cleaning list by itself.
10. **Payments and bills**: insights-style header (collected today), list grouped by day, tap for the receipt. Share receipt button.
11. **Quick bill**: amount keypad, item quick-picks, one button. Works offline and syncs later.
12. **Housekeeping**: rings for rooms to clean. Tap "Done" on the card. Tablet and desktop show a four-column board.
13. **Expenses**: Add on top (amount, category tiles, photo), list by day, month total in the header.
14. **Closing and reports**: daily close as a checklist card ending in the "All clear" ring. Reports as insights pages: big number, one chart, plain rows.
15. **Owner overview**: this week's income with chart, rooms filled, due, expenses, check-ins. Tabs for Week and Month.
16. **Staff and permissions**: person rows with role chip. Permissions as switches in a sheet.
17. **History**: searchable timeline, filters in one sheet.
18. **Settings**: grouped rows (Business, Rooms and prices, Staff, Sounds and haptics, Data and backup). Dangerous actions last, in red, with a confirm sheet.

## 6. Build order (each step: commit on the branch + refreshed before/after page)

1. Tokens, Figtree, buttons, inputs, chips, rings, action sheet, toast, sound engine and settings.
2. Shell: phone tab bar, desktop three-column layout, global no-sideways-scroll guard.
3. Today, Rooms, Bookings list.
4. Booking flow: new booking, detail, check-in, payment, success, check-out.
5. Payments, bills, Quick bill, Expenses.
6. Housekeeping, closing and reports, Owner, Staff, History, Settings, Login.
7. Polish: motion, haptics, empty and error states, skeletons.

## 7. Last step (release gate)

- Playwright (Edge, no big download) at 360×800, 375×812, 390×844, 430×932, 768×1024, 1024×768, 1280×800, 1366×768, 1440×900, 1920×1080: no horizontal scroll, no clipped text, no console errors.
- axe: no serious or critical issues. Contrast check on every colour pair.
- Sound check: nothing plays on Off, nothing loops, nothing plays in the background.
- Unit tests and type check pass (the known Windows test failure stays flagged in `CLAUDE.md`).
- Before/after page for every screen at phone, tablet and desktop.
- Vercel preview from the branch, checked by you on your own phone and PC.
- Only after you approve: merge to `main`. Production deploy and the Windows, Android and iOS app builds are separate steps that need your accounts.
