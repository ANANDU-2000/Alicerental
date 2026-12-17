import { db } from "@/lib/db";
import { route, HttpError } from "@/lib/api";
import { listBookings } from "@/lib/bookings";
import { isDate } from "@/lib/time";

const STATUSES = ["confirmed", "checked_in", "checked_out", "cancelled"];

/**
 * Search every booking, including closed and cancelled ones.
 * q matches guest name, phone, booking code or room number. from/to match stays overlapping those dates.
 */
export const GET = route(async (req) => {
  const p = req.nextUrl.searchParams;
  const q = (p.get("q") ?? "").trim().slice(0, 60);
  const from = p.get("from") || null;
  const to = p.get("to") || null;
  const status = p.get("status") || "";
  if ((from && !isDate(from)) || (to && !isDate(to))) throw new HttpError(400, "Choose valid dates");
  const sql = db();
  const like = `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const digits = q.replace(/\D/g, "");
  const conds = [sql`true`];
  if (q) {
    conds.push(sql`(b.guest_name ilike ${like} or b.code ilike ${like} or r.number ilike ${q}
      ${digits.length >= 4 ? sql`or regexp_replace(coalesce(b.guest_phone, ''), '\\D', '', 'g') like ${"%" + digits + "%"}` : sql``}
      ${/^\d+$/.test(q) ? sql`or b.code = ${"AH" + q}` : sql``})`);
  }
  if (from) conds.push(sql`b.check_out > ${from}::date`);
  if (to) conds.push(sql`b.check_in <= ${to}::date`);
  if (STATUSES.includes(status)) conds.push(sql`b.status = ${status}`);
  const where = conds.reduce((acc, c, i) => (i === 0 ? c : sql`${acc} and ${c}`));
  const bookings = await listBookings(where, sql`order by x.check_in desc, x.id desc`, 300);
  return { bookings };
});
