// Four people at once: the owner and three reception staff, each with their own session,
// fire requests at the same moment against one database. Checks the database afterwards.
// Run against a server whose DATABASE_URL points at a THROWAWAY, freshly migrated database:
//   BASE_URL=http://localhost:3100 SETUP_TOKEN=... DATABASE_URL=... node scripts/multi-staff-test.mjs
import postgres from "postgres";
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const origin = new URL(BASE).origin;

function client(label) {
  let cookie = "";
  const call = async (method, path, body) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), origin, cookie },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: "manual",
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const data = (res.headers.get("content-type") ?? "").includes("json") ? await res.json() : null;
    return { status: res.status, data };
  };
  call.label = label;
  return call;
}

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const add = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const uuid = () => crypto.randomUUID();
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("  ✓", name); }
  catch (e) { console.error("  ✗", name, "\n   ", e.message); process.exitCode = 1; }
}
const ok = (r) => assert.equal(r.status, 200, JSON.stringify(r.data));
const count = (rs, s) => rs.filter((r) => r.status === s).length;

const owner = client("owner");
const reception = { dashboard: ["view"], rooms: ["view"], cleaning: ["view", "edit"], bookings: ["view", "create", "edit", "cancel"], checkin: ["edit"], payments: ["view", "create", "edit"], bills: ["view", "create"], expenses: ["view", "create"] };
const staff = [client("staff 1 desktop"), client("staff 2 laptop"), client("staff 3 phone")];
const everyone = [owner, ...staff];
let rooms;

console.log("Alico Haven: owner + 3 staff at once, against", BASE);

await test("owner sets up; three staff accounts sign in on their own sessions", async () => {
  ok(await owner("POST", "/api/setup", { setupToken: process.env.SETUP_TOKEN, name: "Owner", username: "owner", password: "owner-pass-1" }));
  ok(await owner("POST", "/api/auth/login", { username: "owner", password: "owner-pass-1" }));
  for (const [i, s] of staff.entries()) {
    ok(await owner("POST", "/api/users", { name: `Staff ${i + 1}`, username: `staff${i + 1}`, password: `staff-pass-${i + 1}`, role: "staff", permissions: reception }));
    ok(await s("POST", "/api/auth/login", { username: `staff${i + 1}`, password: `staff-pass-${i + 1}` }));
    assert.equal((await s("GET", "/api/auth/me")).data.user.username, `staff${i + 1}`);
  }
  rooms = (await owner("GET", "/api/rooms")).data.rooms;
});

await test("all four book the same room for the same nights at once: one booking, three refused", async () => {
  const rs = await Promise.all(everyone.map((c, i) => c("POST", "/api/bookings", { roomId: rooms[0].id, ac: true, adults: 2, checkIn: today, checkOut: add(today, 2), guestName: `Same room ${i}` })));
  assert.equal(count(rs, 200), 1);
  assert.equal(count(rs, 409), 3);
  const [{ n }] = await sql`select count(*)::int n from bookings where room_id = ${rooms[0].id} and status <> 'cancelled'`;
  assert.equal(n, 1);
});

await test("all four book different rooms at once: four bookings", async () => {
  const rs = await Promise.all(everyone.map((c, i) => c("POST", "/api/bookings", { roomId: rooms[i + 1].id, ac: i % 2 === 0, adults: 2, checkIn: today, checkOut: add(today, 1), guestName: `Guest ${c.label}` })));
  rs.forEach(ok);
  const codes = new Set(rs.map((r) => r.data.code));
  assert.equal(codes.size, 4);
});

let target;
await test("a double-tapped payment (same reference, sent 4 times at once) is saved once", async () => {
  const b = await owner("POST", "/api/bookings", { roomId: rooms[5].id, ac: true, adults: 2, checkIn: add(today, 3), checkOut: add(today, 5), guestName: "Payment race" });
  ok(b);
  target = b.data.id;
  const ref = uuid();
  const rs = await Promise.all(everyone.map((c) => c("POST", `/api/bookings/${target}/payments`, { clientRef: ref, kind: "advance", method: "cash", amountPaise: 100000, verified: true })));
  assert.ok(rs.every((r) => r.status === 200), JSON.stringify(rs.map((r) => r.status)));
  const [{ n }] = await sql`select count(*)::int n from payments where client_ref = ${ref}`;
  assert.equal(n, 1);
});

await test("four different payments that together exceed the balance: the balance never goes below zero", async () => {
  const before = (await owner("GET", `/api/bookings/${target}`)).data.summary;
  const each = Math.ceil(before.balance / 2); // two fit, four would overpay
  const rs = await Promise.all(everyone.map((c) => c("POST", `/api/bookings/${target}/payments`, { clientRef: uuid(), kind: "partial", method: "cash", amountPaise: each, verified: true })));
  assert.ok(count(rs, 200) <= 2, `accepted ${count(rs, 200)}`);
  const after = (await owner("GET", `/api/bookings/${target}`)).data.summary;
  assert.ok(after.balance >= 0, `balance ${after.balance}`);
  const [{ paid }] = await sql`select coalesce(sum(amount_paise),0)::int paid from payments where booking_id = ${target} and status = 'received' and kind <> 'refund'`;
  assert.equal(paid, after.paid);
});

await test("two staff save the same booking at once: one saves, the other is told it changed", async () => {
  const d = (await owner("GET", `/api/bookings/${target}`)).data.booking;
  const body = (name) => ({ version: d.version, roomId: d.room_id, ac: d.ac, checkIn: d.check_in, checkOut: d.check_out, ratePaise: d.rate_paise, guestName: name, adults: 2 });
  const rs = await Promise.all([staff[0]("PATCH", `/api/bookings/${target}`, body("Edit by staff 1")), staff[1]("PATCH", `/api/bookings/${target}`, body("Edit by staff 2"))]);
  assert.equal(count(rs, 200), 1);
  assert.equal(count(rs, 409), 1);
  const [{ guest_name }] = await sql`select guest_name from bookings where id = ${target}`;
  assert.ok(["Edit by staff 1", "Edit by staff 2"].includes(guest_name));
});

await test("check-in and cancel pressed at the same moment: only one happens", async () => {
  const b = await owner("POST", "/api/bookings", { roomId: rooms[6].id, ac: true, adults: 2, checkIn: today, checkOut: add(today, 1), guestName: "Checkin vs cancel" });
  ok(b);
  const v = (await owner("GET", `/api/bookings/${b.data.id}`)).data.booking.version;
  const rs = await Promise.all([staff[0]("POST", `/api/bookings/${b.data.id}/checkin`, { version: v, idSkipReason: "Test" }), staff[1]("POST", `/api/bookings/${b.data.id}/cancel`, { version: v, reason: "Guest called" })]);
  assert.equal(count(rs, 200), 1, JSON.stringify(rs.map((r) => [r.status, r.data])));
  const [{ status }] = await sql`select status from bookings where id = ${b.data.id}`;
  assert.ok(["checked_in", "cancelled"].includes(status));
});

await test("a booking draft synced from two devices at once (same reference) becomes one booking", async () => {
  const ref = uuid();
  const rs = await Promise.all(everyone.map((c) => c("POST", "/api/bookings", { clientRef: ref, roomId: rooms[3].id, ac: true, adults: 2, checkIn: add(today, 20), checkOut: add(today, 21), guestName: "Synced draft" })));
  assert.ok(rs.every((r) => r.status === 200), JSON.stringify(rs.map((r) => r.status)));
  assert.equal(new Set(rs.map((r) => r.data.id)).size, 1);
});

await test("an expense sent 4 times at once with one reference is saved once", async () => {
  const ref = uuid();
  const rs = await Promise.all(everyone.map((c) => c("POST", "/api/expenses", { clientRef: ref, title: "Detergent", category: "cleaning", amountPaise: 12000, spentOn: today, method: "cash", notes: null })));
  assert.ok(rs.every((r) => r.status === 200), JSON.stringify(rs.map((r) => r.status)));
  const [{ n }] = await sql`select count(*)::int n from expenses where client_ref = ${ref}`;
  assert.equal(n, 1);
});

await test("every change is in the audit log with who made it", async () => {
  const rows = await sql`select u.username, count(*)::int n from activity a join users u on u.id = a.user_id group by u.username`;
  const by = Object.fromEntries(rows.map((r) => [r.username, r.n]));
  for (const u of ["owner", "staff1", "staff2", "staff3"]) assert.ok(by[u] > 0, `no activity for ${u}`);
});

await test("bookings, payments and balances add up in the database", async () => {
  const bad = await sql`
    select b.code from bookings b
    left join (select booking_id, sum(case when kind = 'refund' then -amount_paise else amount_paise end) paid
               from payments where status = 'received' group by booking_id) p on p.booking_id = b.id
    where coalesce(p.paid, 0) > b.total_paise + b.cancel_charge_paise`;
  assert.equal(bad.length, 0, `overpaid: ${bad.map((b) => b.code)}`);
  const overlaps = await sql`
    select a.code from bookings a join bookings b on a.room_id = b.room_id and a.id < b.id and a.stay && b.stay
    where a.status <> 'cancelled' and b.status <> 'cancelled'`;
  assert.equal(overlaps.length, 0);
});

console.log(`\n${passed} passed`);
await sql.end();
