// End-to-end test of the installed Windows app, run on a real Windows machine (GitHub Actions).
//
// It starts the Alico Haven server on this machine against a throwaway Postgres database, points
// the installed app at it, and drives the app's window through WebDriver (tauri-driver +
// Microsoft Edge WebDriver). "Going offline" means stopping the server, so the app can't reach it;
// Wi-Fi itself is not switched off on a CI machine.
//
// Every check writes PASS or FAIL to e2e-report.md with what was seen. Screenshots go to OUT.
//
//   APP=<path to installed alico-haven.exe> DATABASE_URL=... SETUP_TOKEN=... OUT=out node desktop/tests/e2e.mjs

import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

const APP = process.env.APP;
const OUT = process.env.OUT ?? "out";
const PORT = 3000;
const BASE = `http://localhost:${PORT}`;
const WD = "http://127.0.0.1:4444";
const TOKEN = process.env.SETUP_TOKEN;
const OWNER = { username: "owner", password: "owner-pass-1" };
const STAFF = { username: "reena", password: "staff-pass-1" };
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
mkdirSync(OUT, { recursive: true });
const REPORT = join(OUT, "e2e-report.md");
writeFileSync(REPORT, `# Windows app end-to-end test\n\nRun: ${new Date().toISOString()} on ${process.env.RUNNER_OS ?? process.platform} (${process.env.ImageOS ?? ""})\n\n| # | Test | Result | What was seen |\n|---|---|---|---|\n`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const add = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
let failures = 0;
function result(n, name, ok, seen) {
  if (!ok) failures++;
  const line = `| ${n} | ${name} | ${ok ? "PASS" : "FAIL"} | ${String(seen).replace(/\|/g, "/").replace(/\n/g, " ").slice(0, 300)} |\n`;
  appendFileSync(REPORT, line);
  console.log(`${ok ? "PASS" : "FAIL"} ${n} ${name}: ${seen}`);
}
async function check(n, name, fn) {
  try {
    const seen = await fn();
    result(n, name, true, seen ?? "ok");
    return true;
  } catch (e) {
    result(n, name, false, e.message);
    await shot(`fail-${n}`).catch(() => {});
    return false;
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
async function until(fn, ms, what) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = e; }
    await sleep(700);
  }
  throw new Error(`Timed out waiting for ${what}${last ? ` (${last.message})` : ""}`);
}

/* ---------- Server on this machine ---------- */
let server = null;
function startServer() {
  server = spawn("npx", ["next", "start", "-p", String(PORT)], { shell: true, stdio: ["ignore", "pipe", "pipe"], env: process.env });
  server.stdout.on("data", (d) => appendFileSync(join(OUT, "server.log"), d));
  server.stderr.on("data", (d) => appendFileSync(join(OUT, "server.log"), d));
  return until(async () => (await fetch(`${BASE}/api/health`)).ok, 90_000, "the server to start");
}
async function stopServer() {
  if (!server) return;
  try { execFileSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
  server = null;
  await until(async () => { try { await fetch(`${BASE}/api/health`); return false; } catch { return true; } }, 30_000, "the server to stop");
}

/* ---------- Plain HTTP client: "the cloud app on another device" ---------- */
function client() {
  let cookie = "";
  return async (method, path, body) => {
    const res = await fetch(BASE + path, { method, headers: { origin: BASE, cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const type = res.headers.get("content-type") ?? "";
    return { status: res.status, data: type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer()), type };
  };
}

/* ---------- WebDriver ---------- */
let sid = null;
async function wd(method, path, body) {
  const r = await fetch(WD + path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.value?.error) throw new Error(`${method} ${path}: ${JSON.stringify(j.value ?? j).slice(0, 300)}`);
  return j.value;
}
const ELEM = "element-6066-11e4-a4ce-5c47ed6e20b3";
async function openApp() {
  const v = await wd("POST", "/session", { capabilities: { alwaysMatch: { "tauri:options": { application: APP } } } });
  sid = v.sessionId;
}
async function closeApp() {
  if (sid) await wd("DELETE", `/session/${sid}`).catch(() => {});
  sid = null;
  await sleep(4000);
}
const url = () => wd("GET", `/session/${sid}/url`);
const go = (u) => wd("POST", `/session/${sid}/url`, { url: u });
const js = (script, ...args) => wd("POST", `/session/${sid}/execute/sync`, { script, args });
const jsAsync = (body, ...args) => wd("POST", `/session/${sid}/execute/async`, { script: `const done = arguments[arguments.length - 1]; (async () => { ${body} })().then(done, (e) => done({ __error: String(e) }));`, args });
const text = () => js("return document.body ? document.body.innerText : ''");
async function find(using, value) { return (await wd("POST", `/session/${sid}/element`, { using, value }))[ELEM]; }
const css = (s) => find("css selector", s);
const button = (label) => find("xpath", `//button[not(@disabled) and normalize-space(.)=${JSON.stringify(label)}]`);
const click = async (el) => wd("POST", `/session/${sid}/element/${el}/click`, {});
async function type(el, value) { await wd("POST", `/session/${sid}/element/${el}/clear`, {}).catch(() => {}); await wd("POST", `/session/${sid}/element/${el}/value`, { text: value }); }
async function shot(name) {
  if (!sid) return;
  const b64 = await wd("GET", `/session/${sid}/screenshot`);
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(b64, "base64"));
}
async function invoke(cmd, args = {}) {
  const r = await jsAsync(`return await window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)});`);
  if (r && r.__error) throw new Error(`${cmd}: ${r.__error}`);
  return r;
}
const drafts = () => invoke("store_all", { store: "drafts" });

/* ---------- Run ---------- */
const owner = client();
const staff = client();
let rooms, booking, expenseDraft, paymentDraft;

await startServer();
await check("0", "Test server and accounts ready", async () => {
  assert((await owner("POST", "/api/setup", { setupToken: TOKEN, name: "Owner", username: OWNER.username, password: OWNER.password })).status === 200, "owner setup failed");
  assert((await owner("POST", "/api/auth/login", OWNER)).status === 200, "owner login failed");
  const s = await owner("POST", "/api/users", { name: "Reena", username: STAFF.username, password: STAFF.password, role: "staff", permissions: { dashboard: ["view"], rooms: ["view"], bookings: ["view", "create", "edit"], payments: ["view", "create", "edit"], bills: ["view", "create"], expenses: ["view", "create"] } });
  assert(s.status === 200, `staff create ${s.status}`);
  assert((await staff("POST", "/api/auth/login", STAFF)).status === 200, "staff login failed");
  rooms = (await owner("GET", "/api/rooms")).data.rooms;
  return `owner + staff Reena created, ${rooms.length} rooms`;
});

await check("2", "Launch the installed app and sign in", async () => {
  await openApp();
  await until(async () => (await url()).startsWith(BASE), 60_000, "the app to open the server");
  await until(async () => (await url()).includes("/login"), 30_000, "the sign-in page");
  await shot("02a-sign-in");
  assert(await js("return !!window.__TAURI_INTERNALS__"), "the Windows app bridge is missing on the page");
  await type(await css("#username"), OWNER.username);
  await type(await css("#password"), OWNER.password);
  await click(await css("button[type=submit]"));
  await until(async () => !(await url()).includes("/login"), 30_000, "sign-in to finish");
  await until(async () => /Online|Today|Rooms/.test(await text()), 30_000, "the home screen");
  // Let the service worker save the main screens for offline use.
  await jsAsync("await navigator.serviceWorker.ready; return true;");
  await sleep(15_000);
  await shot("02b-signed-in");
  return `signed in at ${await url()}`;
});

await check("3", "Create a booking online", async () => {
  const r = await jsAsync(`const res = await fetch("/api/bookings", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin",
      body: JSON.stringify({ clientRef: crypto.randomUUID(), roomId: ${rooms[0].id}, ac: true, adults: 2, checkIn: "${today}", checkOut: "${add(today, 2)}", guestName: "Desktop Online Guest" }) });
    return { status: res.status, body: await res.json() };`);
  assert(r.status === 200, `booking refused: ${JSON.stringify(r)}`);
  booking = r.body;
  await go(`${BASE}/bookings/${booking.id}`);
  await until(async () => (await text()).includes("Desktop Online Guest"), 30_000, "the booking page");
  await sleep(3000);
  await shot("03-booking-online");
  const row = await sql`select code, status from bookings where id = ${booking.id}`;
  return `booking ${row[0].code} (${row[0].status}) saved on the server, made from the app window`;
});

await check("4", "Lose the connection (server stopped)", async () => {
  await stopServer();
  await go(`${BASE}/expenses`);
  await until(async () => /Offline/.test(await text()), 45_000, "the offline indicator");
  await shot("04-offline-indicator");
  return "the app shows Offline and keeps the saved Expenses screen open";
});

await check("5", "Add an expense while offline", async () => {
  await click(await button("Add expense"));
  await type(await css("#ex-title"), "Gas cylinder (offline test)");
  await type(await css("#ex-amt"), "850");
  await click(await until(() => button("Save on this device"), 10_000, "the Save on this device button"));
  const d = await until(async () => (await drafts()).find((x) => x.kind === "expense"), 15_000, "the expense in the local database");
  expenseDraft = d;
  await shot("05-offline-expense");
  return `saved in the encrypted local database: ${d.payload.title}, ₹${d.payload.amountPaise / 100}, status ${d.status}`;
});

await check("6", "Record a UPI payment while offline (pending sync)", async () => {
  await go(`${BASE}/bookings/${booking.id}`);
  await until(async () => (await text()).includes("Desktop Online Guest"), 30_000, "the saved booking page");
  await click(await until(() => button("Record payment"), 15_000, "the Record payment button"));
  await type(await css("#pay-amt"), "500");
  await click(await until(() => button("UPI"), 5000, "the UPI option"));
  await click(await until(() => button("Save as waiting"), 5000, "Save as waiting"));
  const d = await until(async () => (await drafts()).find((x) => x.kind === "payment"), 15_000, "the payment in the local database");
  paymentDraft = d;
  assert(d.payload.verified === false, "an offline UPI payment must not be verified");
  await shot("06-offline-payment");
  return `queued: ₹${d.payload.amountPaise / 100} ${d.payload.method}, verified=${d.payload.verified}, status ${d.status}`;
});

await check("7", "Close and reopen the app while offline", async () => {
  await closeApp();
  await openApp();
  await until(async () => (await url()).startsWith(BASE), 60_000, "the saved copy to open");
  await until(async () => /Offline|Today|Rooms/.test(await text()), 45_000, "the app screen");
  await sleep(3000);
  const ds = await drafts();
  await shot("07-reopened-offline");
  assert(ds.length === 2, `expected 2 items waiting, found ${ds.length}`);
  return `opened from the saved copy without the server; ${ds.length} items still waiting in the local database`;
});

await check("8", "Reconnect and sync on its own", async () => {
  await startServer();
  await until(async () => (await drafts()).length === 0, 120_000, "the queue to empty");
  await sleep(2000);
  await shot("08-synced");
  return "both items left the queue after the server came back (no button pressed)";
});

await check("9", "Synced records are correct on the server", async () => {
  const [e] = await sql`select title, amount_paise from expenses where client_ref = ${expenseDraft.id}`;
  assert(e && e.amount_paise === 85000, "expense missing or wrong");
  const [p] = await sql`select status, method, amount_paise, verified_by, receipt_no from payments where client_ref = ${paymentDraft.id}`;
  assert(p, "payment missing");
  assert(p.status === "pending" && p.verified_by === null, `payment should wait for verification, is ${p.status}`);
  return `expense ₹${e.amount_paise / 100}; payment ${p.receipt_no} ₹${p.amount_paise / 100} ${p.method} status ${p.status} (not verified)`;
});

await check("10", "Same records seen from the cloud app by another staff member", async () => {
  const ex = await staff("GET", "/api/expenses");
  assert(JSON.stringify(ex.data).includes("Gas cylinder (offline test)"), "Reena can't see the expense");
  const b = await staff("GET", `/api/bookings/${booking.id}`);
  assert(b.status === 200 && JSON.stringify(b.data).includes("50000"), "Reena can't see the payment");
  await go(`${BASE}/bookings/${booking.id}`);
  await until(async () => /waiting|verif/i.test(await text()), 30_000, "the payment on the desktop booking page");
  await shot("10-desktop-sees-payment");
  return "Reena (separate sign-in) sees the expense and the payment; the desktop page shows the payment waiting for verification";
});

await check("14a", "Room taken by another staff member while this computer was offline", async () => {
  const r2 = rooms[1].id;
  const theirs = await staff("POST", "/api/bookings", { clientRef: crypto.randomUUID(), roomId: r2, ac: true, adults: 2, checkIn: add(today, 5), checkOut: add(today, 6), guestName: "Booked by Reena" });
  assert(theirs.status === 200, "Reena's booking failed");
  const id = crypto.randomUUID();
  // A booking draft exactly as the booking form saves it offline.
  await invoke("store_set", { store: "drafts", key: id, value: { id, savedAt: Date.now(), status: "pending", payload: { roomId: r2, roomNumber: rooms[1].number, ac: true, adults: 2, children: 0, extraBeds: 0, checkIn: add(today, 5), checkOut: add(today, 6), guestName: "Desktop Offline Guest", source: "reservation" } } });
  await js("window.dispatchEvent(new Event('ah:drafts'))");
  const d = await until(async () => (await drafts()).find((x) => x.id === id && x.status !== "pending"), 60_000, "the draft to be checked by the server");
  const n = await sql`select count(*)::int n from bookings where room_id = ${r2} and check_in = ${add(today, 5)} and status <> 'cancelled'`;
  assert(d.status === "conflict", `draft status ${d.status}`);
  assert(n[0].n === 1, `${n[0].n} bookings for that room and night`);
  await shot("14a-conflict");
  return `draft kept as "${d.status}" (${d.error}); server still has 1 booking (Reena's), nothing overwritten`;
});

await check("14b", "Same offline payment sent twice is saved once", async () => {
  await invoke("store_set", { store: "drafts", key: paymentDraft.id, value: { ...paymentDraft, status: "pending" } });
  await js("window.dispatchEvent(new Event('ah:drafts'))");
  await until(async () => !(await drafts()).some((x) => x.id === paymentDraft.id), 60_000, "the resend");
  const [{ n }] = await sql`select count(*)::int n from payments where client_ref = ${paymentDraft.id}`;
  assert(n === 1, `${n} payments with that reference`);
  return "resent with the same reference; still 1 payment on the server";
});

await check("14c", "Two staff collect the same balance at the same moment", async () => {
  const b = await owner("GET", `/api/bookings/${booking.id}`);
  const s = JSON.stringify(b.data);
  const due = (b.data.summary?.balance ?? 0) - (b.data.summary?.pending ?? 0);
  assert(due > 0, `nothing due (${s.slice(0, 200)})`);
  const body = (ref) => ({ clientRef: ref, kind: "partial", method: "cash", amountPaise: due, reference: null, note: null, verified: true });
  const [a, c] = await Promise.all([owner("POST", `/api/bookings/${booking.id}/payments`, body(crypto.randomUUID())), staff("POST", `/api/bookings/${booking.id}/payments`, body(crypto.randomUUID()))]);
  const ok = [a, c].filter((x) => x.status === 200).length;
  assert(ok === 1, `statuses ${a.status} and ${c.status}`);
  return `owner ${a.status}, Reena ${c.status}: only one collection of ₹${due / 100} accepted`;
});

await check("11", "80 mm bill: print preview in the app and PDF", async () => {
  await go(`${BASE}/print/${booking.id}?type=bill&size=80`);
  await until(async () => /Desktop Online Guest/.test(await text()), 30_000, "the bill preview");
  await sleep(1500);
  await shot("11-bill-80mm-preview");
  const pdf = await owner("GET", `/api/bookings/${booking.id}/pdf?type=bill&size=80`);
  assert(pdf.status === 200 && pdf.data.subarray(0, 4).toString() === "%PDF", "no PDF");
  writeFileSync(join(OUT, "bill-80mm.pdf"), pdf.data);
  const w = /MediaBox\s*\[\s*0\s+0\s+([\d.]+)/.exec(pdf.data.toString("latin1"));
  return `preview shown; PDF ${pdf.data.length} bytes, page width ${w ? (Number(w[1]) / 72 * 25.4).toFixed(1) + " mm" : "?"}. Not sent to a physical printer.`;
});

await check("12", "A4 invoice PDF", async () => {
  const pdf = await owner("GET", `/api/bookings/${booking.id}/pdf?type=invoice&size=a4`);
  assert(pdf.status === 200 && pdf.data.subarray(0, 4).toString() === "%PDF", `status ${pdf.status}`);
  writeFileSync(join(OUT, "invoice-a4.pdf"), pdf.data);
  const w = /MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/.exec(pdf.data.toString("latin1"));
  return `PDF ${pdf.data.length} bytes, page ${w ? `${(Number(w[1]) / 72 * 25.4).toFixed(0)} x ${(Number(w[2]) / 72 * 25.4).toFixed(0)} mm` : "?"}. Not sent to a physical printer.`;
});

await check("13a", "Local backup, check and restore on this computer", async () => {
  const before = await drafts();
  const b = await invoke("backup_local");
  const list = await invoke("backup_list");
  assert(list.some((x) => x.name === b.name), "backup not listed");
  const c = await invoke("backup_validate", { name: b.name });
  assert(c.ok && c.drafts === before.length, `check: ${JSON.stringify(c)}`);
  const bad = await invoke("backup_validate", { name: "../alico-haven-offline.sqlite" }).then(() => "accepted", (e) => e.message);
  assert(bad !== "accepted", "a path outside the backups folder was accepted");
  await invoke("store_clear", { store: "drafts" });
  const prev = await invoke("backup_restore", { name: b.name });
  const after = await drafts();
  assert(after.length === before.length, `${after.length} after restore, ${before.length} before`);
  return `backup ${b.name} checked (${c.drafts} item); restored after clearing; data before restore kept as ${prev.name}`;
});

await check("13b", "Cloud backup restored into an isolated test database", async () => {
  const res = await owner("GET", "/api/backup");
  assert(res.status === 200, `backup download ${res.status}`);
  const file = join(OUT, "cloud-backup-test.json");
  writeFileSync(file, res.data);
  const restoreUrl = process.env.RESTORE_DATABASE_URL;
  execFileSync("node", ["scripts/restore-backup.mjs", file], { env: { ...process.env, DATABASE_URL: restoreUrl, DATABASE_URL_UNPOOLED: "", RESTORE_OWNER_PASSWORD: "restored-owner-1" }, stdio: "inherit" });
  const dst = postgres(restoreUrl, { max: 1, onnotice: () => {} });
  const counts = async (db) => (await db`select (select count(*) from bookings)::int b, (select count(*) from payments)::int p, (select count(*) from expenses)::int e`)[0];
  const a = await counts(sql); const z = await counts(dst);
  await dst.end();
  assert(a.b === z.b && a.p === z.p && a.e === z.e, `source ${JSON.stringify(a)} vs restored ${JSON.stringify(z)}`);
  return `restored ${z.b} bookings, ${z.p} payments, ${z.e} expenses into a separate database; the live test database was not touched`;
});

await check("info", "Version and offline database details", async () => {
  const i = await invoke("desktop_info");
  return `version ${i.version}, ${i.encrypted ? "encrypted" : "plain"} database ${Math.round(i.dbBytes / 1024)} KB, key in ${i.keyStore}, history ${i.counts.history} entries`;
});

await closeApp();
await stopServer();
await sql.end();
appendFileSync(REPORT, `\n${failures === 0 ? "All checks passed." : `${failures} check(s) failed.`}\n`);
console.log(failures === 0 ? "ALL PASSED" : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
