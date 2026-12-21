# Alico Haven: premium glass redesign plan

> **Replaced by `docs/DESIGN_SYSTEM.md` (light "Haven" system).** The dark emerald glass direction below was rejected.

Status: plan only. No code changed yet. Work happens on `design/ios-premium-rebuild`, never straight on `main`.

## 1. What is wrong today (from the screenshots and your notes)

- White flat background and white cards everywhere. It reads as a generic admin template, not premium.
- Too much on each screen: 11 sidebar items, chip rows, banners, helper text and several buttons all compete.
- Scrolling problems: chip and tab rows push sideways on phones, some tables and strips scroll horizontally.
- Phone flow is long: check-in, payment and booking need too many taps and the primary action is not always in thumb reach.
- Icons are mixed in size and weight. Type sizes are too close together, so nothing leads the eye.

## 2. Reference lock (Refero research)

| Reference | What we take (as a principle, not a copy) |
|---|---|
| Frame.io "cinematic glass currents" | Translucent windows floating over soft coloured light on a dark base |
| Superwhisper "dusk-lit desktop theatre" | Deep dusk base, soft silver edges, compact desktop-style controls |
| Canopi (iOS) | Blurred dark background with translucent rounded cards and one bright primary button |
| Google Maps hotels (iOS) | Draggable bottom sheet with a handle, so lists never take the whole screen |
| Revolut Travel (iOS) | Big title plus a pill segmented control instead of many chips |
| Tripsy (iOS) | One summary bar of 3 numbers on top, detail cards below |
| Vimcal, GlossGenius | Calendar workspace with an icon rail, mini month and a right-side detail panel |
| Cal.com bookings | Clean row list with the actions kept inside each row |

Rejects: pure black, neon colours, blur on every element (slow on cheap Android and old Windows PCs), copying any brand's look.

## 3. Visual direction: "Emerald night glass"

- **Background:** deep green-black (`#07140f`) with 3 soft, slow, fixed light blobs (emerald, teal, a little champagne). No white anywhere.
- **Glass levels:** level 1 cards (white 6%, blur 20), level 2 raised panels (10%, blur 28), level 3 sheets and menus (16%, blur 40). Each has a 1px light edge on top and a soft shadow.
- **Colour roles:** emerald `#4fd1a1` is the main action. Champagne `#e8c98a` is money only. Amber, red and blue stay as status colours, tuned for dark.
- **Type:** system font (San Francisco / Segoe / Inter). Page title 30/36, section 20/26, body 16/24 on phone, caption 13/18. Money uses tabular numbers. Weights 500 and 600 only.
- **Icons:** one set (lucide), 22px, 1.75 stroke, filled when active, same size in tab bar, rail and buttons.
- **Controls:** 48px high on phone, 40px on desktop. Glass fields with a clear emerald focus ring.
- **Motion:** 180–240 ms, ease-out, press scale 0.98. Soft haptic on phone where supported. Everything respects reduced motion.
- **Safety nets (important):**
  - Text contrast checked to WCAG AA on every glass level.
  - A solid fallback colour when the device can't blur (`@supports`, and the "reduce transparency" setting).
  - Blur budget: at most 3 blurred layers on screen at once.
  - Risk to confirm with you: dark glass is harder to read in bright sunlight, such as a phone used outside. If that matters, we add a "Day" variant later.

## 4. Layout rules for every page

- No horizontal scrolling on any page at any width (global overflow guard, plus audits). Chip rows wrap or become one pill control.
- One primary action per screen. Everything else goes in a "More" menu or a bottom sheet.
- Phone: large title, floating glass tab bar (Today, Rooms, + Book, Bookings, More), primary button pinned at the bottom in thumb reach, safe-area aware.
- Tablet: two panes (list left, detail right) instead of a stretched phone view.
- Desktop: slim icon rail (5 items plus More), top command bar (search, Quick bill, New booking), optional right detail panel from 1280px.
- Max 3 lines of text per card. Numbers big, labels small.

## 5. Page by page

Each page gets: problem → new layout (phone, tablet, desktop) → flow change.

1. **Login** – Glass card centred over the aurora. Demo accounts collapse into one "Test accounts" row. One button.
2. **Today** – Summary strip of 3 numbers (Free tonight, In house, Due). "Today's moves" as a single glass list: Arriving, Leaving, To clean, each with its one button. Desktop adds a right panel with money and a mini floor plan.
3. **Rooms and floor plan** – Room tiles become glass tiles with status colour edge. Filter chips become one segmented control (All / Needs me / Ready). Tapping a room opens a side panel (desktop) or bottom sheet (phone) with the next action first.
4. **Bookings list** – Pill tabs (Upcoming, In house, Past). Search on top. Rows show guest, room, dates, money due. Row actions live in a swipe or "…" menu.
5. **New booking** – 3 short steps in one sheet: Dates and room → Guest → Review and pay. Sticky bottom bar shows total and the one button. Remembers last choices.
6. **Booking detail** – Top card: guest, room, dates, status. Money card: paid, due, one "Take payment" button. Actions in a bottom action bar. Timeline moved lower.
7. **Check-in sheet** – Guest ID photo, then payment, then done. One screen per decision, progress dots, no keyboard overlap.
8. **Payment sheet** – Amount, quick Full/Half chips, method as 3 big tiles (Cash, UPI, Card), share receipt on success.
9. **Checkout** – Shows what is due first, then the bill, then confirm. Auto-creates the cleaning task.
10. **Payments and bills** – Summary strip, list grouped by day, filters in one sheet. Bill opens as a clean receipt view.
11. **Quick bill** – Big amount keypad, item quick-picks, one button. Works offline.
12. **Housekeeping** – Phone: pill selector per status. Tablet and desktop: board. Tap to mark clean with a soft confirmation.
13. **Expenses** – Add on top (amount, category tiles, photo). List grouped by day. Month total in the header.
14. **Closing and reports** – Daily close as a checklist card. Reports as 3 key charts, the rest behind "More detail". No tables that scroll sideways (cards on phone).
15. **Owner overview** – One-glance health: income, occupancy, due, alerts.
16. **Staff and permissions** – Cards per person with role pill. Permission toggles in a sheet.
17. **History** – Searchable timeline with filters in one sheet.
18. **Settings** – Grouped glass sections (Business, Rooms and prices, Staff, Data and backup). Dangerous actions at the bottom, in red, with a confirm.

## 6. Build order (each step is a commit on the branch, with before/after screenshots)

1. Tokens and glass components: background, surfaces, buttons, fields, icons, type scale, fallbacks.
2. App shell: desktop rail and command bar, phone floating tab bar, global no-horizontal-scroll guard.
3. Today, Rooms, Bookings list.
4. Booking flow: new booking, detail, check-in, payment, checkout.
5. Payments, bills, Quick bill, Expenses.
6. Housekeeping, Reports and closing, Owner, Staff, History, Settings, Login.
7. Polish: motion, haptics, empty and error states, skeletons.

## 7. Last step (release gate)

- Automated checks at 360×800, 375×812, 390×844, 430×932, 768×1024, 1024×768, 1280×800, 1366×768, 1440×900, 1920×1080:
  - Playwright (using Edge, so no big download): no horizontal scroll, no clipped text, no console errors.
  - axe accessibility: no serious or critical issues. Contrast check on each glass level.
  - Speed check on a throttled mobile profile (blur must not drop scroll below smooth).
- Unit tests and type check pass (the one known Windows test failure noted in `CLAUDE.md` stays flagged).
- Refreshed before/after page for every screen at 3 sizes.
- Vercel preview from the branch, checked by you on your own phone and PC.
- Only after you approve: merge to `main`. Production deploy and the Windows, Android and iOS app builds stay separate steps that need your accounts.
