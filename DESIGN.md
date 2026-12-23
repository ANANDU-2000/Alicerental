# Alico Haven design system

The full plan, with reasons and open questions, is the "Alico Haven redesign plan" doc. This file is the short reference for anyone changing the code.

## Tokens (src/app/globals.css)

| Token | Value | Use |
| --- | --- | --- |
| canvas | #F7F4EF | App background (warm ivory) |
| surface | #FFFFFF | Panels, sheets, inputs |
| raised | #FBF9F5 | Sidebar, table headers |
| sunken | #EFEAE2 | Wells, map floor plates |
| ink / ink-2 / ink-3 | #242923 / #4A4C46 / #6B6A63 | Text. ink-3 is 4.95:1 on canvas |
| line / line-2 | #E8E3DC / #D9D2C7 | Dividers |
| line-control | #8F877A | Input borders (3.55:1 on white) |
| brand-600 | #173D32 | Deep forest: primary buttons (white on it 12.0:1) |
| brand-700 | #22574A | Hover, links |
| brand-100 | #DDE6D7 | Soft sage: selection, active nav |
| brand-500 | #2F6B57 | Focus ring |
| terra-500 | #B95D40 | Illustration only, never text (white on it 4.47:1) |
| terra-600 | #A9502F | Urgent actions, "needs you" (white on it 5.4:1) |
| sand-200 | #E9E1D6 | Neutral chips |

Status tints (ok, warn, bad, info, plum) are near the canvas in lightness, so a status always shows its word and icon too.

## Type

- Manrope (self-hosted, @fontsource-variable/manrope) for everything people read and type. Weights 400, 500, 600 only.
- Instrument Serif (self-hosted, @fontsource/instrument-serif, SIL OFL) via the `font-display` class, for page titles, room names and large times only. Never for money.
- Roles: `text-display`, `text-page`, `text-section`, `text-card`, `text-body`, `text-meta`, `text-overline` (uppercase, +0.08em), `text-button`, `text-figure` (tabular money).

## Sizes

Controls are 44 px tall on phones and 36 px from the `lg` breakpoint; compact buttons 40 / 30 px. Radius: 6 small, 10 controls, 14 panels, 20 sheets.

## Motion

Durations 120 / 200 / 280 ms, easing `--ease-out`. Only opacity and transform animate. `prefers-reduced-motion` turns movement off.

## Icons

Lucide, mapped by meaning in `src/lib/icons.ts`. No icons in tinted squares.

## Front desk, POS style (Dec 2026)

Today and the front-desk sheets work like a shop till: big buttons, one colour per job, one button to finish.

| Job | Colour | White text contrast |
| --- | --- | --- |
| New booking / selected tile | #2563D9 | 5.4:1 |
| Check in / money received | #1A7F45 | 5.0:1 |
| Collect money | #B35A00 | 4.8:1 |
| Check out | #26272B | 14.9:1 |

- Today: four action tiles (New booking, Check in, Collect, Check out) with counts, then one card per room with its next job on a big button, then Today's moves.
- Tiles are 104 px tall on phones, 118 px from `sm`. Big buttons are 48 px, sheet footers 56 px.
- Pieces live in `src/components/front-desk/pos.tsx`: `ActionTile`, `BigButton`, `BigLink`, `PickTile`, `PayPanel` (how much, how, one button), `CollectSheet`, `PickSheet`.
- Money rules are unchanged: cash counts when the button is pressed; UPI and bank count only when someone ticks that the money arrived, otherwise they wait in Payments.
