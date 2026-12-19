import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { listBookings, balances } from "@/lib/bookings";
import { todayIST, addDays } from "@/lib/time";
import { can } from "@/lib/permissions";

export const GET = route(async (_req, { user }) => {
  const sql = db();
  const today = todayIST();
  const seeMoney = can(user, "payments", "view");
  const seeExpenses = can(user, "expenses", "view");
  const [rooms, money, expenses, arrivals, departures, inHouse, upcoming, activity, owed, pendingVerify] = await Promise.all([
    sql<{ id: number; number: string; status: string; cleaning_status: string; occupied: boolean; reserved: boolean }[]>`
      select r.id, r.number, r.status, r.cleaning_status,
        exists(select 1 from bookings b where b.room_id = r.id and b.status = 'checked_in') as occupied,
        exists(select 1 from bookings b where b.room_id = r.id and b.status = 'confirmed' and b.check_in <= ${today} and b.check_out > ${today}) as reserved
      from rooms r where not r.archived order by r.sort_order, r.number`,
    seeMoney
      ? sql<{ method: string; received: number; refunded: number; count: number }[]>`
          select method,
                 coalesce(sum(amount_paise) filter (where kind <> 'refund'), 0)::int as received,
                 coalesce(sum(amount_paise) filter (where kind = 'refund'), 0)::int as refunded,
                 count(*)::int as count
          from payments
          where not voided and status = 'received' and (received_at at time zone 'Asia/Kolkata')::date = ${today}::date
          group by method`
      : Promise.resolve([]),
    seeExpenses
      ? sql<{ total: number; count: number }[]>`select coalesce(sum(amount_paise), 0)::int as total, count(*)::int as count from expenses where deleted_at is null and spent_on = ${today}`
      : Promise.resolve([{ total: 0, count: 0 }]),
    listBookings(sql`b.status = 'confirmed' and b.check_in <= ${today} and b.check_out > ${today}`, sql`order by x.arrival_time nulls last, x.room_number`),
    listBookings(sql`b.status = 'checked_in' and b.check_out <= ${today}`, sql`order by x.room_number`),
    listBookings(sql`b.status = 'checked_in'`, sql`order by x.room_number`),
    listBookings(sql`b.status = 'confirmed' and b.check_in > ${today} and b.check_in <= ${addDays(today, 7)}`, sql`order by x.check_in, x.room_number`, 20),
    can(user, "history", "view")
      ? sql<{ id: number; at: Date; action: string; detail: string; booking_id: number | null; user_name: string | null; staff_id: string | null }[]>`
          select id, at, action, detail, booking_id, user_name, staff_id from activity order by at desc, id desc limit 15`
      : Promise.resolve([]),
    seeMoney ? balances("owed") : Promise.resolve([]),
    seeMoney
      ? sql<{ id: number; booking_id: number; code: string; guest_name: string; amount_paise: number; method: string; receipt_no: string }[]>`
          select p.id, p.booking_id, b.code, b.guest_name, p.amount_paise, p.method, p.receipt_no
          from payments p join bookings b on b.id = p.booking_id where p.status = 'pending' and not p.voided order by p.received_at`
      : Promise.resolve([]),
  ]);

  const seeIds = can(user, "checkin", "edit");
  const [idMissing, formC, week] = await Promise.all([
    seeIds
      ? sql<{ id: number; code: string; guest_name: string; room_number: string; reason: string | null }[]>`
          select b.id, b.code, b.guest_name, r.number as room_number, b.id_skip_reason as reason
          from bookings b join rooms r on r.id = b.room_id
          where b.status = 'checked_in'
            and not exists (select 1 from files f where f.kind = 'guest_id' and f.ref_id = b.id and f.deleted_at is null)
          order by r.number`
      : Promise.resolve([]),
    seeIds
      ? sql<{ id: number; code: string; guest_name: string; room_number: string; checked_in_at: Date }[]>`
          select b.id, b.code, b.guest_name, r.number as room_number, b.actual_check_in_at as checked_in_at
          from bookings b join rooms r on r.id = b.room_id
          where b.foreign_guest and b.status = 'checked_in' and b.actual_check_in_at > now() - interval '24 hours'
          order by b.actual_check_in_at`
      : Promise.resolve([]),
    seeMoney
      ? sql<{ day: string; net: number }[]>`
          select to_char(d, 'YYYY-MM-DD') as day,
                 coalesce((select sum(case when kind = 'refund' then -amount_paise else amount_paise end) from payments
                           where not voided and status = 'received' and (received_at at time zone 'Asia/Kolkata')::date = d::date), 0)::int as net
          from generate_series(${addDays(today, -6)}::date, ${today}::date, interval '1 day') d order by d`
      : Promise.resolve([]),
  ]);

  const byMethod = { cash: 0, upi: 0, bank: 0, other: 0 };
  let collected = 0, refunded = 0, count = 0;
  for (const m of money) {
    byMethod[m.method as keyof typeof byMethod] = m.received - m.refunded;
    collected += m.received;
    refunded += m.refunded;
    count += m.count;
  }
  const roomCards = rooms.map((r) => ({
    ...r,
    state: r.status === "maintenance" ? "maintenance" : r.occupied ? "occupied" : r.reserved ? "reserved" : "available",
  }));
  return {
    today,
    rooms: {
      total: rooms.length,
      available: roomCards.filter((r) => r.state === "available").length,
      reserved: roomCards.filter((r) => r.state === "reserved").length,
      occupied: roomCards.filter((r) => r.state === "occupied").length,
      maintenance: roomCards.filter((r) => r.state === "maintenance").length,
      needsCleaning: roomCards.filter((r) => r.cleaning_status !== "ready").length,
      readyForGuests: roomCards.filter((r) => r.state !== "occupied" && r.state !== "maintenance" && r.cleaning_status === "ready").length,
      list: roomCards,
    },
    money: seeMoney ? { collected, refunded, net: collected - refunded, count, byMethod, pendingVerify } : null,
    expenses: seeExpenses ? expenses[0] : null,
    arrivals,
    departures,
    inHouse,
    upcoming,
    pending: seeMoney ? { total: owed.reduce((s, b) => s + b.balance, 0), count: owed.length, items: owed.slice(0, 8) } : null,
    activity,
    idMissing,
    formC,
    week: seeMoney ? week : null,
  };
}, { perm: ["dashboard", "view"] });
