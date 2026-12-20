# Alico Haven: project rules for Claude

Read this file at the start of every session. Update it when an architecture or design decision changes.

## Product
Booking, payment, billing and expense app for a 7-room guest house (Vadanappally, Thrissur). Staff (reception, cleaning, accounts) and the owner. Keep it simple: no extra hotel-ERP features.

## Architecture
- Next.js 15 App Router, React 19, Tailwind 4, Postgres (Neon in production). Money is integer paise. Dates use Asia/Kolkata.
- One codebase serves every platform: web/PWA (iPhone, Android, Mac), Windows desktop (Tauri, `desktop/`), Android wrapper (`android/`). All use the same API and business rules.
- Records of bookings, payments, bills are never deleted (DB triggers). Never edit applied migrations; add a new numbered file in `migrations/`.
- Offline: pages cache to IndexedDB; offline bookings are drafts; payments are never recorded offline.

## Safety rules
- Never use production database credentials locally. Local dev uses a throwaway Postgres and `.env.local` (git-ignored) with `DEMO_MODE=1`, `DB_SCHEMA=e2e`.
- Never push to `main` without the owner's go-ahead. Work on `design/*` or `feat/*` branches. No force-push, no branch deletion.
- Do not claim a platform is built, deployed or tested unless it was.

## Design system (source of truth: `src/app/globals.css`, short reference in `DESIGN.md`)
- iOS/macOS feel: system font stack (San Francisco on Apple, Inter elsewhere), large titles, grouped cards, bottom tab bar on phones, sidebar on desktop, bottom sheets for actions on phones, centered dialogs on desktop.
- Colour: warm neutrals, one calm green for the main action. Status colours (green/blue/purple/amber/red) always paired with a word or icon. Avoid gradients and extra accent colours.
- Type roles (`text-page`, `text-body`, `text-meta`, ...), weights 400/500/600. Money uses `tabular` numerals.
- Controls 44 px tall on phones, 36 px from `lg`. Radius 6/10/12/20. Icons: Lucide only, via `src/lib/icons.ts`. No emoji icons.
- One page scroll area; avoid nested scrolling. Sticky action bars on forms.
- Motion: 120/200/280 ms, `--ease-out`, opacity and transform only, respect `prefers-reduced-motion`.
- Every control needs hover, focus-visible, active, disabled, loading and error states. Text contrast at least 4.5:1.
- Phone labels must never truncate: use a short label on small screens (see Today's at-a-glance strip).

## Testing
`npx tsc --noEmit`, `npx vitest run`, `npm run test:e2e` (Playwright and axe, against a demo copy only). Check phone widths 360/375/390/430 and desktop 1280/1440. Take screenshots before and after UI changes.
Known: `src/lib/app-updates.test.ts` fails on Windows checkouts with CRLF line endings (it compares migration file text); not caused by UI work.

## Local dev
Throwaway Postgres on port 55432 (embedded-postgres or Docker), then `node scripts/migrate.mjs --apply --yes` with `MIGRATE_CONFIRM=alico_dev`, then `npx next dev -p 3100`. Demo logins appear on the sign-in page.

## Deploy
Vercel project `alicerental` builds from Git. Builds never run migrations. Production branch: `main` (set in Vercel > Settings > Git). Pushes to other branches get preview URLs.

## Git
Small commits on a feature branch, descriptive messages, merge to `main` only after review.
