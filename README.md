# Alico Haven

Internal booking, payment, billing and expense app for Alico Haven guest house (7 rooms, Vadanappally, Thrissur).

- **Stack:** Next.js 15 (App Router), Tailwind CSS 4, PostgreSQL (Neon), deployed on Vercel.
- **Sections:** Dashboard, Rooms, Bookings (list and calendar), Payments & Bills, Expenses, History (bookings and activity log). Admin: Staff, Reports, Business settings.
- **Rooms** 01–03 on the ground floor and 04–07 on the first floor. Each room has an AC and a Non-AC price; AC or Non-AC is chosen per booking.
- **Guests:** adults, children and extra beds. The room price covers a configurable number of guests; extra beds and extra adults have configurable charges (0 until the owner sets them).
- **Money** is stored as integer paise. Each booking keeps a snapshot of its price and charges, so later price changes never change an existing bill.
- **Payments:** cash must be confirmed in hand. UPI and bank payments that staff have not seen arrive are saved as *waiting for verification* and do not count until someone verifies them. Every payment gets a receipt number.
- **Bills, receipts, invoices:** guest bill, payment receipt and company invoice, printable at 80 mm, 58 mm, A4 and A5, as PDF, and shareable on WhatsApp (click-to-chat; staff press send). Bill numbers are issued once; corrections get a new number and the old one is kept. No tax lines are added; a GSTIN prints only if the owner enters one.
- **Cleaning** is separate from occupancy. Check-out sets the room to *Needs cleaning*; check-in needs it marked *Ready*.
- **Double bookings** are blocked by a Postgres exclusion constraint (`no_overlap` on room + date range).
- **Records** of bookings, payments, expenses and bills cannot be deleted (database triggers). Expenses are soft-deleted with a reason and can be restored. The activity log (with before/after values) cannot be edited or deleted.
- **Daily closing:** opening cash, expected closing cash, close the day; later corrections are recorded as adjustments.
- **Permissions:** per-module actions for each staff member, checked on the server for every request. Each user has a Staff ID recorded on their actions.
- **Timezone:** all business dates use Asia/Kolkata.

## Environment variables

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (Neon pooled URL). |
| `DATABASE_URL_UNPOOLED` | Direct connection, used by migrations and by the demo copy. |
| `SETUP_TOKEN` | One-time code to create the first owner account at `/setup`. |
| `DB_SCHEMA`, `DEMO_MODE` | Demo deployment only: `DB_SCHEMA=demo`, `DEMO_MODE=1`. Never set these on the real deployment. |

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

1. Add `DATABASE_URL`, `DATABASE_URL_UNPOOLED` and `SETUP_TOKEN` to the Vercel project.
2. Deploy. Migrations run during the build and create rooms 01–07 with default prices.
3. Open `/setup`, enter the setup code, and create the owner account.
4. In Admin & settings: confirm the billing rule, the floor layout, guest and extra bed charges, business details and the UPI QR.
5. In Rooms, check AC and Non-AC prices. In Staff, add each person with their permissions.

## Demo

A second Vercel project pointing at the same database with `DB_SCHEMA=demo` and `DEMO_MODE=1` gives a practice copy with sample data in its own schema. It shows demo logins on the sign-in page, has a reset button, and cannot read or change the real (`public`) data. Reset refuses to run unless the connection's schema is not `public`.

## Backup and restore

The owner downloads a backup in Admin & settings > Backup. It holds every booking, payment, bill, expense, closing, activity entry and uploaded file, but no passwords.

To restore into a new database:

```bash
DATABASE_URL=<new empty database> npm run migrate
DATABASE_URL=<new empty database> RESTORE_OWNER_PASSWORD=<new owner password> npm run restore -- alico-haven-backup-YYYY-MM-DD.json
```

The restore runs in one transaction and refuses any database that already has staff or bookings. Owner accounts get the new password. Staff can sign in once the owner sets a new password for each of them in Staff.

## Offline

The app installs as a PWA. Pages opened before keep working offline and show the data last synced to that device (IndexedDB). New bookings made offline are saved as drafts and only become bookings once the server confirms the room is free. Payments are never recorded offline.

## Staging copy for owner testing

`deploy/staging/Dockerfile` builds the app with its own private Postgres inside the container,
so a test copy never touches the real database. On a free Render web service (runtime Docker,
Dockerfile path `deploy/staging/Dockerfile`), no environment variables are needed: it runs as a
blank demo copy (`DEMO_SEED=blank`) with the demo sign-ins (owner, reception, cleaning, accounts), the settings and the room list. Bookings, payments and expenses start empty.
Staff, bookings, payments and expenses are entered through the app. Data is wiped whenever the
instance restarts or sleeps, so use it for testing, never for real bookings.
