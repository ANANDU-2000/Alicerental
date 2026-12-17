# Alico Haven

Internal booking, payment and billing app for Alico Haven guest house (7 rooms, Vadanappally, Thrissur).

- **Stack:** Next.js 15 (App Router), Tailwind CSS 4, PostgreSQL (Neon), deployed on Vercel.
- **Sections:** Dashboard, Rooms, Bookings, Payments & Bills, History, plus Settings.
- **Money** is stored as integer paise. Each booking keeps a snapshot of its price, so changing a room's price never changes an existing bill.
- **Double bookings** are blocked by a Postgres exclusion constraint (`no_overlap` on room + date range), so two staff booking the same room at once cannot both succeed.
- **Records** of bookings and payments cannot be deleted (database trigger). Bookings are cancelled; payments are voided with a reason.
- **Billing rule** (per night or per 24 hours) is a setting and must be confirmed by the owner in Settings.
- **Timezone:** all business dates use Asia/Kolkata.

## Environment variables

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (Neon pooled URL). Added automatically when Neon is connected in Vercel. |
| `SETUP_TOKEN` | One-time code to create the first owner account at `/setup`. |

## Commands

```bash
npm install
npm run migrate      # apply migrations/*.sql (also runs before every build)
npm run dev
npm test             # pricing and date rules
npm run test:api     # end-to-end API test against DATABASE_URL (use a throwaway database)
npm run build
```

## First run

1. Connect a Neon database to the Vercel project and set `SETUP_TOKEN`.
2. Deploy. Migrations run during the build and create the 7 rooms with default prices.
3. Open `/setup`, enter the setup code, and create the owner account.
4. In Settings, confirm the billing rule, check property details, and add staff accounts.
5. In Rooms, confirm room numbers, AC/Non-AC and prices.

## Offline

The app installs as a PWA. Pages opened before keep working offline and show the data last synced to that device (stored in IndexedDB). New bookings made offline are saved as drafts and only become bookings once the server confirms the room is free. Payments are never recorded offline.
