import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { listBookings, balances } from "@/lib/bookings";
import { todayIST, addDays } from "@/lib/time";

export const GET = route(async () => {
  const sql = db();
  const today = todayIST();
  const [rooms, income, arrivals, departures, inHouse, upcoming, activity, owed, upcomingDue] = await Promise.all([
    sql<{ total: number; maintenance: number }[]>`
      select count(*)::int as total, count(*) filter (where status = 'maintenance')::int as maintenance from rooms`,
    sql<{ collected: number; refunded: number; count: number }[]>`
      select coalesce(sum(amount_paise) filter (where kind <> 'refund'), 0)::int as collected,
             coalesce(sum(amount_paise) filter (where kind = 'refund'), 0)::int as refunded,
             count(*)::int as count
      from payments
      where not voided and (received_at at time zone 'Asia/Kolkata')::date = ${today}::date`,
    listBookings(sql`b.status = 'confirmed' and b.check_in <= ${today} and b.check_out > ${today}`, sql`order by x.check_in, x.room_number`),
    listBookings(sql`b.status = 'checked_in' and b.check_out <= ${today}`, sql`order by x.room_number`),
    listBookings(sql`b.status = 'checked_in'`, sql`order by x.room_number`),
    listBookings(sql`b.status = 'confirmed' and b.check_in > ${today} and b.check_in <= ${addDays(today, 7)}`, sql`order by x.check_in, x.room_number`, 20),
    sql<{ id: number; at: Date; action: string; detail: string; booking_id: number | null; user_name: string | null }[]>`
      select a.id, a.at, a.action, a.detail, a.booking_id, u.name as user_name
      from activity a left join users u on u.id = a.user_id order by a.at desc, a.id desc limit 12`,
    balances("owed"),
    balances("upcoming"),
  ]);
  const occupiedRoomIds = new Set(inHouse.map((b) => b.room_id));
  const pendingTotal = owed.reduce((s, b) => s + b.balance, 0);
  const expected = upcomingDue.reduce((s, b) => s + b.balance, 0);
  return {
    today,
    rooms: {
      total: rooms[0].total,
      occupied: occupiedRoomIds.size,
      maintenance: rooms[0].maintenance,
      available: rooms[0].total - rooms[0].maintenance - occupiedRoomIds.size,
    },
    income: { collected: income[0].collected, refunded: income[0].refunded, net: income[0].collected - income[0].refunded, count: income[0].count },
    arrivals,
    departures,
    inHouse,
    upcoming,
    pending: { total: pendingTotal, count: owed.length, items: owed.slice(0, 8) },
    expectedFromUpcoming: expected,
    activity,
  };
});
