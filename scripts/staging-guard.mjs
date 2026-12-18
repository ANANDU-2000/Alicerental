// Staging only: refuses to start if DATABASE_URL looks like the live Alico Haven database.
// The live app keeps its tables in the "public" schema; staging keeps its own in DB_SCHEMA
// (demo). A staging database must have no Alico Haven tables in "public".
import postgres from "postgres";

const schema = process.env.DB_SCHEMA || "public";
if (schema === "public") {
  console.error("[staging-guard] DB_SCHEMA must be set (for example demo) on the staging copy.");
  process.exit(1);
}
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
try {
  const [{ live }] = await sql`
    select exists (select 1 from information_schema.tables
                   where table_schema = 'public' and table_name in ('schema_migrations', 'bookings', 'payments')) as live`;
  const [{ db }] = await sql`select current_database() as db`;
  if (live) {
    console.error(`[staging-guard] Database "${db}" has Alico Haven tables in its public schema, so it may be the live database. Staging will not start. Use a separate, empty staging database.`);
    process.exitCode = 1;
  } else {
    console.log(`[staging-guard] database "${db}" has no live Alico Haven data; staging uses schema ${schema}.`);
  }
} catch (err) {
  console.error("[staging-guard] could not check the database:", err.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
