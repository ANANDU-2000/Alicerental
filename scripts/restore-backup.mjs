// Loads an Alico Haven backup file (Settings > Backup) into a freshly migrated, EMPTY database.
//
//   DATABASE_URL=... RESTORE_OWNER_PASSWORD=... node scripts/restore-backup.mjs alico-haven-backup-2026-12-17.json
//
// - Run `npm run db:migrate` against the new database first.
// - Refuses to run if the database already has any staff or bookings, so it can never overwrite real data.
// - Backups hold no passwords. Owner accounts get RESTORE_OWNER_PASSWORD (at least 8 characters);
//   staff accounts can't sign in until the owner sets a new password for them in Staff.
// - Everything happens in one transaction: either the whole backup is restored or nothing changes.
import postgres from "postgres";
import { readFile } from "node:fs/promises";
import { randomBytes, scrypt as scryptCb } from "node:crypto";

const ORDER = ["users", "settings", "files", "rooms", "cleaning_log", "bookings", "payments", "bills", "expenses", "cash_days", "cash_adjustments", "activity"];
const JSON_COLS = new Set(["permissions", "value", "company", "snapshot", "before", "after"]);

const file = process.argv[2];
const ownerPassword = process.env.RESTORE_OWNER_PASSWORD ?? "";
const schema = process.env.DB_SCHEMA || "public";
const url = process.env.DATABASE_URL_UNPOOLED || process.env.POSTGRES_URL_NON_POOLING || process.env.DATABASE_URL || process.env.POSTGRES_URL;

function fail(msg) { console.error(`[restore] ${msg}`); process.exit(1); }
if (!file) fail("Give the backup file: node scripts/restore-backup.mjs <file.json>");
if (!url) fail("Set DATABASE_URL to the NEW, empty database.");
if (ownerPassword.length < 8) fail("Set RESTORE_OWNER_PASSWORD (at least 8 characters) for the owner account.");
if (!/^[a-z_][a-z0-9_]{0,30}$/.test(schema)) fail("DB_SCHEMA must be a simple lowercase name");

const backup = JSON.parse(await readFile(file, "utf8"));
if (backup.app !== "alico-haven" || !backup.tables) fail("This is not an Alico Haven backup file.");

const hash = (pw) => new Promise((res, rej) => {
  const salt = randomBytes(16);
  scryptCb(pw, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) =>
    e ? rej(e) : res(["scrypt", 16384, 8, 1, salt.toString("base64"), k.toString("base64")].join("$")));
});

const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {}, connection: { search_path: schema === "public" ? "public" : `${schema},public` } });
const ownerHash = await hash(ownerPassword);
const counts = {};

try {
  await sql.begin(async (tx) => {
    const [{ n: migrated }] = await tx`select count(*)::int as n from information_schema.tables where table_schema = ${schema} and table_name = 'bookings'`;
    if (!migrated) throw new Error("The database has no Alico Haven tables. Run `npm run db:migrate` against it first.");
    const [{ u }] = await tx`select count(*)::int as u from users`;
    const [{ b }] = await tx`select count(*)::int as b from bookings`;
    if (u || b) throw new Error(`The database is not empty (${u} staff, ${b} bookings). Restore only into a new database.`);

    // The migration seeds default rooms and settings; the backup's own copies replace them.
    await tx`delete from cleaning_log`;
    await tx`delete from rooms`;
    await tx`delete from settings`;

    for (const table of ORDER) {
      const rows = backup.tables[table] ?? [];
      counts[table] = rows.length;
      if (!rows.length) continue;
      for (let i = 0; i < rows.length; i += 200) {
        const chunk = rows.slice(i, i + 200).map((row) => {
          const r = { ...row };
          if (table === "users") r.password_hash = r.role === "owner" ? ownerHash : "!reset-required";
          if (table === "files") { r.data = Buffer.from(r.data_base64 ?? "", "base64"); delete r.data_base64; }
          if (table === "bookings") delete r.stay;
          for (const k of Object.keys(r)) if (JSON_COLS.has(k) && r[k] !== null && r[k] !== undefined) r[k] = tx.json(r[k]);
          return r;
        });
        await tx`insert into ${tx(table)} ${tx(chunk)}`;
      }
    }

    for (const s of backup.sequences ?? []) {
      if (s.last_value == null || !/^[a-z0-9_]+$/.test(s.name)) continue;
      await tx`select setval(${`${schema}.${s.name}`}::regclass, ${s.last_value})`;
    }
  });
  console.log("[restore] Restored:", Object.entries(counts).map(([t, n]) => `${t} ${n}`).join(", "));
  console.log("[restore] Owner accounts use RESTORE_OWNER_PASSWORD. Reset each staff password in Staff before they sign in.");
} catch (err) {
  console.error("[restore] Nothing was changed:", err.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
