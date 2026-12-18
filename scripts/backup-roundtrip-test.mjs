// Downloads a backup as the owner, restores it into a second EMPTY database, and compares every table.
//   BASE_URL=... DATABASE_URL=<source> RESTORE_DATABASE_URL=<empty, migrated> OWNER_PASSWORD=... node scripts/backup-roundtrip-test.mjs
import postgres from "postgres";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const origin = new URL(BASE).origin;
const login = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ username: "owner", password: process.env.OWNER_PASSWORD }) });
assert.equal(login.status, 200);
const cookie = login.headers.get("set-cookie").split(";")[0];
const res = await fetch(BASE + "/api/backup", { headers: { cookie, origin } });
assert.equal(res.status, 200);
const text = await res.text();
assert.ok(!/scrypt|password_hash/i.test(text), "backup must not contain password hashes");
const file = join(mkdtempSync(join(tmpdir(), "ahbk-")), "backup.json");
writeFileSync(file, text);

execFileSync("node", ["scripts/restore-backup.mjs", file], { env: { ...process.env, DATABASE_URL: process.env.RESTORE_DATABASE_URL, DATABASE_URL_UNPOOLED: "", RESTORE_OWNER_PASSWORD: "restored-owner-1" }, stdio: "inherit" });

const src = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
const dst = postgres(process.env.RESTORE_DATABASE_URL, { max: 1, onnotice: () => {} });
const tables = ["users", "rooms", "bookings", "payments", "bills", "expenses", "cash_days", "cash_adjustments", "activity", "cleaning_log"];
for (const t of tables) {
  // The download itself is logged after the backup was taken, so it is not in the file.
  const skip = t === "activity" ? "backup.downloaded" : "";
  const [a] = t === "activity" ? await src`select count(*)::int n from activity where action <> ${skip}` : await src`select count(*)::int n from ${src(t)}`;
  const [b] = t === "activity" ? await dst`select count(*)::int n from activity where action <> ${skip}` : await dst`select count(*)::int n from ${dst(t)}`;
  assert.equal(b.n, a.n, `${t}: ${a.n} in source, ${b.n} restored`);
  console.log(`  ✓ ${t}: ${a.n} rows`);
}
const money = (s) => s`select coalesce(sum(total_paise),0)::bigint t, (select coalesce(sum(amount_paise),0)::bigint from payments) p from bookings`;
const [m1] = await money(src); const [m2] = await money(dst);
assert.deepEqual(m2, m1);
console.log(`  ✓ booking totals and payment totals match`);
// The restored database still enforces the overlap rule.
const [b] = await dst`select room_id, check_in, check_out from bookings where status in ('confirmed', 'checked_in') limit 1`;
await assert.rejects(dst`insert into bookings (room_id, ac, guest_name, check_in, check_out, billing_mode, rate_paise, units, room_charge_paise, total_paise) values (${b.room_id}, true, 'Overlap', ${b.check_in}, ${b.check_out}, 'nights', 1, 1, 1, 1)`);
console.log("  ✓ restored database still refuses an overlapping booking");
await src.end(); await dst.end();
