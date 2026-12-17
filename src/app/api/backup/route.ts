import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { audit } from "@/lib/audit";
import { todayIST } from "@/lib/time";

/** Tables in the order they can be restored (parents before children). */
const BACKUP_TABLES = ["users", "settings", "files", "rooms", "cleaning_log", "bookings", "payments", "bills", "expenses", "cash_days", "cash_adjustments", "activity"] as const;

/**
 * Owner downloads a full copy of the business data, including uploaded images.
 * Passwords and sign-in sessions are left out; restored staff must have their passwords reset.
 * scripts/restore-backup.mjs loads this file into an empty database.
 */
export const GET = route(async (_req, { user }) => {
  const sql = db();
  const data: Record<string, readonly unknown[]> = {};
  for (const t of BACKUP_TABLES) {
    if (t === "users") data[t] = await sql`select id, staff_id, username, name, phone, role, permissions, active, version, created_at, updated_at from users order by id`;
    else if (t === "files") data[t] = await sql`select id, kind, ref_id, mime, size, encode(data, 'base64') as data_base64, created_by, created_at, deleted_at from files order by created_at`;
    else if (t === "bookings") data[t] = await sql`select * from bookings order by id`.then((rows) => rows.map(({ stay: _s, ...r }) => r));
    else if (t === "settings") data[t] = await sql`select * from settings order by key`;
    else if (t === "cash_days") data[t] = await sql`select * from cash_days order by day`;
    else data[t] = await sql`select * from ${sql(t)} order by id`;
  }
  const sequences = await sql`select sequencename as name, last_value from pg_sequences where schemaname = current_schema()`;
  await audit(sql, user, { action: "backup.downloaded", entity: "backup", detail: "Backup downloaded" });
  const out = { app: "alico-haven", version: 2, exportedAt: new Date().toISOString(), note: "Amounts are in paise (1 rupee = 100 paise). Passwords are not included.", sequences, tables: data };
  return new NextResponse(JSON.stringify(out), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="alico-haven-backup-${todayIST()}.json"`,
      "Cache-Control": "no-store",
    },
  });
}, { role: "owner" });
