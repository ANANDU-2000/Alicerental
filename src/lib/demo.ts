import type postgres from "postgres";
import { hashPassword } from "./auth";
import { priceBooking } from "./bookings";
import { todayIST, addDays } from "./time";
import { RECEPTION_PRESET, CLEANING_PRESET, ACCOUNTS_PRESET } from "./permissions";

/** Sign-ins for the demo copy only. They are printed on the demo sign-in page on purpose. */
export const DEMO_ACCOUNTS = [
  { username: "demo.owner", name: "Demo Owner", role: "owner" as const, password: "demo-owner-1" },
  { username: "demo.reception", name: "Demo Reception", role: "staff" as const, password: "demo-staff-1", permissions: RECEPTION_PRESET },
  { username: "demo.cleaning", name: "Demo Cleaning", role: "staff" as const, password: "demo-clean-1", permissions: CLEANING_PRESET },
  { username: "demo.accounts", name: "Demo Accounts", role: "staff" as const, password: "demo-accts-1", permissions: ACCOUNTS_PRESET },
];

const GUESTS = [
  ["Arjun Menon", "98470 11122"], ["Fathima Rahman", "94461 23344"], ["Suresh Nair", "99950 55667"], ["Priya Varghese", "97451 88990"],
  ["Rahul Das", "90370 12121"], ["Anjali Thomas", "96330 45454"], ["Mohammed Ashraf", "98950 67676"], ["Lakshmi Iyer", "94950 89898"],
  ["Vishnu Prasad", "81290 23232"], ["Sneha Joseph", "70120 34343"],
];

/**
 * DEMO_SEED=blank: a clean test copy. Only the business settings, the room list and the demo
 * sign-ins (owner and three staff) are created; bookings, payments and expenses are entered
 * through the app.
 */
export const DEMO_BLANK = process.env.DEMO_SEED === "blank";

/** The demo sign-ins that exist in this copy. */
export function demoAccounts() {
  return DEMO_ACCOUNTS;
}

/**
 * Empties the demo schema and fills it with labelled sample data (or a blank start, see DEMO_BLANK).
 * Refuses to run anywhere but a non-public schema.
 */
export async function seedDemo(sql: postgres.Sql) {
  await sql.begin(async (tx) => {
    const [{ schema }] = await tx<{ schema: string }[]>`select current_schema() as schema`;
    if (!schema || schema === "public") throw new Error("Demo reset refused: this is not the demo schema");
    await tx.unsafe(`truncate table activity, cash_adjustments, cash_days, expenses, bills, payments, bookings, cleaning_log, rooms, files, settings, login_attempts, sessions, users restart identity cascade`);
    for (const s of ["booking_code_seq", "receipt_seq", "bill_seq", "invoice_seq", "staff_id_seq"]) await tx.unsafe(`alter sequence ${s} restart`);

    await tx`insert into settings (key, value) values
      ('property', ${tx.json({ name: "Alico Haven (DEMO)", address: "[Building name – demo]\n[Street and area – demo]\n[Town, District, Kerala – PIN – demo]", phone: "+91 00000 00000", email: "demo@example.com", gstin: "", whatsapp: "+91 00000 00001", billFooter: "Thank you for staying with us! (Demo bill: sample data, not a real stay.)", logoFileId: null })}),
      ('stay', ${tx.json({ billingMode: "nights", billingModeConfirmed: false, checkInTime: "12:00", checkOutTime: "11:00", graceMinutes: 60, floorsConfirmed: false })}),
      ('pricing', ${tx.json({ baseOccupancy: 2, extraBedPaise: 30000, extraGuestPaise: 20000, confirmed: false })}),
      ('payments', ${tx.json({ upiId: "", upiName: "", qrFileId: null })})`;
    const rooms = await tx<{ id: number; number: string }[]>`
      insert into rooms (number, floor, rate_ac_paise, rate_nonac_paise, sort_order, description) values
        ('01', 0, 200000, 150000, 1, 'Ground floor, double bed'), ('02', 0, 200000, 150000, 2, 'Ground floor, double bed'),
        ('03', 0, 220000, 150000, 3, 'Ground floor, family room'), ('04', 1, 200000, 150000, 4, 'First floor, double bed'),
        ('05', 1, 200000, 150000, 5, 'First floor, double bed'), ('06', 1, 220000, 150000, 6, 'First floor, balcony'),
        ('07', 1, 200000, 150000, 7, 'First floor, twin beds')
      returning id, number`;
    const users: { id: number; name: string; staff_id: string }[] = [];
    for (const a of demoAccounts()) {
      const [u] = await tx<{ id: number; name: string; staff_id: string }[]>`
        insert into users (username, name, password_hash, role, permissions) values
        (${a.username}, ${a.name}, ${await hashPassword(a.password)}, ${a.role}, ${tx.json(("permissions" in a ? a.permissions : {}) as never)})
        returning id, name, staff_id`;
      users.push(u);
    }
    if (DEMO_BLANK) {
      await tx`insert into activity (user_id, staff_id, user_name, action, detail) values (${users[0].id}, ${users[0].staff_id}, ${users[0].name}, 'demo.reset', 'Blank test copy started')`;
      return;
    }
    const [owner, reception] = users;
    const today = todayIST();
    const snap = { billing_mode: "nights" as const, grace_minutes: 60, base_occupancy: 2, bed_rate_paise: 30000, guest_rate_paise: 20000, check_in_time: "12:00", check_out_time: "11:00" };
    const room = (n: string) => rooms.find((r) => r.number === n)!.id;

    async function booking(o: { room: string; g: number; ac: boolean; in: number; out: number; status: string; adults?: number; beds?: number; pay?: [string, string, number][]; company?: string }) {
      const checkIn = addDays(today, o.in);
      const checkOut = addDays(today, o.out);
      const rate = o.ac ? (["03", "06"].includes(o.room) ? 220000 : 200000) : 150000;
      const c = priceBooking({ ...snap, rate_paise: rate }, { checkIn, checkOut, adults: o.adults ?? 2, extraBeds: o.beds ?? 0, extraPaise: 0, discountPaise: 0 });
      const by = o.g % 2 ? reception.id : owner.id;
      // Bookings are made two days before arrival, but never in the future: a demo booking for next week was made earlier today.
      const made = new Date(Math.min(Date.parse(`${addDays(checkIn, -2)}T10:00:00+05:30`), Date.now() - 3_600_000));
      const [b] = await tx<{ id: number; code: string }[]>`
        insert into bookings (room_id, ac, guest_name, guest_phone, adults, children, extra_beds, company_name, check_in, check_out, status,
          billing_mode, grace_minutes, base_occupancy, rate_paise, bed_rate_paise, guest_rate_paise, units, room_charge_paise, bed_charge_paise,
          guest_charge_paise, total_paise, actual_check_in_at, actual_check_out_at, created_by, updated_by, created_at, source, notes)
        values (${room(o.room)}, ${o.ac}, ${GUESTS[o.g][0]}, ${GUESTS[o.g][1]}, ${o.adults ?? 2}, ${o.g % 3 === 0 ? 1 : 0}, ${o.beds ?? 0}, ${o.company ?? null},
          ${checkIn}, ${checkOut}, ${o.status}, 'nights', 60, 2, ${rate}, 30000, 20000, ${c.units}, ${c.roomCharge}, ${c.bedCharge}, ${c.guestCharge}, ${c.total},
          ${o.status === "checked_in" || o.status === "checked_out" ? new Date(`${checkIn}T14:00:00+05:30`) : null},
          ${o.status === "checked_out" ? new Date(`${checkOut}T10:30:00+05:30`) : null}, ${by}, ${by},
          ${made}, ${o.in === 0 ? "walk_in" : "reservation"}, 'DEMO')
        returning id, code`;
      await tx`insert into activity (at, user_id, staff_id, user_name, action, entity, entity_id, booking_id, detail)
               values (${made}, ${by}, ${users.find((u) => u.id === by)!.staff_id}, ${users.find((u) => u.id === by)!.name},
                       'booking.created', 'booking', ${String(b.id)}, ${b.id}, ${`${b.code} · Room ${o.room} · ${GUESTS[o.g][0]} (demo)`})`;
      for (const [kind, method, amount] of o.pay ?? []) {
        const at = new Date(`${kind === "advance" ? addDays(checkIn, -1) : kind === "final" ? checkOut : checkIn}T11:00:00+05:30`);
        await tx`insert into payments (booking_id, kind, method, amount_paise, status, received_at, recorded_by, verified_by, verified_at)
                 values (${b.id}, ${kind}, ${method}, ${amount}, 'received', ${at < new Date() ? at : new Date()}, ${by}, ${by}, ${at < new Date() ? at : new Date()})`;
      }
      return b;
    }

    // Past stays (checked out and paid).
    await booking({ room: "01", g: 0, ac: true, in: -6, out: -4, status: "checked_out", pay: [["advance", "upi", 100000], ["final", "cash", 300000]] });
    await booking({ room: "05", g: 1, ac: false, in: -5, out: -3, status: "checked_out", pay: [["final", "upi", 300000]] });
    await booking({ room: "03", g: 2, ac: true, in: -3, out: -1, status: "checked_out", beds: 1, adults: 3, company: "Malabar Traders Pvt Ltd", pay: [["advance", "bank", 200000], ["final", "upi", 300000]] });
    // In house now.
    await booking({ room: "02", g: 3, ac: true, in: -1, out: 1, status: "checked_in", pay: [["advance", "upi", 100000]] });
    await booking({ room: "06", g: 4, ac: false, in: -2, out: 0, status: "checked_in", pay: [["advance", "cash", 150000]] });
    // Arrivals today and upcoming.
    await booking({ room: "04", g: 5, ac: true, in: 0, out: 2, status: "confirmed", pay: [["advance", "upi", 50000]] });
    await booking({ room: "07", g: 6, ac: false, in: 2, out: 4, status: "confirmed" });
    await booking({ room: "01", g: 7, ac: true, in: 5, out: 7, status: "confirmed", pay: [["advance", "upi", 100000]] });

    await tx`update rooms set cleaning_status = 'needs_cleaning', cleaning_at = now() where number in ('03', '05')`;
    await tx`update rooms set status = 'maintenance', maintenance_note = 'Demo: AC servicing' where number = '05'`;

    for (const [title, category, amount, method, d] of [
      ["Electricity bill", "electricity", 420000, "upi", -3], ["Cleaning supplies", "supplies", 85000, "cash", -1],
      ["Plumber visit", "maintenance", 120000, "cash", 0], ["Housekeeping wages", "staff", 300000, "cash", 0],
    ] as const) {
      await tx`insert into expenses (title, category, amount_paise, spent_on, method, notes, created_by, updated_by) values (${title}, ${category}, ${amount}, ${addDays(today, d)}, ${method}, 'DEMO', ${owner.id}, ${owner.id})`;
    }
    await tx`insert into activity (user_id, staff_id, user_name, action, detail) values (${owner.id}, ${owner.staff_id}, ${owner.name}, 'demo.reset', 'Demo data reset')`;
  });
}
