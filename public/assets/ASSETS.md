# Alico Haven assets

| File | Purpose |
| --- | --- |
| brand/options/option-a-lockup.svg | Logo option A, arched doorway, symbol plus "Alico Haven" wordmark (wordmark outlined from Instrument Serif, so it needs no font) |
| brand/options/option-a-tile.svg | Option A on a forest tile, for app icons and favicon |
| brand/options/option-a-mono.svg | Option A in one colour, for thermal bills and PDFs |
| brand/options/option-b-*.svg | Option B, roof monogram, same three forms |
| brand/options/option-c-*.svg | Option C, house and backwater, same three forms |

Once the owner picks a logo, the chosen files move to brand/ (logo.svg, logo-mono.svg, logo-white.svg, symbol.svg, favicon.svg) and the app icons in /icons are regenerated from the tile. The in-app mark is drawn in code in src/components/shell.tsx (`Logo`).
