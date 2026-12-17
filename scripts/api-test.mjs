// End-to-end API test. Run against a server whose DATABASE_URL points at a THROWAWAY database
// that has just been migrated (no users yet):
//   BASE_URL=http://localhost:3100 SETUP_TOKEN=... DATABASE_URL=... node scripts/api-test.mjs
import postgres from "postgres";
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const TOKEN = process.env.SETUP_TOKEN;
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const origin = new URL(BASE).origin;

function client() {
  let cookie = "";
  return async function call(method, path, body, extra = {}) {
    const res = await fetch(BASE + path, {
      method,
      headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), origin, cookie, ...extra },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: "manual",
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const type = res.headers.get("content-type") ?? "";
    const data = type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, type };
  };
}

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const add = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const uuid = () => crypto.randomUUID();
let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log("  ✓", name);
  } catch (e) {
    console.error("  ✗", name, "\n   ", e.message);
    process.exitCode = 1;
  }
}

const owner = client();
const staff = client();
const anon = client();
const ids = {};

console.log("Alico Haven API tests against", BASE);

await test("setup is needed and requires the right code", async () => {
  const s = await anon("GET", "/api/setup");
  assert.equal(s.data.needsSetup, true);
  const bad = await owner("POST", "/api/setup", { setupToken: "wrong", name: "Owner", username: "owner", password: "owner-pass-1" });
  assert.equal(bad.status, 403);
  const ok = await owner("POST", "/api/setup", { setupToken: TOKEN, name: "Owner", username: "owner", password: "owner-pass-1" });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const again = await anon("POST", "/api/setup", { setupToken: TOKEN, name: "X", username: "xx1", password: "xxxxxxxx1" });
  assert.equal(again.status, 409);
});

await test("unauthenticated and cross-origin requests are refused", async () => {
  assert.equal((await anon("GET", "/api/dashboard")).status, 401);
  assert.equal((await anon("GET", "/api/bookings/1/bill")).status, 401);
  const x = await owner("POST", "/api/bookings", {}, { origin: "https://evil.example" });
  assert.equal(x.status, 403);
});

await test("login: wrong password refused, right one accepted", async () => {
  assert.equal((await anon("POST", "/api/auth/login", { username: "owner", password: "nope-nope" })).status, 401);
  const c = client();
  assert.equal((await c("POST", "/api/auth/login", { username: "OWNER", password: "owner-pass-1" })).status, 200);
  assert.equal((await c("GET", "/api/auth/me")).data.user.role, "owner");
});

let rooms;
await test("seven rooms on two floors", async () => {
  rooms = (await owner("GET", "/api/rooms")).data.rooms;
  assert.equal(rooms.length, 7);
  assert.equal(rooms.filter((r) => r.floor === 0).length, 3);
  assert.equal(rooms.filter((r) => r.floor === 1).length, 4);
  ids.r101 = rooms.find((r) => r.number === "101");
  ids.r102 = rooms.find((r) => r.number === "102");
  ids.r103 = rooms.find((r) => r.number === "103");
});

await test("create booking with advance; total is nights × snapshot rate", async () => {
  const r = await owner("POST", "/api/bookings", { clientRef: (ids.ref1 = uuid()), roomId: ids.r101.id, checkIn: today, checkOut: add(today, 2), guestName: "Anil Kumar", guestPhone: "+91 98470 12345", advance: { amountPaise: 100000, method: "upi", reference: "UPI123", confirmedReceived: true } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  ids.b1 = r.data.id;
  const d = (await owner("GET", `/api/bookings/${ids.b1}`)).data;
  assert.equal(d.booking.units, 2);
  assert.equal(d.booking.total_paise, 400000);
  assert.equal(d.summary.paid, 100000);
  assert.equal(d.summary.balance, 300000);
});

await test("advance without staff confirmation is rejected", async () => {
  const r = await owner("POST", "/api/bookings", { roomId: ids.r102.id, checkIn: today, checkOut: add(today, 1), guestName: "X", advance: { amountPaise: 100, method: "cash" } });
  assert.equal(r.status, 400);
});

await test("same clientRef does not create a duplicate", async () => {
  const r = await owner("POST", "/api/bookings", { clientRef: ids.ref1, roomId: ids.r101.id, checkIn: today, checkOut: add(today, 2), guestName: "Anil Kumar" });
  assert.equal(r.data.id, ids.b1);
  assert.equal(r.data.duplicate, true);
});

await test("overlapping booking is refused; back-to-back is allowed", async () => {
  const o = await owner("POST", "/api/bookings", { roomId: ids.r101.id, checkIn: add(today, 1), checkOut: add(today, 3), guestName: "Overlap" });
  assert.equal(o.status, 409);
  assert.equal(o.data.code, "overlap");
  const a = await owner("POST", "/api/bookings", { roomId: ids.r101.id, checkIn: add(today, 2), checkOut: add(today, 4), guestName: "Next Guest" });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  ids.b2 = a.data.id;
});

await test("10 staff booking the same room at the same moment: exactly one wins", async () => {
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) => owner("POST", "/api/bookings", { roomId: ids.r102.id, checkIn: add(today, 10), checkOut: add(today, 12), guestName: `Race ${i}` })),
  );
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 9);
});

await test("invalid dates and missing name are rejected", async () => {
  assert.equal((await owner("POST", "/api/bookings", { roomId: ids.r103.id, checkIn: add(today, 5), checkOut: add(today, 5), guestName: "A" })).status, 400);
  assert.equal((await owner("POST", "/api/bookings", { roomId: ids.r103.id, checkIn: "2026-02-30", checkOut: add(today, 5), guestName: "A" })).status, 400);
  assert.equal((await owner("POST", "/api/bookings", { roomId: ids.r103.id, checkIn: add(today, 5), checkOut: add(today, 6), guestName: "  " })).status, 400);
  assert.equal((await owner("POST", "/api/bookings", { roomId: ids.r103.id, checkIn: add(today, 5), checkOut: add(today, 70), guestName: "Long" })).status, 400);
});

await test("availability reports booked rooms", async () => {
  const a = (await owner("GET", `/api/availability?from=${today}&to=${add(today, 1)}`)).data.rooms;
  assert.equal(a.find((r) => r.id === ids.r101.id).available, false);
  assert.equal(a.find((r) => r.id === ids.r103.id).available, true);
});

await test("changing a room price does not change existing bills", async () => {
  const r = await owner("PATCH", `/api/rooms/${ids.r101.id}`, { version: ids.r101.version, number: "101", floor: 0, type: "AC", ratePaise: 250000, status: "active", notes: null });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const d = (await owner("GET", `/api/bookings/${ids.b1}`)).data.booking;
  assert.equal(d.rate_paise, 200000);
  assert.equal(d.total_paise, 400000);
  const stale = await owner("PATCH", `/api/rooms/${ids.r101.id}`, { version: ids.r101.version, number: "101", floor: 0, type: "AC", ratePaise: 260000, status: "active" });
  assert.equal(stale.status, 409);
});

await test("editing with an old version is refused (no silent overwrite)", async () => {
  const d = (await owner("GET", `/api/bookings/${ids.b2}`)).data.booking;
  const body = { version: d.version, roomId: d.room_id, checkIn: d.check_in, checkOut: d.check_out, ratePaise: d.rate_paise, guestName: "Next Guest", guestPhone: "9847000000", guestCount: 2 };
  assert.equal((await owner("PATCH", `/api/bookings/${ids.b2}`, body)).status, 200);
  assert.equal((await owner("PATCH", `/api/bookings/${ids.b2}`, { ...body, guestName: "Other staff" })).status, 409);
});

await test("check in, part payment, balance, check out needs payment", async () => {
  const d = (await owner("GET", `/api/bookings/${ids.b1}`)).data.booking;
  const ci = await owner("POST", `/api/bookings/${ids.b1}/checkin`, { version: d.version });
  assert.equal(ci.status, 200, JSON.stringify(ci.data));
  const p = await owner("POST", `/api/bookings/${ids.b1}/payments`, { clientRef: uuid(), kind: "partial", method: "cash", amountPaise: 50000, confirmedReceived: true });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  const s = (await owner("GET", `/api/bookings/${ids.b1}`)).data;
  assert.equal(s.summary.paid, 150000);
  assert.equal(s.summary.balance, 250000);
  // Checking out on the arrival day bills one night (early departure).
  const q = (await owner("GET", `/api/bookings/${ids.b1}/checkout`)).data;
  assert.equal(q.units, 1);
  assert.equal(q.total, 200000);
  assert.equal(q.balance, 50000);
  const no = await owner("POST", `/api/bookings/${ids.b1}/checkout`, { version: s.booking.version });
  assert.equal(no.status, 409);
  assert.equal(no.data.code, "balance_due");
  const fin = await owner("POST", `/api/bookings/${ids.b1}/payments`, { clientRef: uuid(), kind: "final", method: "bank", amountPaise: 50000, confirmedReceived: true });
  assert.equal(fin.status, 200);
  const v = (await owner("GET", `/api/bookings/${ids.b1}`)).data.booking.version;
  const co = await owner("POST", `/api/bookings/${ids.b1}/checkout`, { version: v });
  assert.equal(co.status, 200, JSON.stringify(co.data));
  const after = (await owner("GET", `/api/bookings/${ids.b1}`)).data;
  assert.equal(after.booking.status, "checked_out");
  assert.equal(after.booking.total_paise, 200000);
  assert.equal(after.summary.balance, 0);
  assert.equal(after.summary.status, "paid");
});

await test("closed bookings cannot be edited", async () => {
  const d = (await owner("GET", `/api/bookings/${ids.b1}`)).data.booking;
  const r = await owner("PATCH", `/api/bookings/${ids.b1}`, { version: d.version, roomId: d.room_id, checkIn: d.check_in, checkOut: d.check_out, ratePaise: 1, guestName: "Hack" });
  assert.equal(r.status, 409);
});

await test("PDF bill is generated", async () => {
  const r = await owner("GET", `/api/bookings/${ids.b1}/bill`);
  assert.equal(r.status, 200);
  assert.match(r.type, /application\/pdf/);
  assert.equal(r.data.subarray(0, 5).toString(), "%PDF-");
  assert.ok(r.data.length > 1500);
});

await test("cancellation with refund", async () => {
  const b = await owner("POST", "/api/bookings", { roomId: ids.r103.id, checkIn: add(today, 20), checkOut: add(today, 22), guestName: "Cancel Me", advance: { amountPaise: 100000, method: "cash", confirmedReceived: true } });
  ids.b3 = b.data.id;
  const v = (await owner("GET", `/api/bookings/${ids.b3}`)).data.booking.version;
  const c = await owner("POST", `/api/bookings/${ids.b3}/cancel`, { version: v, reason: "Plans changed", chargePaise: 20000 });
  assert.equal(c.status, 200);
  let d = (await owner("GET", `/api/bookings/${ids.b3}`)).data;
  assert.equal(d.summary.balance, -80000);
  assert.equal(d.summary.status, "refund_due");
  assert.equal((await owner("POST", `/api/bookings/${ids.b3}/payments`, { kind: "refund", method: "cash", amountPaise: 200000, confirmedReceived: true })).status, 400);
  assert.equal((await owner("POST", `/api/bookings/${ids.b3}/payments`, { kind: "refund", method: "cash", amountPaise: 80000, confirmedReceived: true })).status, 200);
  d = (await owner("GET", `/api/bookings/${ids.b3}`)).data;
  assert.equal(d.summary.balance, 0);
  // The cancelled booking freed the room.
  assert.equal((await owner("POST", "/api/bookings", { roomId: ids.r103.id, checkIn: add(today, 20), checkOut: add(today, 22), guestName: "Rebook" })).status, 200);
});

await test("history search finds bookings by name, phone, code and room", async () => {
  const byName = (await owner("GET", "/api/history?q=anil")).data.bookings;
  assert.ok(byName.some((b) => b.id === ids.b1));
  const byPhone = (await owner("GET", "/api/history?q=12345")).data.bookings;
  assert.ok(byPhone.some((b) => b.id === ids.b1));
  const code = byName[0].code;
  assert.ok((await owner("GET", `/api/history?q=${code}`)).data.bookings.some((b) => b.id === ids.b1));
  assert.ok((await owner("GET", "/api/history?q=103&status=cancelled")).data.bookings.some((b) => b.id === ids.b3));
});

await test("dashboard and payments totals", async () => {
  const d = (await owner("GET", "/api/dashboard")).data;
  // Received today: 1000 + 500 + 500 + 1000 = 3000; refunded 800.
  assert.equal(d.income.collected, 300000);
  assert.equal(d.income.refunded, 80000);
  assert.equal(d.income.net, 220000);
  assert.equal(d.rooms.total, 7);
  const p = (await owner("GET", "/api/payments")).data;
  assert.equal(p.totals.net, 220000);
  assert.equal(p.totals.cash, 50000 + 100000 - 80000);
  assert.equal(p.totals.upi, 100000);
  assert.equal(p.totals.bank, 50000);
});

await test("staff cannot change prices, void payments or see backups", async () => {
  assert.equal((await owner("POST", "/api/users", { name: "Reena", username: "reena", password: "staff-pass-1", role: "staff" })).status, 200);
  assert.equal((await staff("POST", "/api/auth/login", { username: "reena", password: "staff-pass-1" })).status, 200);
  const room = (await staff("GET", "/api/rooms")).data.rooms[0];
  assert.equal((await staff("PATCH", `/api/rooms/${room.id}`, { version: room.version, number: room.number, floor: room.floor, type: room.type, ratePaise: 100, status: "active" })).status, 403);
  assert.equal((await staff("GET", "/api/backup")).status, 403);
  assert.equal((await staff("POST", "/api/payments/1/void", { reason: "test" })).status, 403);
  assert.equal((await staff("PUT", "/api/settings", { stay: { billingMode: "hours24", checkInTime: "12:00", checkOutTime: "11:00", graceMinutes: 0 } })).status, 403);
  // Staff can make bookings.
  assert.equal((await staff("POST", "/api/bookings", { roomId: ids.r102.id, checkIn: add(today, 30), checkOut: add(today, 31), guestName: "Staff Made" })).status, 200);
});

await test("owner voids a wrong payment; record is kept", async () => {
  const d = (await owner("GET", `/api/bookings/${ids.b1}`)).data;
  const pid = d.payments[0].id;
  assert.equal((await owner("POST", `/api/payments/${pid}/void`, { reason: "Entered twice" })).status, 200);
  const after = (await owner("GET", `/api/bookings/${ids.b1}`)).data;
  assert.equal(after.payments.length, d.payments.length);
  assert.ok(after.payments.find((p) => p.id === pid).voided);
  assert.equal(after.summary.balance, 100000);
});

await test("disabled staff are signed out", async () => {
  const users = (await owner("GET", "/api/users")).data.users;
  const reena = users.find((u) => u.username === "reena");
  assert.equal((await owner("PATCH", `/api/users/${reena.id}`, { active: false })).status, 200);
  assert.equal((await staff("GET", "/api/dashboard")).status, 401);
});

await test("maintenance rooms cannot be booked", async () => {
  const r = (await owner("GET", "/api/rooms")).data.rooms.find((x) => x.number === "204");
  assert.equal((await owner("PATCH", `/api/rooms/${r.id}`, { version: r.version, number: "204", floor: 1, type: "NON_AC", ratePaise: r.rate_paise, status: "maintenance", notes: "Painting" })).status, 200);
  assert.equal((await owner("POST", "/api/bookings", { roomId: r.id, checkIn: add(today, 3), checkOut: add(today, 4), guestName: "No" })).status, 409);
});

await test("24-hour billing mode applies to new bookings only", async () => {
  const s = await owner("PUT", "/api/settings", { stay: { billingMode: "hours24", billingModeConfirmed: false, checkInTime: "12:00", checkOutTime: "11:00", graceMinutes: 60 } });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  const b = await owner("POST", "/api/bookings", { roomId: ids.r103.id, checkIn: add(today, 40), checkOut: add(today, 43), guestName: "Hourly" });
  const d = (await owner("GET", `/api/bookings/${b.data.id}`)).data.booking;
  assert.equal(d.billing_mode, "hours24");
  assert.equal(d.units, 3); // 12:00 day 1 to 11:00 day 4 = 71h -> 3 blocks
  assert.equal((await owner("GET", `/api/bookings/${ids.b2}`)).data.booking.billing_mode, "nights");
  await owner("PUT", "/api/settings", { stay: { billingMode: "nights", billingModeConfirmed: false, checkInTime: "12:00", checkOutTime: "11:00", graceMinutes: 60 } });
});

await test("database refuses to delete bookings or payments", async () => {
  await assert.rejects(sql`delete from bookings where id = ${ids.b1}`);
  await assert.rejects(sql`delete from payments where booking_id = ${ids.b1}`);
});

await test("login is rate limited after repeated failures", async () => {
  const c = client();
  for (let i = 0; i < 8; i++) await c("POST", "/api/auth/login", { username: "ratelimit", password: "wrong-pass" });
  assert.equal((await c("POST", "/api/auth/login", { username: "ratelimit", password: "wrong-pass" })).status, 429);
});

await sql.end();
console.log(`\n${passed} passed${process.exitCode ? ", some failed" : ""}`);
