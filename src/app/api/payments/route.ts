import { db } from "@/lib/db";
import { route, HttpError } from "@/lib/api";
import { balances } from "@/lib/bookings";
import { isDate, todayIST, daysBetween } from "@/lib/time";

/** Payments received between from and to (India dates, inclusive), plus unsettled balances. */
export const GET = route(async (req) => {
  const p = req.nextUrl.searchParams;
  const today = todayIST();
  const from = p.get("from") || today;
  const to = p.get("to") || today;
  if (!isDate(from) || !isDate(to) || to < from) throw new HttpError(400, "Choose valid dates");
  if (daysBetween(from, to) > 400) throw new HttpError(400, "Choose a range of at most 400 days");
  const sql = db();
  const [payments, owed, upcoming, refunds] = await Promise.all([
    sql<{ id: number; booking_id: number; code: string; guest_name: string; room_number: string; kind: string; method: string; amount_paise: number; reference: string | null; received_at: Date; recorded_by_name: string | null; voided: boolean; void_reason: string | null }[]>`
      select p.id, p.booking_id, b.code, b.guest_name, r.number as room_number, p.kind, p.method, p.amount_paise,
             p.reference, p.received_at, u.name as recorded_by_name, p.voided, p.void_reason
      from payments p join bookings b on b.id = p.booking_id join rooms r on r.id = b.room_id
      left join users u on u.id = p.recorded_by
      where (p.received_at at time zone 'Asia/Kolkata')::date between ${from}::date and ${to}::date
      order by p.received_at desc, p.id desc limit 1000`,
    balances("owed"),
    balances("upcoming"),
    balances("refunds"),
  ]);
  const totals = { cash: 0, upi: 0, bank: 0, received: 0, refunded: 0, net: 0 };
  for (const x of payments) {
    if (x.voided) continue;
    const sign = x.kind === "refund" ? -1 : 1;
    totals[x.method as "cash" | "upi" | "bank"] += sign * x.amount_paise;
    if (sign > 0) totals.received += x.amount_paise;
    else totals.refunded += x.amount_paise;
  }
  totals.net = totals.received - totals.refunded;
  return { from, to, payments, totals, owed, upcoming, refunds };
});
