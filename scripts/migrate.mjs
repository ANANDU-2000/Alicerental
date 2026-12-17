// Applies SQL files in /migrations once each, in order, inside a transaction.
// Runs before `next build`. Without DATABASE_URL it skips (local UI work only).
import postgres from "postgres";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
  console.warn("[migrate] DATABASE_URL is not set; skipping migrations.");
  process.exit(0);
}

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const sql = postgres(url, {
  max: 1,
  prepare: false,
  onnotice: () => {},
  connection: { search_path: schema === "public" ? "public" : `${schema},public` },
});

try {
  if (schema !== "public") await sql.unsafe(`create schema if not exists ${schema}`);
  await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
  // Serialise concurrent builds.
  await sql`select pg_advisory_lock(727001)`;
  const done = new Set((await sql`select name from schema_migrations`).map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    if (done.has(file)) continue;
    const body = await readFile(path.join(dir, file), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`insert into schema_migrations (name) values (${file})`;
    });
    console.log(`[migrate] applied ${file}`);
  }
  console.log(`[migrate] database is up to date (schema ${schema})`);
} catch (err) {
  console.error("[migrate] failed:", err.message);
  if (/already exists/.test(err.message)) {
    console.error("[migrate] This database already has tables from something else. Nothing was changed. Use an empty database for Alico Haven.");
  }
  process.exitCode = 1;
} finally {
  await sql`select pg_advisory_unlock(727001)`.catch(() => {});
  await sql.end();
}
