// Database migrations for Alico Haven, run by hand, never during a Vercel build.
//
//   npm run db:status                              read-only: which migrations are applied / pending
//   MIGRATE_CONFIRM=<db name> npm run db:migrate   apply pending migrations, then verify
//
// For the live (production) database, take a Neon branch or an app backup first, run
// db:status and read the plan, then run db:migrate with MIGRATE_CONFIRM set to the
// database name that db:status printed. See README "Changing the live database".
//
// The staging container and local test copies run `node scripts/migrate.mjs --apply --yes`
// at start-up, because they own a private throwaway database.
import postgres from "postgres";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = new Set(process.argv.slice(2));
const mode = args.has("--apply") ? "apply" : "status";
const skipConfirm = args.has("--yes");

const schema = process.env.DB_SCHEMA || "public";
if (!/^[a-z_][a-z0-9_]{0,30}$/.test(schema)) {
  console.error("[migrate] DB_SCHEMA must be a simple lowercase name");
  process.exit(1);
}
// Migrations use the direct (unpooled) connection when there is one: the advisory lock and
// search_path need a real session, which a pooler doesn't guarantee.
const url =
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL;
if (!url) {
  console.error("[migrate] DATABASE_URL is not set. Nothing to check.");
  process.exit(1);
}

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const sql = postgres(url, {
  max: 1,
  prepare: false,
  onnotice: () => {},
  connection: { search_path: schema === "public" ? "public" : `${schema},public` },
});

async function readState() {
  const [{ db }] = await sql`select current_database() as db`;
  const [{ has }] = await sql`
    select exists (select 1 from information_schema.tables
                   where table_schema = ${schema} and table_name = 'schema_migrations') as has`;
  const applied = has ? await sql`select name, applied_at from schema_migrations order by name` : [];
  const [{ n }] = await sql`
    select count(*)::int as n from information_schema.tables
    where table_schema = ${schema} and table_type = 'BASE TABLE' and table_name <> 'schema_migrations'`;
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const done = new Set(applied.map((r) => r.name));
  const unknown = applied.filter((r) => !files.includes(r.name)).map((r) => r.name);
  return { db, applied, files, pending: files.filter((f) => !done.has(f)), tables: n, hasLedger: has, unknown };
}

function printState(s) {
  console.log(`[migrate] database: ${s.db}   schema: ${schema}   app tables: ${s.tables}`);
  for (const r of s.applied) console.log(`  applied  ${r.name}  (${new Date(r.applied_at).toISOString()})`);
  for (const f of s.pending) console.log(`  PENDING  ${f}`);
  for (const f of s.unknown) console.log(`  UNKNOWN  ${f}  (applied in the database, missing from this code)`);
  if (!s.hasLedger && s.tables > 0) {
    console.log("[migrate] WARNING: this database has tables but no Alico Haven migration record.");
    console.log("[migrate] It may belong to another app. Do not apply migrations here.");
  }
  if (s.pending.length === 0) console.log("[migrate] up to date, nothing to apply.");
}

let locked = false;
try {
  if (mode === "status") {
    printState(await readState());
    console.log("[migrate] status only, nothing was changed.");
  } else {
    const before = await readState();
    printState(before);
    if (!before.hasLedger && before.tables > 0) {
      throw new Error("refusing to apply: the database already has tables from something else");
    }
    if (before.unknown.length) {
      throw new Error("refusing to apply: the database has migrations this code doesn't know about");
    }
    if (before.pending.length && !skipConfirm && process.env.MIGRATE_CONFIRM !== before.db) {
      console.error(`[migrate] Nothing was changed. To apply, take a backup first, then run again with MIGRATE_CONFIRM=${before.db}`);
      process.exitCode = 2;
    } else if (before.pending.length) {
      if (schema !== "public") await sql.unsafe(`create schema if not exists ${schema}`);
      await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
      await sql`select pg_advisory_lock(727001)`; // one migrator at a time
      locked = true;
      const done = new Set((await sql`select name from schema_migrations`).map((r) => r.name));
      for (const file of before.files) {
        if (done.has(file)) continue;
        const body = await readFile(path.join(dir, file), "utf8");
        await sql.begin(async (tx) => {
          await tx.unsafe(body);
          await tx`insert into schema_migrations (name) values (${file})`;
        });
        console.log(`[migrate] applied ${file}`);
      }
      const after = await readState();
      if (after.pending.length) throw new Error(`verification failed: still pending ${after.pending.join(", ")}`);
      console.log(`[migrate] verified: ${after.applied.length} migrations applied, ${after.tables} app tables.`);
    }
  }
} catch (err) {
  console.error("[migrate] failed:", err.message);
  if (/already exists/.test(err.message)) {
    console.error("[migrate] This database already has tables from something else. Nothing was changed. Use an empty database for Alico Haven.");
  }
  process.exitCode = 1;
} finally {
  if (locked) await sql`select pg_advisory_unlock(727001)`.catch(() => {});
  await sql.end();
}
