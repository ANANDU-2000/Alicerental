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
    const { __form, ...headers } = extra;
    const res = await fetch(BASE + path, {
      method,
      headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), origin, cookie, ...headers },
      body: __form ?? (body !== undefined ? JSON.stringify(body) : undefined),
      redirect: "manual",
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const type = res.headers.get("content-type") ?? "";
    const data = type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, type };
  };
}
// A 1x1 PNG, used as a stand-in guest ID photo.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
/** Uploads a file with the same signed-in client (multipart form). */
async function upload(call, kind, refId, buf = PNG, mime = "image/png") {
  // The client keeps its cookie inside; borrow it through a harmless request's headers.
  const fd = new FormData();
  fd.set("kind", kind);
  if (refId) fd.set("refId", String(refId));
  fd.set("file", new Blob([buf], { type: mime }), "id.png");
  return call("POST", "/api/files", undefined, { __form: fd });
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
  assert.equal((await anon("GET", "/api/bookings/1/pdf")).status, 401);
  const x = await owner("POST", "/api/bookings", {}, { origin: "https://evil.example" });
  assert.equal(x.status, 403);
});

await test("login: wrong password refused, right one accepted", async () => {
  assert.equal((await anon("POST", "/api/auth/login", { username: "owner", password: "nope-nope" })).status, 401);
  const c = client();
  assert.equal((await c("POST", "/api/auth/login", { username: "OWNER", password: "owner-pass-1" })).status, 200);
  assert.equal((await c("GET", "/api/auth/me")).data.user.role, "owner");
});


const B = (o) => ({ ac: true, adults: 2, ...o });
let rooms;
await test("seven rooms 01–07: 3 ground floor, 4 first floor", async () => {
  rooms = (await owner("GET", "/api/rooms")).data.rooms;
  assert.equal(rooms.length, 7);
  assert.deepEqual(rooms.map((r) => r.number), ["01", "02", "03", "04", "05", "06", "07"]);
  assert.equal(rooms.filter((r) => r.floor === 0).length, 3);
  assert.equal(rooms.filter((r) => r.floor === 1).length, 4);
  for (const n of ["01", "02", "03", "04", "05", "06", "07"]) ids["r" + n] = rooms.find((r) => r.number === n);
});

await test("AC booking with cash advance: total uses the AC price snapshot", async () => {
  const r = await owner("POST", "/api/bookings", B({ clientRef: (ids.ref1 = uuid()), roomId: ids.r01.id, checkIn: today, checkOut: add(today, 2), guestName: "Anil Kumar", guestPhone: "+91 98470 12345", advance: { amountPaise: 100000, method: "cash", reference: null, verified: true } }));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  ids.b1 = r.data.id;
  const d = (await owner("GET", `/api/bookings/${ids.b1}`)).data;
  assert.equal(d.booking.units, 2);
  assert.equal(d.booking.ac, true);
  assert.equal(d.booking.total_paise, 400000);
  assert.equal(d.summary.paid, 100000);
  assert.equal(d.summary.balance, 300000);
  assert.match(d.payments[0].receipt_no, /^R\d{5}$/);
});

await test("Non-AC booking with extra bed and extra adult charges", async () => {
  const pr = await owner("PUT", "/api/settings", { pricing: { baseOccupancy: 2, extraBedPaise: 50000, extraGuestPaise: 30000, confirmed: true } });
  assert.equal(pr.status, 200, JSON.stringify(pr.data));
  const r = await owner("POST", "/api/bookings", { roomId: ids.r04.id, ac: false, adults: 4, children: 1, extraBeds: 1, checkIn: add(today, 5), checkOut: add(today, 7), guestName: "Family Trip" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const d = (await owner("GET", `/api/bookings/${r.data.id}`)).data.booking;
  assert.equal(d.rate_paise, 150000);
  assert.equal(d.room_charge_paise, 300000);
  assert.equal(d.bed_charge_paise, 100000);
  assert.equal(d.guest_charge_paise, 60000); // 4 adults − 2 in price − 1 on the extra bed = 1 extra adult × 2 nights
  assert.equal(d.total_paise, 460000);
  await owner("PUT", "/api/settings", { pricing: { baseOccupancy: 2, extraBedPaise: 0, extraGuestPaise: 0, confirmed: false } });
});

await test("cash must be confirmed in hand; UPI without verification is saved as pending and doesn't count", async () => {
  const cash = await owner("POST", "/api/bookings", B({ roomId: ids.r02.id, checkIn: today, checkOut: add(today, 1), guestName: "X", advance: { amountPaise: 100, method: "cash", verified: false } }));
  assert.equal(cash.status, 400);
  const r = await owner("POST", "/api/bookings", B({ roomId: ids.r05.id, checkIn: add(today, 8), checkOut: add(today, 9), guestName: "Upi Guest", advance: { amountPaise: 50000, method: "upi", reference: "UTR555", verified: false } }));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  ids.bUpi = r.data.id;
  let d = (await owner("GET", `/api/bookings/${ids.bUpi}`)).data;
  assert.equal(d.payments[0].status, "pending");
  assert.equal(d.summary.paid, 0);
  assert.equal(d.summary.pending, 50000);
  const pend = (await owner("GET", "/api/payments")).data.pending;
  assert.ok(pend.some((p) => p.booking_id === ids.bUpi));
  assert.equal((await owner("POST", `/api/payments/${d.payments[0].id}/verify`, { received: true })).status, 200);
  assert.equal((await owner("POST", `/api/payments/${d.payments[0].id}/verify`, { received: true })).status, 409);
  d = (await owner("GET", `/api/bookings/${ids.bUpi}`)).data;
  assert.equal(d.summary.paid, 50000);
  assert.equal(d.payments[0].status, "received");
});

await test("same clientRef does not create a duplicate", async () => {
  const r = await owner("POST", "/api/bookings", B({ clientRef: ids.ref1, roomId: ids.r01.id, checkIn: today, checkOut: add(today, 2), guestName: "Anil Kumar" }));
  assert.equal(r.data.id, ids.b1);
  assert.equal(r.data.duplicate, true);
});

await test("overlapping booking is refused; back-to-back is allowed", async () => {
  const o = await owner("POST", "/api/bookings", B({ roomId: ids.r01.id, checkIn: add(today, 1), checkOut: add(today, 3), guestName: "Overlap" }));
  assert.equal(o.status, 409);
  assert.equal(o.data.code, "overlap");
  const a = await owner("POST", "/api/bookings", B({ roomId: ids.r01.id, checkIn: add(today, 2), checkOut: add(today, 4), guestName: "Next Guest" }));
  assert.equal(a.status, 200, JSON.stringify(a.data));
  ids.b2 = a.data.id;
});

await test("10 requests for the same room at the same moment: exactly one wins", async () => {
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => owner("POST", "/api/bookings", B({ roomId: ids.r02.id, checkIn: add(today, 10), checkOut: add(today, 12), guestName: `Race ${i}` }))));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 9);
});

await test("invalid dates, missing name and bad GSTIN are rejected", async () => {
  assert.equal((await owner("POST", "/api/bookings", B({ roomId: ids.r03.id, checkIn: add(today, 5), checkOut: add(today, 5), guestName: "A" }))).status, 400);
  assert.equal((await owner("POST", "/api/bookings", B({ roomId: ids.r03.id, checkIn: "2026-02-30", checkOut: add(today, 5), guestName: "A" }))).status, 400);
  assert.equal((await owner("POST", "/api/bookings", B({ roomId: ids.r03.id, checkIn: add(today, 5), checkOut: add(today, 6), guestName: "  " }))).status, 400);
  assert.equal((await owner("POST", "/api/bookings", B({ roomId: ids.r03.id, checkIn: add(today, 5), checkOut: add(today, 70), guestName: "Long" }))).status, 400);
  assert.equal((await owner("POST", "/api/bookings", B({ roomId: ids.r03.id, checkIn: add(today, 5), checkOut: add(today, 6), guestName: "Co", companyName: "Acme", companyGstin: "BAD" }))).status, 400);
  assert.equal((await owner("POST", "/api/bookings", B({ roomId: ids.r03.id, checkIn: add(today, 5), checkOut: add(today, 6), guestName: "Nobody", adults: 0 }))).status, 400);
});

await test("availability reports booked rooms with both prices", async () => {
  const a = (await owner("GET", `/api/availability?from=${today}&to=${add(today, 1)}`)).data.rooms;
  assert.equal(a.find((r) => r.id === ids.r01.id).available, false);
  const r3 = a.find((r) => r.id === ids.r03.id);
  assert.equal(r3.available, true);
  assert.equal(r3.rate_ac_paise, 200000);
  assert.equal(r3.rate_nonac_paise, 150000);
});

await test("changing a room price does not change existing bookings; stale edit refused", async () => {
  const r = await owner("PATCH", `/api/rooms/${ids.r01.id}`, { version: ids.r01.version, number: "01", floor: 0, rateAcPaise: 250000, rateNonAcPaise: 150000, status: "active" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const d = (await owner("GET", `/api/bookings/${ids.b1}`)).data.booking;
  assert.equal(d.rate_paise, 200000);
  assert.equal(d.total_paise, 400000);
  const stale = await owner("PATCH", `/api/rooms/${ids.r01.id}`, { version: ids.r01.version, number: "01", floor: 0, rateAcPaise: 260000, rateNonAcPaise: 150000, status: "active" });
  assert.equal(stale.status, 409);
});

await test("editing a booking with an old version is refused, and the audit log keeps before and after", async () => {
  const d = (await owner("GET", `/api/bookings/${ids.b2}`)).data.booking;
  const body = { version: d.version, roomId: d.room_id, ac: d.ac, checkIn: d.check_in, checkOut: d.check_out, ratePaise: d.rate_paise, guestName: "Next Guest", guestPhone: "9847000000", adults: 3 };
  assert.equal((await owner("PATCH", `/api/bookings/${ids.b2}`, body)).status, 200);
  assert.equal((await owner("PATCH", `/api/bookings/${ids.b2}`, { ...body, guestName: "Other staff" })).status, 409);
  const log = (await owner("GET", "/api/audit?entity=booking")).data.items.find((a) => a.entity_id === String(ids.b2) && a.action === "booking.updated");
  assert.ok(log, "audit entry for the edit");
  assert.equal(log.before.adults, 2);
  assert.equal(log.after.adults, 3);
});

await test("check-in needs a clean room; check-out marks it for cleaning", async () => {
  let room = (await owner("GET", "/api/rooms")).data.rooms.find((r) => r.id === ids.r01.id);
  assert.equal((await owner("POST", `/api/rooms/${ids.r01.id}/cleaning`, { version: room.version, to: "needs_cleaning" })).status, 200);
  let d = (await owner("GET", `/api/bookings/${ids.b1}`)).data.booking;
  const blocked = await owner("POST", `/api/bookings/${ids.b1}/checkin`, { version: d.version });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.code, "not_ready");
  room = (await owner("GET", "/api/rooms")).data.rooms.find((r) => r.id === ids.r01.id);
  assert.equal((await owner("POST", `/api/rooms/${ids.r01.id}/cleaning`, { version: room.version, to: "ready" })).status, 200);
  d = (await owner("GET", `/api/bookings/${ids.b1}`)).data.booking;
  // The guest ID is asked for: no photo and no reason means no check-in.
  const noId = await owner("POST", `/api/bookings/${ids.b1}/checkin`, { version: d.version });
  assert.equal(noId.status, 409);
  assert.equal(noId.data.code, "id_required");
  const up = await upload(owner, "guest_id", ids.b1);
  assert.equal(up.status, 200, JSON.stringify(up.data));
  ids.idFile = up.data.id;
  const ci = await owner("POST", `/api/bookings/${ids.b1}/checkin`, { version: d.version, idType: "aadhaar", idLast4: "4821" });
  assert.equal(ci.status, 200, JSON.stringify(ci.data));
  const withId = (await owner("GET", `/api/bookings/${ids.b1}`)).data;
  assert.equal(withId.idFiles.length, 1);
  assert.equal(withId.booking.id_type, "aadhaar");
  assert.match(withId.booking.id_proof, /xx4821/);
  const p = await owner("POST", `/api/bookings/${ids.b1}/payments`, { clientRef: uuid(), kind: "partial", method: "cash", amountPaise: 50000, verified: true });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  const s = (await owner("GET", `/api/bookings/${ids.b1}`)).data;
  assert.equal(s.summary.paid, 150000);
  // A payment bigger than what is still due is refused, not stored.
  const over = await owner("POST", `/api/bookings/${ids.b1}/payments`, { clientRef: uuid(), kind: "partial", method: "upi", amountPaise: s.summary.balance + 100, verified: false });
  assert.equal(over.status, 400);
  assert.equal(over.data.code, "overpayment");
  // Leaving on the arrival day bills one night.
  const q = (await owner("GET", `/api/bookings/${ids.b1}/checkout`)).data;
  assert.equal(q.units, 1);
  assert.equal(q.total, 200000);
  assert.equal(q.balance, 50000);
  const no = await owner("POST", `/api/bookings/${ids.b1}/checkout`, { version: s.booking.version });
  assert.equal(no.status, 409);
  assert.equal(no.data.code, "balance_due");
  assert.equal((await owner("POST", `/api/bookings/${ids.b1}/payments`, { clientRef: uuid(), kind: "final", method: "bank", amountPaise: 50000, verified: true })).status, 200);
  const v = (await owner("GET", `/api/bookings/${ids.b1}`)).data.booking.version;
  assert.equal((await owner("POST", `/api/bookings/${ids.b1}/checkout`, { version: v })).status, 200);
  const after = (await owner("GET", `/api/bookings/${ids.b1}`)).data;
  assert.equal(after.booking.status, "checked_out");
  assert.equal(after.booking.total_paise, 200000);
  assert.equal(after.summary.balance, 0);
  room = (await owner("GET", "/api/rooms")).data.rooms.find((r) => r.id === ids.r01.id);
  assert.equal(room.cleaning_status, "needs_cleaning");
  const hist = (await owner("GET", `/api/rooms/${ids.r01.id}/cleaning`)).data;
  assert.ok(JSON.stringify(hist).includes("needs_cleaning"));
});

await test("closed bookings cannot be edited", async () => {
  const d = (await owner("GET", `/api/bookings/${ids.b1}`)).data.booking;
  const r = await owner("PATCH", `/api/bookings/${ids.b1}`, { version: d.version, roomId: d.room_id, ac: true, checkIn: d.check_in, checkOut: d.check_out, ratePaise: 1, guestName: "Hack", adults: 2 });
  assert.equal(r.status, 409);
});

await test("bill numbers: issued once, reissue keeps the old one; PDFs in 80 mm, 58 mm, A4, A5", async () => {
  const a = await owner("POST", `/api/bookings/${ids.b1}/bills`, { kind: "guest" });
  const b = await owner("POST", `/api/bookings/${ids.b1}/bills`, { kind: "guest" });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  assert.match(a.data.number, /^B\d{2}-\d{4}$/);
  assert.equal(b.data.number, a.data.number);
  const re = await owner("POST", `/api/bookings/${ids.b1}/bills`, { kind: "guest", reissueReason: "Name spelling" });
  assert.notEqual(re.data.number, a.data.number);
  const bills = (await owner("GET", `/api/bookings/${ids.b1}`)).data.bills;
  assert.equal(bills.length, 2);
  assert.equal(bills.filter((x) => !x.superseded_at).length, 1);
  for (const size of ["80", "58", "a4", "a5"]) {
    const r = await owner("GET", `/api/bookings/${ids.b1}/pdf?type=bill&size=${size}`);
    assert.equal(r.status, 200, size);
    assert.match(r.type, /application\/pdf/);
    assert.equal(r.data.subarray(0, 5).toString(), "%PDF-");
  }
  const pid = (await owner("GET", `/api/bookings/${ids.b1}`)).data.payments[0].id;
  const rc = await owner("GET", `/api/bookings/${ids.b1}/pdf?type=receipt&size=58&payment=${pid}`);
  assert.equal(rc.status, 200);
  const doc = (await owner("GET", `/api/bookings/${ids.b1}/document?type=bill`)).data;
  assert.equal(doc.number, re.data.number);
  assert.ok(!JSON.stringify(doc.blocks).match(/GST\s*\d|CGST|SGST/), "no invented tax lines");
  const grid = Object.fromEntries(doc.blocks.filter((x) => x.t === "grid").flatMap((x) => x.pairs));
  assert.match(grid["Room"], /^01, Ground floor$/, "room shows its floor");
  assert.ok(doc.blocks.some((x) => x.t === "title" && x.text === "BILL" && x.left === `Bill No: ${doc.number}`), "title row carries the bill number");
  const items = doc.blocks.find((x) => x.t === "table" && x.cols[1].h === "Particulars");
  assert.deepEqual(items.cols.map((c) => c.h), ["Sl", "Particulars", "Days", "Rate", "Amount"], "particulars table columns");
  assert.ok(doc.blocks.some((x) => x.t === "words" && /^Rupees .+ Only$/.test(x.text)), "amount in words");
  const pays = doc.blocks.find((x) => x.t === "table" && x.cols[0].h === "Date");
  assert.ok(pays.rows.every((r) => r[3] === "Owner (S001, Owner)"), "each payment names who received it");
  assert.ok(doc.blocks.some((x) => x.t === "center" && /Computer generated bill/.test(x.text)), "footer note");
  assert.ok(doc.blocks.some((x) => x.t === "center" && /^Prepared by: .*\(S001, Owner\)$/.test(x.text)), "bill names who made it");
  assert.ok(!JSON.stringify(doc.blocks).includes("GSTIN"), "no GSTIN line when none is set");
  assert.equal((await owner("POST", `/api/bookings/${ids.b1}/bills`, { kind: "invoice" })).status, 400);
});

await test("company booking gets an A4 invoice with its own number", async () => {
  const r = await owner("POST", "/api/bookings", B({ roomId: ids.r06.id, checkIn: add(today, 14), checkOut: add(today, 15), guestName: "Ravi Menon", companyName: "Acme Logistics", companyGstin: "32ABCDE1234F1Z5" }));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const inv = await owner("POST", `/api/bookings/${r.data.id}/bills`, { kind: "invoice" });
  assert.match(inv.data.number, /^INV\d{2}-\d{4}$/);
  const pdf = await owner("GET", `/api/bookings/${r.data.id}/pdf?type=invoice&size=a4`);
  assert.equal(pdf.status, 200);
});

await test("cancellation with charge and refund; no-show only from the arrival date", async () => {
  const b = await owner("POST", "/api/bookings", B({ roomId: ids.r03.id, checkIn: add(today, 20), checkOut: add(today, 22), guestName: "Cancel Me", advance: { amountPaise: 100000, method: "cash", verified: true } }));
  ids.b3 = b.data.id;
  const v = (await owner("GET", `/api/bookings/${ids.b3}`)).data.booking.version;
  assert.equal((await owner("POST", `/api/bookings/${ids.b3}/cancel`, { version: v, type: "no_show" })).status, 400);
  assert.equal((await owner("POST", `/api/bookings/${ids.b3}/cancel`, { version: v, reason: "Plans changed", chargePaise: 20000 })).status, 200);
  let d = (await owner("GET", `/api/bookings/${ids.b3}`)).data;
  assert.equal(d.summary.balance, -80000);
  assert.equal((await owner("POST", `/api/bookings/${ids.b3}/payments`, { kind: "refund", method: "cash", amountPaise: 200000, verified: true })).status, 400);
  assert.equal((await owner("POST", `/api/bookings/${ids.b3}/payments`, { kind: "refund", method: "cash", amountPaise: 80000, verified: true })).status, 200);
  d = (await owner("GET", `/api/bookings/${ids.b3}`)).data;
  assert.equal(d.summary.balance, 0);
  assert.equal((await owner("POST", "/api/bookings", B({ roomId: ids.r03.id, checkIn: add(today, 20), checkOut: add(today, 22), guestName: "Rebook" }))).status, 200);
  const ns = await owner("POST", "/api/bookings", B({ roomId: ids.r07.id, checkIn: today, checkOut: add(today, 1), guestName: "Never Came" }));
  const nv = (await owner("GET", `/api/bookings/${ns.data.id}`)).data.booking.version;
  assert.equal((await owner("POST", `/api/bookings/${ns.data.id}/cancel`, { version: nv, type: "no_show" })).status, 200);
  assert.equal((await owner("GET", `/api/bookings/${ns.data.id}`)).data.booking.cancel_type, "no_show");
});

await test("history search finds bookings by name, phone, code, bill number and receipt", async () => {
  const byName = (await owner("GET", "/api/history?q=anil")).data.bookings;
  assert.ok(byName.some((b) => b.id === ids.b1));
  assert.ok((await owner("GET", "/api/history?q=12345")).data.bookings.some((b) => b.id === ids.b1));
  assert.ok((await owner("GET", `/api/history?q=${byName[0].code}`)).data.bookings.some((b) => b.id === ids.b1));
  const d = (await owner("GET", `/api/bookings/${ids.b1}`)).data;
  assert.ok((await owner("GET", `/api/history?q=${d.bills[0].number}`)).data.bookings.some((b) => b.id === ids.b1));
  assert.ok((await owner("GET", `/api/history?q=${d.payments[0].receipt_no}`)).data.bookings.some((b) => b.id === ids.b1));
  assert.ok((await owner("GET", "/api/history?q=UTR555")).data.bookings.some((b) => b.id === ids.bUpi));
});

await test("expenses: add, edit with version check, soft delete with reason, restore", async () => {
  const e = await owner("POST", "/api/expenses", { clientRef: uuid(), title: "Cleaning supplies", category: "cleaning", amountPaise: 45000, spentOn: today, method: "cash", notes: null });
  assert.equal(e.status, 200, JSON.stringify(e.data));
  const list = (await owner("GET", `/api/expenses?from=${today}&to=${today}`)).data;
  const item = list.items.find((x) => x.id === e.data.id);
  assert.equal(list.total, 45000);
  assert.equal((await owner("PATCH", `/api/expenses/${item.id}`, { version: item.version, title: "Cleaning supplies", category: "cleaning", amountPaise: 50000, spentOn: today, method: "cash" })).status, 200);
  assert.equal((await owner("PATCH", `/api/expenses/${item.id}`, { version: item.version, title: "X", category: "cleaning", amountPaise: 1, spentOn: today, method: "cash" })).status, 409);
  const v2 = (await owner("GET", `/api/expenses?from=${today}&to=${today}`)).data.items[0].version;
  assert.equal((await owner("POST", `/api/expenses/${item.id}/delete`, { version: v2 })).status, 400);
  assert.equal((await owner("POST", `/api/expenses/${item.id}/delete`, { version: v2, reason: "Entered twice" })).status, 200);
  assert.equal((await owner("GET", `/api/expenses?from=${today}&to=${today}`)).data.total, 0);
  const del = (await owner("GET", `/api/expenses?from=${today}&to=${today}&deleted=1`)).data.items[0];
  assert.equal(del.delete_reason, "Entered twice");
  assert.equal((await owner("POST", `/api/expenses/${item.id}/delete`, { version: del.version, restore: true })).status, 200);
  assert.equal((await owner("GET", `/api/expenses?from=${today}&to=${today}`)).data.total, 50000);
  assert.equal((await owner("POST", "/api/expenses", { title: "Future", category: "other", amountPaise: 100, spentOn: add(today, 2), method: "cash" })).status, 400);
});

await test("daily closing: opening cash, expected cash, close, then only adjustments", async () => {
  assert.equal((await owner("POST", "/api/closing", { action: "opening", day: today, amountPaise: 200000 })).status, 200);
  const s = (await owner("GET", `/api/closing?day=${today}`)).data;
  assert.equal(s.opening, 200000);
  assert.equal(s.cash.expectedClosing, s.opening + s.cash.received - s.cash.refunds - s.cash.expenses + s.cash.adjustments);
  assert.equal(s.cash.expenses, 50000);
  assert.equal((await owner("POST", "/api/closing", { action: "close", day: today, note: "Counted" })).status, 200);
  assert.equal((await owner("POST", "/api/closing", { action: "close", day: today })).status, 409);
  assert.equal((await owner("POST", "/api/closing", { action: "opening", day: today, amountPaise: 1 })).status, 409);
  assert.equal((await owner("POST", "/api/closing", { action: "adjust", day: today, kind: "withdrawal", amountPaise: 10000, reason: "Owner took cash" })).status, 200);
  const after = (await owner("GET", `/api/closing?day=${today}`)).data;
  assert.ok(after.closed);
  assert.equal(after.cash.adjustments, -10000);
  assert.equal((await owner("POST", "/api/closing", { action: "opening", day: add(today, 1), amountPaise: 1 })).status, 400);
});

await test("dashboard and payments totals agree, and count verified money only", async () => {
  const d = (await owner("GET", "/api/dashboard")).data;
  const p = (await owner("GET", "/api/payments")).data;
  assert.equal(d.rooms.total, 7);
  assert.equal(d.money.net, p.totals.net);
  assert.equal(p.totals.cash + p.totals.upi + p.totals.bank + p.totals.other, p.totals.net);
  const m = (await owner("GET", `/api/reports/monthly?month=${today.slice(0, 7)}`)).data;
  assert.ok(m.collections.net >= p.totals.net);
  const csv = await owner("GET", `/api/reports/export?type=payments&from=${today}&to=${today}`);
  assert.equal(csv.status, 200);
  assert.match(csv.data.toString(), /receipt/i);
});

await test("reception staff: bookings yes; prices, voids, backups, settings, staff no", async () => {
  const add1 = await owner("POST", "/api/users", { name: "Reena", username: "reena", password: "staff-pass-1", role: "staff", permissions: { dashboard: ["view"], rooms: ["view"], cleaning: ["view", "edit"], bookings: ["view", "create", "edit", "cancel"], checkin: ["edit"], payments: ["view", "create", "edit"], bills: ["view", "create"], expenses: ["view", "create"] } });
  assert.equal(add1.status, 200, JSON.stringify(add1.data));
  assert.match(add1.data.staffId, /^S\d{3}$/);
  assert.equal((await staff("POST", "/api/auth/login", { username: "reena", password: "staff-pass-1" })).status, 200);
  const room = (await staff("GET", "/api/rooms")).data.rooms[0];
  assert.equal((await staff("PATCH", `/api/rooms/${room.id}`, { version: room.version, number: room.number, floor: room.floor, rateAcPaise: 100, rateNonAcPaise: 100, status: "active" })).status, 403);
  assert.equal((await staff("GET", "/api/backup")).status, 403);
  assert.equal((await staff("POST", "/api/payments/1/void", { reason: "test" })).status, 403);
  assert.equal((await staff("PUT", "/api/settings", { stay: { billingMode: "hours24", checkInTime: "12:00", checkOutTime: "11:00", graceMinutes: 0 } })).status, 403);
  assert.equal((await staff("POST", "/api/users", { name: "X", username: "xxx", password: "xxxxxxxx1", role: "staff" })).status, 403);
  assert.equal((await staff("GET", "/api/reports/monthly")).status, 403);
  assert.equal((await staff("POST", "/api/bookings", B({ roomId: ids.r02.id, checkIn: add(today, 30), checkOut: add(today, 31), guestName: "Staff Made" }))).status, 200);
  assert.equal((await staff("POST", "/api/bookings", B({ roomId: ids.r02.id, checkIn: add(today, 32), checkOut: add(today, 33), guestName: "Special", ratePaise: 100000 }))).status, 403);
  const s = (await owner("GET", "/api/audit?q=Staff Made")).data.items[0];
  assert.match(s.staff_id, /^S\d{3}$/);
});

await test("guest ID photos: reception can see them, cleaning staff can't, and each view is logged", async () => {
  const seen = await staff("GET", `/api/files/${ids.idFile}`);
  assert.equal(seen.status, 200);
  assert.match(seen.type, /image\/png/);
  const cl = client();
  assert.equal((await owner("POST", "/api/users", { name: "Mini", username: "mini", password: "clean-pass-2", role: "staff", permissions: { dashboard: ["view"], rooms: ["view"], cleaning: ["view", "edit"] } })).status, 200);
  assert.equal((await cl("POST", "/api/auth/login", { username: "mini", password: "clean-pass-2" })).status, 200);
  assert.equal((await cl("GET", `/api/files/${ids.idFile}`)).status, 403);
  assert.equal((await upload(cl, "guest_id", ids.b1)).status, 403);
  const [{ n }] = await sql`select count(*)::int as n from activity where action = 'guest_id.viewed'`;
  assert.ok(n >= 1);
});

await test("check-in can skip the ID only with a reason, and the reason is saved", async () => {
  const b = await owner("POST", "/api/bookings", B({ roomId: ids.r03.id, checkIn: today, checkOut: add(today, 1), guestName: "Skip Guest" }));
  assert.equal(b.status, 200, JSON.stringify(b.data));
  let v = (await owner("GET", `/api/bookings/${b.data.id}`)).data.booking.version;
  const room = (await owner("GET", "/api/rooms")).data.rooms.find((r) => r.id === ids.r03.id);
  if (room.cleaning_status !== "ready") await owner("POST", `/api/rooms/${room.id}/cleaning`, { version: room.version, to: "ready" });
  assert.equal((await staff("POST", `/api/bookings/${b.data.id}/checkin`, { version: v, foreignGuest: true })).status, 409);
  v = (await owner("GET", `/api/bookings/${b.data.id}`)).data.booking.version;
  const ok = await staff("POST", `/api/bookings/${b.data.id}/checkin`, { version: v, idSkipReason: "Will send later" });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const bk = (await owner("GET", `/api/bookings/${b.data.id}`)).data.booking;
  assert.equal(bk.id_skip_reason, "Will send later");
  const dash = (await owner("GET", "/api/dashboard")).data;
  assert.ok(dash.idMissing.some((x) => x.id === b.data.id));
  const log = (await owner("GET", "/api/audit?q=Skip Guest")).data.items.find((x) => x.action === "booking.checked_in");
  assert.match(log.detail, /without ID \(Will send later\)/);
});

await test("staff expenses: own entries only, no totals, edit only their own on the same day", async () => {
  const mine = await staff("POST", "/api/expenses", { clientRef: uuid(), title: "Milk", category: "supplies", amountPaise: 6000, spentOn: today, method: "cash", notes: null });
  assert.equal(mine.status, 200, JSON.stringify(mine.data));
  const list = (await staff("GET", `/api/expenses?from=${today}&to=${today}`)).data;
  assert.equal(list.total, null);
  assert.equal(list.byCategory, null);
  assert.ok(list.items.every((x) => x.title === "Milk"));
  const item = list.items.find((x) => x.title === "Milk");
  assert.equal((await staff("PATCH", `/api/expenses/${item.id}`, { version: item.version, title: "Milk and sugar", category: "supplies", amountPaise: 8000, spentOn: today, method: "cash" })).status, 200);
  assert.equal((await staff("PATCH", `/api/expenses/${item.id}`, { version: item.version + 1, title: "Milk", category: "supplies", amountPaise: 8000, spentOn: add(today, -1), method: "cash" })).status, 403);
  const ownerItem = (await owner("GET", `/api/expenses?from=${today}&to=${today}`)).data.items.find((x) => x.title !== "Milk and sugar");
  assert.equal((await staff("PATCH", `/api/expenses/${ownerItem.id}`, { version: ownerItem.version, title: "Hacked", category: "other", amountPaise: 1, spentOn: today, method: "cash" })).status, 403);
  const full = (await owner("GET", `/api/expenses?from=${today}&to=${today}`)).data;
  assert.ok(full.total > 0);
  const log = (await owner("GET", "/api/audit?q=Milk")).data.items.find((x) => x.action === "expense.updated");
  assert.ok(log, "the staff edit shows in history");
});

await test("cleaning staff can change cleaning status but not make bookings", async () => {
  const cl = client();
  assert.equal((await owner("POST", "/api/users", { name: "Suma", username: "suma", password: "clean-pass-1", role: "staff", permissions: { dashboard: ["view"], rooms: ["view"], cleaning: ["view", "edit"] } })).status, 200);
  assert.equal((await cl("POST", "/api/auth/login", { username: "suma", password: "clean-pass-1" })).status, 200);
  const room = (await cl("GET", "/api/rooms")).data.rooms.find((r) => r.id === ids.r01.id);
  assert.equal((await cl("POST", `/api/rooms/${room.id}/cleaning`, { version: room.version, to: "ready" })).status, 200);
  assert.equal((await cl("POST", "/api/bookings", B({ roomId: ids.r03.id, checkIn: add(today, 50), checkOut: add(today, 51), guestName: "No" }))).status, 403);
  assert.equal((await cl("GET", "/api/payments")).status, 403);
});

await test("three staff working at once on different rooms all succeed", async () => {
  const s2 = client();
  await s2("POST", "/api/auth/login", { username: "reena", password: "staff-pass-1" });
  const res = await Promise.all([
    owner("POST", "/api/bookings", B({ roomId: ids.r05.id, checkIn: add(today, 60), checkOut: add(today, 61), guestName: "P1" })),
    staff("POST", "/api/bookings", B({ roomId: ids.r06.id, checkIn: add(today, 60), checkOut: add(today, 61), guestName: "P2" })),
    s2("POST", "/api/bookings", B({ roomId: ids.r07.id, checkIn: add(today, 60), checkOut: add(today, 61), guestName: "P3" })),
  ]);
  assert.deepEqual(res.map((r) => r.status), [200, 200, 200]);
});

await test("owner voids a wrong payment; the record is kept", async () => {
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
  assert.equal((await owner("PATCH", `/api/users/${reena.id}`, { version: reena.version, active: false })).status, 200);
  assert.equal((await staff("GET", "/api/dashboard")).status, 401);
});

await test("maintenance rooms cannot be booked", async () => {
  const r = (await owner("GET", "/api/rooms")).data.rooms.find((x) => x.number === "07");
  assert.equal((await owner("PATCH", `/api/rooms/${r.id}`, { version: r.version, number: "07", floor: 1, rateAcPaise: r.rate_ac_paise, rateNonAcPaise: r.rate_nonac_paise, status: "maintenance", maintenanceNote: "Painting" })).status, 200);
  assert.equal((await owner("POST", "/api/bookings", B({ roomId: r.id, checkIn: add(today, 3), checkOut: add(today, 4), guestName: "No" }))).status, 409);
});

await test("24-hour billing applies to new bookings only", async () => {
  const s = await owner("PUT", "/api/settings", { stay: { billingMode: "hours24", billingModeConfirmed: false, checkInTime: "12:00", checkOutTime: "11:00", graceMinutes: 60, floorsConfirmed: false } });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  const b = await owner("POST", "/api/bookings", B({ roomId: ids.r03.id, checkIn: add(today, 40), checkOut: add(today, 43), guestName: "Hourly" }));
  const d = (await owner("GET", `/api/bookings/${b.data.id}`)).data.booking;
  assert.equal(d.billing_mode, "hours24");
  assert.equal(d.units, 3);
  assert.equal((await owner("GET", `/api/bookings/${ids.b2}`)).data.booking.billing_mode, "nights");
  await owner("PUT", "/api/settings", { stay: { billingMode: "nights", billingModeConfirmed: false, checkInTime: "12:00", checkOutTime: "11:00", graceMinutes: 60, floorsConfirmed: false } });
});

await test("database refuses to delete records or rewrite the audit log", async () => {
  await assert.rejects(sql`delete from bookings where id = ${ids.b1}`);
  await assert.rejects(sql`delete from payments where booking_id = ${ids.b1}`);
  await assert.rejects(sql`delete from expenses`);
  await assert.rejects(sql`update activity set detail = 'changed'`);
  await assert.rejects(sql`delete from activity`);
});

await test("backup excludes passwords", async () => {
  const r = await owner("GET", "/api/backup");
  assert.equal(r.status, 200);
  const text = Buffer.isBuffer(r.data) ? r.data.toString() : JSON.stringify(r.data);
  assert.ok(!text.includes("password_hash"));
  assert.ok(!text.includes("scrypt"));
});

await test("demo reset is not available on the real system", async () => {
  assert.equal((await owner("POST", "/api/demo/reset")).status, 404);
});

await test("changing your own password signs out your other devices, not this one", async () => {
  const other = client();
  assert.equal((await other("POST", "/api/auth/login", { username: "owner", password: "owner-pass-1" })).status, 200);
  assert.equal((await other("GET", "/api/auth/me")).status, 200);
  assert.equal((await owner("POST", "/api/auth/password", { current: "owner-pass-1", next: "owner-pass-2" })).status, 200);
  assert.equal((await owner("GET", "/api/auth/me")).status, 200);
  assert.equal((await other("GET", "/api/auth/me")).status, 401);
  assert.equal((await anon("POST", "/api/auth/login", { username: "owner", password: "owner-pass-1" })).status, 401);
  assert.equal((await owner("POST", "/api/auth/password", { current: "owner-pass-2", next: "owner-pass-1" })).status, 200);
});

await test("login is rate limited after repeated failures", async () => {
  const c = client();
  for (let i = 0; i < 8; i++) await c("POST", "/api/auth/login", { username: "ratelimit", password: "wrong-pass" });
  assert.equal((await c("POST", "/api/auth/login", { username: "ratelimit", password: "wrong-pass" })).status, 429);
});

await sql.end();
console.log(`\n${passed} passed${process.exitCode ? ", some failed" : ""}`);
