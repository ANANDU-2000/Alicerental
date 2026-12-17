import { db } from "@/lib/db";
import { route, HttpError } from "@/lib/api";
import { balances } from "@/lib/bookings";
import { isDate, todayIST, daysBetween } from "@/lib/time";

const METHODS = ["cash", "upi", "bank", "other"];
const STATUSES = ["received", "pending", "not_received", "voided"];

/** Payments between from and to (India dates, inclusive), plus unsettled balances. */
export const GET = route(async (req) => {
  const p = req.nextUrl.searchParams;
  const today = todayIST();
  const from = p.get("from") || today;
  const to = p.get("to") || today;
  const method = p.get("method") ?? "";
  const status = p.get("status") ?? "";
  const q = (p.get("q") ?? "").trim().slice(0, 60);
  if (!isDate(from) || !isDate(to) || to < from) throw new HttpError(400, "Choose valid dates");
  if (daysBetween(from, to) > 400) throw new HttpError(400, "Choose a range of at most 400 days");
  const sql = db();
  const like = `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const conds = [sql`(p.received_at at time zone 'Asia/Kolkata')::date between ${from}::date and ${to}::date`];
  if (METHODS.includes(method)) conds.push(sql`p.method = ${method}`);
  if (status === "voided") conds.push(sql`p.voided`);
  else if (STATUSES.includes(status)) conds.push(sql`p.status = ${status} and not p.voided`);
  if (q) conds.push(sql`(p.receipt_no ilike ${like} or p.reference ilike ${like} or b.code ilike ${like} or b.guest_name ilike ${like})`);
  const where = conds.reduce((acc, c) => sql`${acc} and ${c}`);
  const [payments, owed, upcoming, refunds, pending] = await Promise.all([
    sql<{ id: number; receipt_no: string; booking_id: number; code: string; guest_name: string; room_number: string; kind: string; method: string; amount_paise: number; status: string; reference: string | null; received_at: Date; recorded_by_name: string | null; staff_id: string | null; voided: boolean }[]>`
      select p.id, p.receipt_no, p.booking_id, b.code, b.guest_name, r.number as room_number, p.kind, p.method, p.amount_paise,
             p.status, p.reference, p.received_at, u.name as recorded_by_name, u.staff_id, p.voided
      from payments p join bookings b on b.id = p.booking_id join rooms r on r.id = b.room_id
      left join users u on u.id = p.recorded_by
      where ${where}
      order by p.received_at desc, p.id desc limit 1000`,
    balances("owed"),
    balances("upcoming"),
    balances("refunds"),
    sql<{ id: number; receipt_no: string; booking_id: number; code: string; guest_name: string; amount_paise: number; method: string; received_at: Date; reference: string | null }[]>`
      select p.id, p.receipt_no, p.booking_id, b.code, b.guest_name, p.amount_paise, p.method, p.received_at, p.reference
      from payments p join bookings b on b.id = p.booking_id where p.status = 'pending' and not p.voided order by p.received_at`,
  ]);
  const totals = { cash: 0, upi: 0, bank: 0, other: 0, received: 0, refunded: 0, net: 0 };
  for (const x of payments) {
    if (x.voided || x.status !== "received") continue;
    const sign = x.kind === "refund" ? -1 : 1;
    totals[x.method as "cash" | "upi" | "bank" | "other"] += sign * x.amount_paise;
    if (sign > 0) totals.received += x.amount_paise;
    else totals.refunded += x.amount_paise;
  }
  totals.net = totals.received - totals.refunded;
  return { from, to, payments, totals, owed, upcoming, refunds, pending };
}, { perm: ["payments", "view"] });
