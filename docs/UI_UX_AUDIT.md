# UI/UX audit and design research (2026-12-20)

Method: ran the app locally on a throwaway database, reviewed each main page at 390x844 and 1440x900, and compared against real products found with the Refero MCP (web and iOS searches).

## Refero references used
| Need | References (Refero) | What we take |
| --- | --- | --- |
| Booking summary, price breakdown | Volkshotel booking summary (web) | Itemised summary card, tax line, total, one Continue action |
| Guest and check-in forms on phone | Omio passenger forms (iOS), Airbnb check-in method cards (iOS) | Stacked labelled fields, numeric keypad with Done bar, large selectable cards, sticky full-width primary button |
| Payment method choice | Wise "Choose a payment method" bottom sheet, Uber payment options segmented control (iOS) | Bottom sheet with radio rows and fee note, pill segmented control for Personal/Business-style switches |
| Payment status and settings | Shopify payments settings (iOS) | Status badge + short next step on each card, bottom tab bar |
| Receipts | Telegram/Rekki receipt viewer (iOS) | Full-screen receipt with a bottom action bar |
| Dashboards | Weights & Biases, Chargetrip (web) | Uniform card grid, tight metric tiles, filter bar above content |
| Hotel lists | Google Maps hotels (iOS), Tripadvisor (web) | Draggable list sheet, compact rating and price rows |

## Findings
Already good: system font stack, grouped cards, bottom tab bar with centred Book button, sidebar on desktop, press feedback, reduced-motion support, 44 px controls.

Fixed on this branch:
1. Today at-a-glance labels were cut off on phones ("Due from gu...", "Collected to..."): short labels below `sm`.
2. Test-copy banner was clipped on phones: short text below `sm`.
3. Booking rows cut the booking code mid-text on phones: code shown from `sm`.
4. `DESIGN.md` described Manrope and ivory colours that the code no longer uses.

Booking and check-in pass:
5. Booking detail: eight loose action buttons became a two-column grid on phones (primary actions first, short "Reminder" label).
6. New booking: removed the duplicate Review button on phones (the sticky total bar already has it); guest name capitalises words.
7. Check-in sheet (Guest ID, then Payment) already follows the iOS sheet pattern; left unchanged.

Payment and checkout pass:
8. Record payment sheet: quick amount chips (Full, Half) under the amount field; saves typing at the desk.
9. Checkout sheet already shows final bill, paid, balance and a clear Record payment path; left unchanged. Note: the first open is slow in dev only because the route compiles on demand.

Housekeeping and tablet pass:
10. Housekeeping board shows all four columns as a 2x2 board from 768 px (tablet) instead of a stretched phone list; 4 columns from xl.
11. Overflow check: no horizontal scroll at 360 px on Today, Rooms, Bookings, Payments, Expenses, Reports, Staff, Settings, History, Quick bill, and none at 768 px on Rooms, Payments, Housekeeping (measured with scrollWidth in the browser).

Next (not done yet): bookings tab strip needs a fade/scroll hint; check-in, payment and checkout flows as bottom sheets on phones; housekeeping tablet layout; sound settings; icon audit; full Playwright viewport sweep with before/after screenshots.

## Limits
Native iOS app, Android Play build, and installer rebuilds were not done in this pass.
