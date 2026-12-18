// Daily closing against the actual transactions. Builds one busy day (cash, UPI, bank, a pending
// UPI, a voided payment, a cancellation refund, expenses including a deleted one, an owner
// withdrawal), then checks the closing screen's numbers two ways: against totals worked out by
// hand, and against sums read straight from the payment and expense rows.
// Run against a server whose DATABASE_URL points at a THROWAWAY, freshly migrated database:
//   BASE_URL=http://localhost:3100 SETUP_TOKEN=... DATABASE_URL=... node scripts/closing-reconcile-test.mjs
import postgres from "postgres";
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const origin = new URL(BASE).origin;
let cookie = "";
async function owner(method, path, body) {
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
}
const ok = async (p) => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const add = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const rs = (p) => `₹${(p / 100).toLocaleString("en-IN")}`;

console.log("Daily closing reconciliation against", BASE, "for", today);
await ok(owner("POST", "/api/setup", { setupToken: process.env.SETUP_TOKEN, name: "Owner", username: "owner", password: "owner-pass-1" }));
await ok(owner("POST", "/api/auth/login", { username: "owner", password: "owner-pass-1" }));
const rooms = (await ok(owner("GET", "/api/rooms"))).rooms;
const book = (i, nights, extra = {}, start = today) =>
  ok(owner("POST", "/api/bookings", { ac: true, adults: 2, roomId: rooms[i].id, checkIn: start, checkOut: add(start, nights), guestName: `Guest ${i + 1}`, ...extra }));
const pay = (id, body) => ok(owner("POST", `/api/bookings/${id}/payments`, { kind: "partial", ...body }));

await ok(owner("POST", "/api/closing", { action: "opening", day: today, amountPaise: 500000 }));               // opening ₹5,000
const a = await book(0, 3, { advance: { amountPaise: 300000, method: "cash", verified: true } });            // cash ₹3,000
await pay(a.id, { method: "upi", amountPaise: 150000, reference: "UTR1001", verified: true });              // UPI ₹1,500
const b = await book(1, 2);
await pay(b.id, { method: "upi", amountPaise: 200000, reference: "UTR1002", verified: false });             // UPI ₹2,000 not yet seen: pending
await pay(b.id, { method: "bank", amountPaise: 100000, reference: "NEFT77", verified: true });              // bank ₹1,000
const c = await book(2, 2, { advance: { amountPaise: 250000, method: "cash", verified: true } });            // cash ₹2,500 ...
const cPay = (await ok(owner("GET", `/api/bookings/${c.id}`))).payments[0];
await ok(owner("POST", `/api/payments/${cPay.id}/void`, { reason: "Entered on the wrong booking" }));        // ... voided
const d = await book(3, 2, { advance: { amountPaise: 100000, method: "cash", verified: true } }, add(today, 10)); // cash ₹1,000
const dv = (await ok(owner("GET", `/api/bookings/${d.id}`))).booking.version;
await ok(owner("POST", `/api/bookings/${d.id}/cancel`, { version: dv, reason: "Plans changed", chargePaise: 20000 }));
await pay(d.id, { kind: "refund", method: "cash", amountPaise: 80000, verified: true });                      // cash refund ₹800
await ok(owner("POST", "/api/expenses", { clientRef: crypto.randomUUID(), title: "Detergent", category: "cleaning", amountPaise: 45000, spentOn: today, method: "cash", notes: null }));
await ok(owner("POST", "/api/expenses", { clientRef: crypto.randomUUID(), title: "Electricity", category: "electricity", amountPaise: 30000, spentOn: today, method: "upi", notes: null }));
const gone = await ok(owner("POST", "/api/expenses", { clientRef: crypto.randomUUID(), title: "Typed twice", category: "other", amountPaise: 99900, spentOn: today, method: "cash", notes: null }));
const gv = (await ok(owner("GET", `/api/expenses?from=${today}&to=${today}`))).items.find((x) => x.id === gone.id).version;
await ok(owner("POST", `/api/expenses/${gone.id}/delete`, { version: gv, reason: "Entered twice" }));
await ok(owner("POST", "/api/closing", { action: "adjust", day: today, kind: "withdrawal", amountPaise: 100000, reason: "Owner took cash to the bank" }));

const s = await ok(owner("GET", `/api/closing?day=${today}`));

// 1. Against totals worked out by hand.
const hand = {
  "cash received": [s.cash.received, 400000],           // 3,000 + 1,000; the voided 2,500 is left out
  "cash refunds": [s.cash.refunds, 80000],
  "cash expenses": [s.cash.expenses, 45000],             // the deleted ₹999 is left out
  "cash adjustments": [s.cash.adjustments, -100000],
  "expected cash in drawer": [s.cash.expectedClosing, 675000], // 5,000 + 4,000 − 800 − 450 − 1,000
  "UPI received": [s.digital.upi, 150000],               // the unverified ₹2,000 is left out
  "bank received": [s.digital.bank, 100000],
  "collected today (net of refunds)": [s.collectedTotal, 570000],
  "waiting for verification": [s.pendingVerification, 200000],
  "expenses total": [s.expenses.total, 75000],
};
for (const [k, [got, want]] of Object.entries(hand)) {
  assert.equal(got, want, `${k}: closing says ${rs(got)}, should be ${rs(want)}`);
  console.log(`  ✓ ${k.padEnd(34)} ${rs(got)}`);
}

// 2. Against the raw rows, summed independently of the closing code.
const [raw] = await sql`
  select
    coalesce(sum(amount_paise) filter (where method = 'cash' and kind <> 'refund'), 0)::int as cash_in,
    coalesce(sum(amount_paise) filter (where method = 'cash' and kind = 'refund'), 0)::int as cash_out,
    coalesce(sum(case when kind = 'refund' then -amount_paise else amount_paise end), 0)::int as net
  from payments where not voided and status = 'received' and (received_at at time zone 'Asia/Kolkata')::date = ${today}::date`;
const [exp] = await sql`select coalesce(sum(amount_paise), 0)::int as total from expenses where deleted_at is null and spent_on = ${today}`;
assert.equal(s.cash.received, raw.cash_in);
assert.equal(s.cash.refunds, raw.cash_out);
assert.equal(s.collectedTotal, raw.net);
assert.equal(s.expenses.total, exp.total);
console.log("  ✓ closing figures equal the sums of the payment and expense rows");

// 3. Closing freezes the day; a later change shows as an adjustment, the snapshot keeps what was counted.
await ok(owner("POST", "/api/closing", { action: "close", day: today, note: "Counted ₹6,750 in the drawer" }));
const [cd] = await sql`select snapshot from cash_days where day = ${today}`;
assert.equal(cd.snapshot.cash.expectedClosing, 675000);
assert.equal(cd.snapshot.collectedTotal, 570000);
console.log("  ✓ day closed; the saved snapshot keeps expected cash ₹6,750 and collected ₹5,700");
const [v] = await sql`select count(*)::int n from payments where voided`;
assert.equal(v.n, 1);
console.log("  ✓ the voided payment is still on record (financial history kept)");
console.log("All daily closing checks passed.");
await sql.end();
