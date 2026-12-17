import { db } from "@/lib/db";
import { route, HttpError } from "@/lib/api";
import { isDate } from "@/lib/time";

/** The audit trail with filters. Read-only: the database refuses edits and deletes. */
export const GET = route(async (req) => {
  const p = req.nextUrl.searchParams;
  const from = p.get("from");
  const to = p.get("to");
  const userId = Number(p.get("user") || 0);
  const entity = p.get("entity") ?? "";
  const q = (p.get("q") ?? "").trim().slice(0, 60);
  if ((from && !isDate(from)) || (to && !isDate(to))) throw new HttpError(400, "Choose valid dates");
  const sql = db();
  const conds = [sql`true`];
  if (from) conds.push(sql`(a.at at time zone 'Asia/Kolkata')::date >= ${from}::date`);
  if (to) conds.push(sql`(a.at at time zone 'Asia/Kolkata')::date <= ${to}::date`);
  if (userId) conds.push(sql`a.user_id = ${userId}`);
  if (["booking", "payment", "room", "expense", "bill", "day", "user", "settings", "file", "report"].includes(entity)) conds.push(sql`a.entity = ${entity}`);
  if (q) conds.push(sql`a.detail ilike ${"%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%"}`);
  const where = conds.reduce((a, c) => sql`${a} and ${c}`);
  const items = await sql`
    select a.id, a.at, a.user_id, a.staff_id, a.user_name, a.action, a.entity, a.entity_id, a.booking_id, a.detail, a.before, a.after
    from activity a where ${where} order by a.at desc, a.id desc limit 300`;
  const users = await sql`select id, name, staff_id from users order by name`;
  return { items, users };
}, { perm: ["history", "view"] });
