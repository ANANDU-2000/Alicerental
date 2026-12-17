import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { todayIST } from "@/lib/time";

/** Owner downloads a full JSON copy of the business data (no passwords or sessions). */
export const GET = route(async (_req, { user }) => {
  const sql = db();
  const [rooms, bookings, payments, settings, users, activity] = await Promise.all([
    sql`select * from rooms order by id`,
    sql`select id, code, room_id, guest_name, guest_phone, guest_address, guest_count, id_proof, notes, check_in, check_out,
               check_in_time, check_out_time, status, billing_mode, rate_paise, units, room_charge_paise, extra_paise, extra_note,
               discount_paise, cancel_charge_paise, total_paise, actual_check_in_at, actual_check_out_at, cancelled_at,
               cancel_reason, created_by, updated_by, created_at, updated_at from bookings order by id`,
    sql`select id, booking_id, kind, method, amount_paise, reference, note, received_at, recorded_by, voided, void_reason, voided_by, voided_at from payments order by id`,
    sql`select key, value, updated_at from settings`,
    sql`select id, username, name, role, active, created_at from users order by id`,
    sql`select id, at, user_id, action, booking_id, detail from activity order by id`,
  ]);
  await sql`insert into activity (user_id, action, detail) values (${user.id}, 'backup.downloaded', 'Backup downloaded')`;
  const data = { app: "alico-haven", version: 1, exportedAt: new Date().toISOString(), note: "Amounts are in paise (1 rupee = 100 paise).", rooms, bookings, payments, settings, users, activity };
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="alico-haven-backup-${todayIST()}.json"`,
      "Cache-Control": "no-store",
    },
  });
}, { role: "owner" });
