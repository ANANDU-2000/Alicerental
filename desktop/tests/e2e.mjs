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
import { PDFDocument } from "pdf-lib";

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

/* ---------- The app window, driven through WebView2's DevTools protocol ----------
 * The app is started with WebView2's remote debugging port on, and the test talks to the page in
 * the app window directly (evaluate script, screenshots, typing as keyboard input). */
const CDP_PORT = 9222;
let proc = null;
let ws = null;
let sid = null; // kept for shot(): truthy while the app is open
let msgId = 0;
const pending = new Map();
async function cdp(method, params = {}) {
  const id = ++msgId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    setTimeout(() => { if (pending.delete(id)) reject(new Error(`${method} timed out`)); }, 60_000);
  });
}
async function connectPage() {
  const target = await until(async () => {
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    return list.find((t) => t.type === "page");
  }, 60_000, "the app window to accept the test connection");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("websocket failed")); });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    }
  };
  await cdp("Runtime.enable");
  await cdp("Page.enable");
}
async function openApp() {
  proc = spawn(APP, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP_PORT}` }, stdio: "ignore", detached: false });
  await connectPage();
  sid = "open";
}
async function closeApp() {
  try { ws?.close(); } catch {}
  ws = null; sid = null;
  // Close the window like a person would; force only if it doesn't close.
  try { execFileSync("powershell", ["-NoProfile", "-Command", "Get-Process alico-haven -ErrorAction SilentlyContinue | ForEach-Object { $_.CloseMainWindow() | Out-Null }"], { stdio: "ignore" }); } catch {}
  await sleep(6000);
  try { execFileSync("taskkill", ["/IM", "alico-haven.exe", "/T", "/F"], { stdio: "ignore" }); } catch {}
  await sleep(2000);
}
/** Runs an expression (may use await) in the app window and returns its value. */
async function js(expr) {
  let r;
  try {
    r = await cdp("Runtime.evaluate", { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
  } catch (e) {
    // The page navigated away mid-call: reconnect once.
    if (/Inspected target navigated|Execution context was destroyed|closed/.test(e.message)) return null;
    throw e;
  }
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
const url = () => js("return location.href");
const go = async (u) => { await cdp("Page.navigate", { url: u }); await sleep(1500); };
const text = async () => (await js("return document.body ? document.body.innerText : ''")) ?? "";
async function css(sel) {
  const ok = await js(`return !!document.querySelector(${JSON.stringify(sel)})`);
  if (!ok) throw new Error(`nothing matches ${sel}`);
  return sel;
}
async function button(label) {
  const ok = await js(`return [...document.querySelectorAll("button")].some((b) => !b.disabled && b.textContent.trim() === ${JSON.stringify(label)})`);
  if (!ok) throw new Error(`no enabled button "${label}"`);
  return { label };
}
async function click(el) {
  if (typeof el === "string") return js(`document.querySelector(${JSON.stringify(el)}).click(); return true`);
  return js(`[...document.querySelectorAll("button")].filter((b) => !b.disabled && b.textContent.trim() === ${JSON.stringify(el.label)}).pop().click(); return true`);
}
/** Focuses a field, selects what is in it and types over it as keyboard input. */
async function type(sel, value) {
  await js(`const el = document.querySelector(${JSON.stringify(sel)}); el.focus(); el.select?.(); return true`);
  await cdp("Input.insertText", { text: value });
}
async function shot(name) {
  if (!ws) return;
  const r = await cdp("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(r.data, "base64"));
}
async function invoke(cmd, args = {}) {
  const r = await js(`try { return { v: await window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}) }; } catch (e) { return { e: String(e) }; }`);
  if (!r) throw new Error(`${cmd}: no answer`);
  if (r.e !== undefined) throw new Error(`${cmd}: ${r.e}`);
  return r.v;
}
const jsAsync = (body) => js(body);
const drafts = () => invoke("store_all", { store: "drafts" });

async function pdfSize(buf) {
  const doc = await PDFDocument.load(buf);
  const { width, height } = doc.getPage(0).getSize();
  return `${(width / 72 * 25.4).toFixed(0)} x ${(height / 72 * 25.4).toFixed(0)} mm, ${doc.getPageCount()} page(s)`;
}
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
  const signedIn = async () => (await js("const r = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' }); return r.status")) === 200;
  let how = "the sign-in form";
  for (let attempt = 1; attempt <= 3 && !(await signedIn()); attempt++) {
    await until(() => css("#username"), 20_000, "the username box");
    await type("#username", OWNER.username);
    await type("#password", OWNER.password);
    // The button is enabled once both boxes have text.
    await until(() => js("const b = document.querySelector('button[type=submit]'); return !!b && !b.disabled"), 10_000, "the Sign in button to be enabled");
    await click("button[type=submit]");
    await until(signedIn, 20_000, "sign-in to finish").catch(() => {});
    if (attempt === 3 && !(await signedIn())) how = "";
  }
  if (!(await signedIn())) throw new Error(`still signed out; page says: ${(await text()).slice(0, 200)}`);
  await sleep(3000);
  await until(async () => /Online|Today|Rooms/.test(await text()), 30_000, "the home screen");
  // Let the service worker save the main screens for offline use.
  await jsAsync("await navigator.serviceWorker.ready; return true;");
  await sleep(15_000);
  await shot("02b-signed-in");
  return `signed in through ${how}, now at ${await url()}`;
});

await check("3", "Create a booking online", async () => {
  const r = await jsAsync(`const res = await fetch("/api/bookings", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin",
      body: JSON.stringify({ clientRef: crypto.randomUUID(), roomId: ${rooms[0].id}, ac: true, adults: 2, checkIn: "${today}", checkOut: "${add(today, 2)}", guestName: "Desktop Online Guest", companyName: "Test Traders", companyAddress: "Thrissur" }) });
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

await check("10", "Same records seen from the cloud app on other devices", async () => {
  const other = client();
  assert((await other("POST", "/api/auth/login", OWNER)).status === 200, "second owner sign-in failed");
  const ex = await other("GET", "/api/expenses");
  assert(JSON.stringify(ex.data).includes("Gas cylinder (offline test)"), "the owner's other device can't see the expense");
  const b = await staff("GET", `/api/bookings/${booking.id}`);
  assert(b.status === 200 && JSON.stringify(b.data).includes("50000"), "Reena can't see the payment");
  await go(`${BASE}/bookings/${booking.id}`);
  await until(async () => /waiting|verif/i.test(await text()), 30_000, "the payment on the desktop booking page");
  await shot("10-desktop-sees-payment");
  return "a second owner sign-in sees the expense; staff Reena sees the payment on the booking (staff only see their own expenses, by design); the desktop page shows the payment waiting for verification";
});

await check("14a", "Room taken by another staff member while this computer was offline", async () => {
  const r2 = rooms[1].id;
  const theirs = await staff("POST", "/api/bookings", { clientRef: crypto.randomUUID(), roomId: r2, ac: true, adults: 2, checkIn: add(today, 5), checkOut: add(today, 6), guestName: "Booked by Reena" });
  assert(theirs.status === 200, "Reena's booking failed");
  const id = crypto.randomUUID();
  // A booking draft exactly as the booking form saves it offline.
  await invoke("store_set", { store: "drafts", key: id, value: { id, savedAt: Date.now(), status: "pending", payload: { roomId: r2, roomNumber: rooms[1].number, ac: true, adults: 2, children: 0, extraBeds: 0, checkIn: add(today, 5), checkOut: add(today, 6), guestName: "Desktop Offline Guest", source: "reservation" } } });
  await js("window.dispatchEvent(new Event('ah:drafts')); return true");
  const d = await until(async () => (await drafts()).find((x) => x.id === id && x.status !== "pending"), 60_000, "the draft to be checked by the server");
  const n = await sql`select count(*)::int n from bookings where room_id = ${r2} and check_in = ${add(today, 5)} and status <> 'cancelled'`;
  assert(d.status === "conflict", `draft status ${d.status}`);
  assert(n[0].n === 1, `${n[0].n} bookings for that room and night`);
  await shot("14a-conflict");
  return `draft kept as "${d.status}" (${d.error}); server still has 1 booking (Reena's), nothing overwritten`;
});

await check("14b", "Same offline payment sent twice is saved once", async () => {
  await invoke("store_set", { store: "drafts", key: paymentDraft.id, value: { ...paymentDraft, status: "pending" } });
  await js("window.dispatchEvent(new Event('ah:drafts')); return true");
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
  const s58 = await owner("GET", `/api/bookings/${booking.id}/pdf?type=bill&size=58`);
  assert(s58.status === 200, `58 mm ${s58.status}`);
  writeFileSync(join(OUT, "bill-58mm.pdf"), s58.data);
  return `preview shown; 80 mm PDF ${await pdfSize(pdf.data)}; 58 mm PDF ${await pdfSize(s58.data)}. Not sent to a physical printer.`;
});

await check("12", "A4 invoice, A4 and A5 bills as PDF", async () => {
  const out = [];
  for (const [type, size] of [["invoice", "a4"], ["bill", "a4"], ["bill", "a5"]]) {
    const pdf = await owner("GET", `/api/bookings/${booking.id}/pdf?type=${type}&size=${size}`);
    assert(pdf.status === 200 && Buffer.isBuffer(pdf.data), `${type} ${size}: status ${pdf.status} ${Buffer.isBuffer(pdf.data) ? "" : JSON.stringify(pdf.data)}`);
    writeFileSync(join(OUT, `${type}-${size}.pdf`), pdf.data);
    out.push(`${type} ${size.toUpperCase()} ${await pdfSize(pdf.data)}`);
  }
  return `${out.join("; ")}. Not sent to a physical printer.`;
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
  writeFileSync(file, Buffer.isBuffer(res.data) ? res.data : JSON.stringify(res.data));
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

/* ---------- Update keeps offline data (1.0.0 installed, 1.0.1 installed over it) ---------- */
const SETUP_NEXT = process.env.SETUP_NEXT;
const DB_FILE = join(process.env.APPDATA ?? "", "com.alicohaven.desktop", "alico-haven-offline.sqlite");
const countDrafts = () => Number(execFileSync("python", ["-c", `import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); print(c.execute("select count(*) from kv where store='drafts'").fetchone()[0])`, DB_FILE]).toString().trim());
const exeVersion = () => execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Item "${APP}").VersionInfo.ProductVersion`]).toString().trim();
let upd = {};
if (SETUP_NEXT && existsSync(SETUP_NEXT)) {
  await check("U1", "Offline items waiting before the update", async () => {
    await closeApp();
    await stopServer();
    await openApp();
    await until(async () => (await url())?.startsWith(BASE), 60_000, "the saved copy");
    await invoke("store_clear", { store: "drafts" });
    upd.e = crypto.randomUUID(); upd.p = crypto.randomUUID();
    // A booking that still owes money, made on the server before this computer went offline.
    await startServer();
    const nb = await owner("POST", "/api/bookings", { clientRef: crypto.randomUUID(), roomId: rooms[3].id, ac: true, adults: 2, checkIn: add(today, 9), checkOut: add(today, 10), guestName: "Update Test Guest" });
    assert(nb.status === 200, `booking ${nb.status}`);
    upd.booking = nb.data;
    await stopServer();
    await invoke("store_set", { store: "drafts", key: upd.e, value: { id: upd.e, kind: "expense", savedAt: Date.now(), status: "pending", payload: { title: "Before update expense", category: "other", amountPaise: 12300, spentOn: today, method: "cash", notes: null } } });
    await invoke("store_set", { store: "drafts", key: upd.p, value: { id: upd.p, kind: "payment", savedAt: Date.now(), status: "pending", bookingId: upd.booking.id, bookingCode: upd.booking.code ?? "", guestName: "Update Test Guest", payload: { kind: "advance", method: "upi", amountPaise: 10000, reference: null, note: null, verified: false } } });
    await closeApp();
    const n = countDrafts();
    assert(n === 2, `${n} waiting`);
    return `2 items waiting in the local database, app version ${exeVersion()}`;
  });
  await check("U2", "Update interrupted halfway keeps data", async () => {
    const p = spawn(SETUP_NEXT, ["/S"], { stdio: "ignore" });
    await sleep(1500);
    try { execFileSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
    await sleep(3000);
    const n = countDrafts();
    assert(n === 2, `${n} waiting after the interrupted install`);
    return `installer stopped after 1.5 s; still 2 items waiting`;
  });
  await check("U3", "Install 1.0.1 over 1.0.0", async () => {
    execFileSync(SETUP_NEXT, ["/S"], { stdio: "ignore" });
    await sleep(4000);
    const v = exeVersion();
    const n = countDrafts();
    assert(v.startsWith("1.0.1"), `version ${v}`);
    assert(n === 2, `${n} waiting after update`);
    return `now version ${v}; 2 items still waiting, database file kept`;
  });
  await check("U4", "Updated app syncs the items from before the update", async () => {
    await startServer();
    const app = spawn(APP, [], { stdio: "ignore" });
    try {
      await until(async () => {
        const r = await sql`select count(*)::int n from expenses where client_ref = ${upd.e}`;
        const q = await sql`select count(*)::int n from payments where client_ref = ${upd.p} and status = 'pending'`;
        return r[0].n === 1 && q[0].n === 1;
      }, 150_000, "the updated app to send both items").catch(async (e) => {
        const r = await sql`select count(*)::int n from expenses where client_ref = ${upd.e}`;
        const q = await sql`select count(*)::int n from payments where client_ref = ${upd.p}`;
        throw new Error(`${e.message}; on server: expense ${r[0].n}, payment ${q[0].n}; waiting on PC: ${countDrafts()}`);
      });
    } finally {
      try { execFileSync("taskkill", ["/IM", "alico-haven.exe", "/T", "/F"], { stdio: "ignore" }); } catch {}
      await sleep(2000);
    }
    const n = countDrafts();
    assert(n === 0, `${n} still waiting`);
    return "the installed 1.0.1 app (normal build) sent the expense and the UPI payment (still waiting for verification); queue empty";
  });
} else {
  result("U", "Update keeps offline data", false, "no 1.0.1 installer was given to the test");
}

await closeApp();
await stopServer();
await sql.end();
appendFileSync(REPORT, `\n${failures === 0 ? "All checks passed." : `${failures} check(s) failed.`}\n`);
console.log(failures === 0 ? "ALL PASSED" : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
