import { db } from "@/lib/db";
import { route, HttpError } from "@/lib/api";
import { balances } from "@/lib/bookings";
import { todayIST, addDays } from "@/lib/time";

/** Month report: what was earned (bookings), what actually came in, what went out. */
export const GET = route(async (req) => {
  const month = req.nextUrl.searchParams.get("month") || todayIST().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError(400, "Choose a valid month");
  const start = `${month}-01`;
  const nextMonth = new Date(`${start}T00:00:00Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const end = nextMonth.toISOString().slice(0, 10); // exclusive
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000);
  const sql = db();
  // Month to date: nights from the 1st through tonight, or the whole month once it has ended.
  const today = todayIST();
  const toDateEnd = today < start ? start : today >= end ? end : addDays(today, 1);
  const [revenue, cancels, collections, expenses, expByCat, occupancy, rooms, daily, owed, stayed, counts] = await Promise.all([
    // Stays that ended (checked out) this month: their final bills.
    sql<{ total: number; count: number; room: number; extras: number; discounts: number }[]>`
      select coalesce(sum(total_paise), 0)::int as total, count(*)::int as count,
             coalesce(sum(room_charge_paise + bed_charge_paise + guest_charge_paise), 0)::int as room,
             coalesce(sum(extra_paise), 0)::int as extras, coalesce(sum(discount_paise), 0)::int as discounts
      from bookings where status = 'checked_out' and (actual_check_out_at at time zone 'Asia/Kolkata')::date >= ${start}::date
        and (actual_check_out_at at time zone 'Asia/Kolkata')::date < ${end}::date`,
    sql<{ total: number; count: number; no_show: number }[]>`
      select coalesce(sum(cancel_charge_paise), 0)::int as total, count(*)::int as count, count(*) filter (where cancel_type = 'no_show')::int as no_show
      from bookings where status = 'cancelled' and (cancelled_at at time zone 'Asia/Kolkata')::date >= ${start}::date
        and (cancelled_at at time zone 'Asia/Kolkata')::date < ${end}::date`,
    sql<{ method: string; kind: string; total: number; count: number }[]>`
      select method, kind, sum(amount_paise)::int as total, count(*)::int as count from payments
      where not voided and status = 'received' and (received_at at time zone 'Asia/Kolkata')::date >= ${start}::date
        and (received_at at time zone 'Asia/Kolkata')::date < ${end}::date group by method, kind`,
    sql<{ total: number; count: number }[]>`select coalesce(sum(amount_paise), 0)::int as total, count(*)::int as count from expenses where deleted_at is null and spent_on >= ${start} and spent_on < ${end}`,
    sql<{ category: string; total: number }[]>`select category, sum(amount_paise)::int as total from expenses where deleted_at is null and spent_on >= ${start} and spent_on < ${end} group by category order by total desc`,
    // Nights sold inside this month (stays that happened or are booked).
    sql<{ nights: number }[]>`
      select coalesce(sum(upper(stay * daterange(${start}::date, ${end}::date, '[)')) - lower(stay * daterange(${start}::date, ${end}::date, '[)'))), 0)::int as nights
      from bookings where status in ('confirmed', 'checked_in', 'checked_out') and stay && daterange(${start}::date, ${end}::date, '[)')`,
    sql<{ n: number }[]>`select count(*)::int as n from rooms where not archived`,
    sql<{ day: string; collected: number; refunded: number; expenses: number }[]>`
      with d as (select generate_series(${start}::date, ${addDays(end, -1)}::date, interval '1 day')::date as day)
      select to_char(d.day, 'YYYY-MM-DD') as day,
        coalesce((select sum(amount_paise) from payments where not voided and status = 'received' and kind <> 'refund' and (received_at at time zone 'Asia/Kolkata')::date = d.day), 0)::int as collected,
        coalesce((select sum(amount_paise) from payments where not voided and status = 'received' and kind = 'refund' and (received_at at time zone 'Asia/Kolkata')::date = d.day), 0)::int as refunded,
        coalesce((select sum(amount_paise) from expenses where deleted_at is null and spent_on = d.day), 0)::int as expenses
      from d order by d.day`,
    balances("owed"),
    sql<{ nights: number }[]>`
      select coalesce(sum(upper(stay * daterange(${start}::date, ${toDateEnd}::date, '[)')) - lower(stay * daterange(${start}::date, ${toDateEnd}::date, '[)'))), 0)::int as nights
      from bookings where status in ('checked_in', 'checked_out') and stay && daterange(${start}::date, ${toDateEnd}::date, '[)')`,
    sql<{ bookings: number; checkins: number }[]>`
      select count(*) filter (where (created_at at time zone 'Asia/Kolkata')::date >= ${start}::date and (created_at at time zone 'Asia/Kolkata')::date < ${end}::date)::int as bookings,
             count(*) filter (where (actual_check_in_at at time zone 'Asia/Kolkata')::date >= ${start}::date and (actual_check_in_at at time zone 'Asia/Kolkata')::date < ${end}::date)::int as checkins
      from bookings`,
  ]);
  const by = { cash: 0, upi: 0, bank: 0, other: 0 };
  let received = 0, refunded = 0;
  for (const c of collections) {
    const sign = c.kind === "refund" ? -1 : 1;
    by[c.method as keyof typeof by] += sign * c.total;
    if (sign > 0) received += c.total;
    else refunded += c.total;
  }
  const available = rooms[0].n * days;
  const daysToDate = Math.round((Date.parse(toDateEnd) - Date.parse(start)) / 86_400_000);
  const availableToDate = rooms[0].n * daysToDate;
  return {
    month,
    days,
    revenue: { stays: revenue[0], cancellationCharges: cancels[0], total: revenue[0].total + cancels[0].total },
    collections: { received, refunded, net: received - refunded, byMethod: by },
    expenses: { ...expenses[0], byCategory: expByCat },
    net: received - refunded - expenses[0].total,
    // Booked room-nights for the whole month, including bookings that haven't arrived yet.
    occupancy: { nightsSold: occupancy[0].nights, nightsAvailable: available, percent: available ? Math.round((occupancy[0].nights / available) * 1000) / 10 : 0 },
    // Occupancy so far: room-nights guests actually stayed (checked in or out) ÷ room-nights available, 1st through tonight.
    // Rooms out of service still count as available, because the app doesn't record when a room was closed.
    occupancyToDate: {
      from: start, through: addDays(toDateEnd, -1), days: daysToDate, rooms: rooms[0].n,
      nightsStayed: stayed[0].nights, nightsAvailable: availableToDate,
      percent: availableToDate ? Math.round((stayed[0].nights / availableToDate) * 1000) / 10 : 0,
    },
    outstanding: { total: owed.reduce((s, b) => s + b.balance, 0), count: owed.length },
    counts: counts[0],
    daily,
  };
}, { perm: ["reports", "view"] });
