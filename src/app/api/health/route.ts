import { NextResponse } from "next/server";
import { db, SCHEMA, IS_DEMO } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { EXPECTED_MIGRATIONS } from "@/lib/migrations";

export const dynamic = "force-dynamic";

/**
 * Health check. Anyone gets only "is the database reachable". A signed-in owner also gets the
 * database name, migration state and row counts, so they can confirm production points at the
 * right database. Never returns the host, user or password.
 */
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  const sql = db();
  try {
    await sql`select 1`;
  } catch {
    return NextResponse.json({ ok: false, database: "unreachable" }, { status: 503, headers });
  }
  let user = null;
  try {
    user = await currentUser();
  } catch {
    user = null;
  }
  if (!user || user.role !== "owner") return NextResponse.json({ ok: true, database: "up" }, { headers });

  const [{ name }] = await sql`select current_database() as name`;
  const applied = (await sql`select name from schema_migrations order by name`.catch(() => [])).map((r) => r.name as string);
  const pending = EXPECTED_MIGRATIONS.filter((m) => !applied.includes(m));
  const unknown = applied.filter((m) => !EXPECTED_MIGRATIONS.includes(m));
  const [counts] = await sql`
    select (select count(*) from users)::int as staff,
           (select count(*) from rooms)::int as rooms,
           (select count(*) from bookings)::int as bookings,
           (select count(*) from payments)::int as payments,
           (select count(*) from expenses)::int as expenses`;
  const [prop] = await sql`select value->>'name' as business from settings where key = 'property'`;
  return NextResponse.json(
    {
      ok: pending.length === 0 && unknown.length === 0,
      database: "up",
      databaseName: name,
      schema: SCHEMA,
      demo: IS_DEMO,
      business: prop?.business ?? null,
      migrations: { applied, pending, unknown },
      counts,
    },
    { headers },
  );
}
