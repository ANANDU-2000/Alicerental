import { db } from "@/lib/db";
import { route, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { isDate, daysBetween } from "@/lib/time";

function csv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
    // Stop spreadsheet apps from running a cell as a formula.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\r\n");
}

/** CSV download of payments, expenses or bookings for a date range. Amounts in rupees. */
export const GET = route(async (req, { user }) => {
  const p = req.nextUrl.searchParams;
  const type = p.get("type");
  const from = p.get("from");
  const to = p.get("to");
  if (!isDate(from) || !isDate(to) || to < from || daysBetween(from, to) > 400) throw new HttpError(400, "Choose a valid date range (at most 400 days)");
  const sql = db();
  let rows: Record<string, unknown>[];
  if (type === "payments") {
    rows = await sql`
      select p.receipt_no, b.code as booking, b.guest_name as guest, r.number as room, p.kind, p.method,
             round(p.amount_paise / 100.0, 2) as amount_rupees, p.status, p.voided, p.reference,
             to_char(p.received_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') as received_at_ist, u.staff_id as staff
      from payments p join bookings b on b.id = p.booking_id join rooms r on r.id = b.room_id left join users u on u.id = p.recorded_by
      where (p.received_at at time zone 'Asia/Kolkata')::date between ${from}::date and ${to}::date order by p.received_at`;
  } else if (type === "expenses") {
    rows = await sql`
      select e.id, e.spent_on as date, e.title, e.category, e.method, round(e.amount_paise / 100.0, 2) as amount_rupees, e.notes,
             e.deleted_at is not null as deleted, u.staff_id as staff
      from expenses e left join users u on u.id = e.created_by where e.spent_on between ${from}::date and ${to}::date order by e.spent_on, e.id`;
  } else if (type === "bookings") {
    rows = await sql`
      select b.code, b.guest_name as guest, b.guest_phone as phone, r.number as room, case when b.ac then 'AC' else 'Non-AC' end as type,
             b.check_in, b.check_out, b.status, b.adults, b.children, b.extra_beds, b.units,
             round(b.total_paise / 100.0, 2) as total_rupees, round(b.cancel_charge_paise / 100.0, 2) as cancel_charge_rupees, b.company_name as company
      from bookings b join rooms r on r.id = b.room_id where b.stay && daterange(${from}::date, ${to}::date, '[]') order by b.check_in`;
  } else throw new HttpError(400, "Unknown export");
  await audit(sql, user, { action: "report.exported", entity: "report", entityId: type, detail: `Exported ${type} ${from} to ${to}` });
  return new Response("\uFEFF" + csv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="alico-haven-${type}-${from}-to-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}, { perm: ["reports", "view"] });
