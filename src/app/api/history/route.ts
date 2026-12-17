import { db } from "@/lib/db";
import { route, HttpError } from "@/lib/api";
import { listBookings } from "@/lib/bookings";
import { isDate } from "@/lib/time";

const STATUSES = ["confirmed", "checked_in", "checked_out", "cancelled"];

/**
 * Search every booking, including closed and cancelled ones.
 * q matches guest name, phone, booking ID, room number, bill number or payment receipt/reference.
 */
export const GET = route(async (req) => {
  const p = req.nextUrl.searchParams;
  const q = (p.get("q") ?? "").trim().slice(0, 60);
  const from = p.get("from") || null;
  const to = p.get("to") || null;
  const status = p.get("status") || "";
  const roomId = Number(p.get("room") || 0);
  const pay = p.get("pay") || "";
  const staff = Number(p.get("staff") || 0);
  if ((from && !isDate(from)) || (to && !isDate(to))) throw new HttpError(400, "Choose valid dates");
  const sql = db();
  const like = `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const digits = q.replace(/\D/g, "");
  const conds = [sql`true`];
  if (q) {
    conds.push(sql`(b.guest_name ilike ${like} or b.code ilike ${like} or r.number = ${q} or b.company_name ilike ${like}
      ${digits.length >= 4 ? sql`or regexp_replace(coalesce(b.guest_phone, ''), '\\D', '', 'g') like ${"%" + digits + "%"}` : sql``}
      ${/^\d+$/.test(q) ? sql`or b.code = ${"AH" + q}` : sql``}
      or exists (select 1 from bills bl where bl.booking_id = b.id and bl.number ilike ${like})
      or exists (select 1 from payments py where py.booking_id = b.id and (py.receipt_no ilike ${like} or py.reference ilike ${like})))`);
  }
  if (from) conds.push(sql`b.check_out > ${from}::date`);
  if (to) conds.push(sql`b.check_in <= ${to}::date`);
  if (STATUSES.includes(status)) conds.push(sql`b.status = ${status}`);
  if (roomId) conds.push(sql`b.room_id = ${roomId}`);
  if (staff) conds.push(sql`b.created_by = ${staff}`);
  const where = conds.reduce((acc, c) => sql`${acc} and ${c}`);
  let bookings = [...(await listBookings(where, sql`order by x.check_in desc, x.id desc`, 300))];
  if (pay === "due") bookings = bookings.filter((b) => (b.status === "cancelled" ? b.cancel_charge_paise : b.total_paise) - b.paid_paise > 0);
  else if (pay === "paid") bookings = bookings.filter((b) => (b.status === "cancelled" ? b.cancel_charge_paise : b.total_paise) - b.paid_paise === 0);
  else if (pay === "refund") bookings = bookings.filter((b) => (b.status === "cancelled" ? b.cancel_charge_paise : b.total_paise) - b.paid_paise < 0);
  return { bookings };
}, { perm: ["bookings", "view"] });
