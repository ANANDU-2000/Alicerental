import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A minimal browser: online flag, events, localStorage and a fetch we control.
let online = true;
const store = new Map<string, string>();
const win = new EventTarget() as EventTarget & Record<string, unknown>;
vi.stubGlobal("window", win);
vi.stubGlobal("navigator", { get onLine() { return online; } });
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
vi.stubGlobal("location", { pathname: "/", search: "" });

type Call = { url: string; body: Record<string, unknown> };
let calls: Call[] = [];
let reply: (c: Call) => { status: number; body: unknown } | "network-down";
vi.stubGlobal("fetch", async (url: string, init: { body?: string }) => {
  const c = { url, body: init.body ? JSON.parse(init.body) : {} };
  calls.push(c);
  const r = reply(c);
  if (r === "network-down") throw new TypeError("Failed to fetch");
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
});

const { saveDraft, syncDrafts, retryDraft } = await import("./drafts");
const { idb } = await import("./idb");

const booking = (id: string) => ({ id, savedAt: Date.now(), status: "pending" as const, payload: { roomId: 1, roomNumber: "01", ac: true, checkIn: "2027-01-10", checkOut: "2027-01-11", guestName: `Guest ${id}`, adults: 2 } as never });
const expense = (id: string) => ({ id, kind: "expense" as const, savedAt: Date.now(), status: "pending" as const, payload: { title: "Soap", category: "cleaning", amountPaise: 5000, spentOn: "2027-01-10", method: "cash", notes: null } });

const payment = (id: string, method: "cash" | "upi" | "bank", verified: boolean) => ({ id, kind: "payment" as const, savedAt: Date.now(), status: "pending" as const, bookingId: 12, bookingCode: "AH1012", guestName: "Asha", payload: { kind: "partial" as const, method, amountPaise: 150000, reference: null, note: null, verified } });

beforeEach(async () => {
  await idb.clear("drafts");
  calls = [];
  online = true;
  store.clear();
});

describe("offline drafts", () => {
  it("does nothing while offline, so nothing is sent or lost", async () => {
    online = false;
    await saveDraft(booking("a"));
    expect(await syncDrafts()).toBeNull();
    expect(calls).toHaveLength(0);
    expect(await idb.all("drafts")).toHaveLength(1);
  });

  it("sends each draft with its own id as the reference, then removes it", async () => {
    await saveDraft(booking("b1"));
    await saveDraft(expense("e1"));
    reply = (c) => ({ status: 200, body: c.url === "/api/bookings" ? { id: 7, code: "AH1007" } : { id: 3 } });
    const r = await syncDrafts();
    expect(r).toMatchObject({ confirmed: [{ code: "AH1007" }], expenses: 1, conflicts: 0, failed: 0 });
    expect(calls.map((c) => [c.url, c.body.clientRef])).toEqual([["/api/bookings", "b1"], ["/api/expenses", "e1"]]);
    expect(calls[0].body).not.toHaveProperty("roomNumber");
    expect(calls[1].body.receiptFile).toBeNull();
    expect(await idb.all("drafts")).toHaveLength(0);
    expect(Number(store.get("ah:lastSync"))).toBeGreaterThan(0);
  });

  it("a room taken while offline stays as a draft marked as a conflict, never overwritten", async () => {
    await saveDraft(booking("c1"));
    reply = () => ({ status: 409, body: { error: "This room is already booked for some of those nights", code: "overlap" } });
    const r = await syncDrafts();
    expect(r).toMatchObject({ conflicts: 1, confirmed: [] });
    const [d] = await idb.all<{ status: string; error: string }>("drafts");
    expect(d.status).toBe("conflict");
    expect(d.error).toMatch(/already booked/);
    // Conflicts are not resent on the next sync: staff must fix them.
    calls = [];
    await syncDrafts();
    expect(calls).toHaveLength(0);
  });

  it("if the connection drops mid-sync, the rest stay pending and go on the next try with the same reference", async () => {
    await saveDraft(booking("d1"));
    await saveDraft(booking("d2"));
    reply = () => "network-down";
    await syncDrafts();
    expect((await idb.all<{ status: string }>("drafts")).every((d) => d.status === "pending")).toBe(true);
    reply = () => ({ status: 200, body: { id: 1, code: "AH1" } });
    calls = [];
    await syncDrafts();
    expect(calls.map((c) => c.body.clientRef).sort()).toEqual(["d1", "d2"]);
    expect(await idb.all("drafts")).toHaveLength(0);
  });

  it("a signed-out session stops the sync without marking drafts as failed", async () => {
    await saveDraft(booking("s1"));
    reply = () => ({ status: 401, body: { error: "Sign in" } });
    await syncDrafts();
    const [d] = await idb.all<{ status: string }>("drafts");
    expect(d.status).toBe("pending");
  });

  it("offline payments go to the booking with their own reference; UPI and bank are never sent as verified", async () => {
    await saveDraft(payment("p1", "cash", true));
    await saveDraft(payment("p2", "upi", true));
    await saveDraft(payment("p3", "bank", true));
    reply = () => ({ status: 200, body: { id: 5, receiptNo: "R-5" } });
    const r = await syncDrafts();
    expect(r).toMatchObject({ payments: 3, conflicts: 0, failed: 0 });
    expect(calls.map((c) => [c.url, c.body.clientRef, c.body.method, c.body.verified])).toEqual([
      ["/api/bookings/12/payments", "p1", "cash", true],
      ["/api/bookings/12/payments", "p2", "upi", false],
      ["/api/bookings/12/payments", "p3", "bank", false],
    ]);
    expect(await idb.all("drafts")).toHaveLength(0);
  });

  it("a payment refused because the bill changed stays on the device for a person to check", async () => {
    await saveDraft(payment("p4", "cash", true));
    reply = () => ({ status: 400, body: { error: "Only ₹500 is still due", code: "overpayment" } });
    const r = await syncDrafts();
    expect(r).toMatchObject({ conflicts: 1, payments: 0 });
    const [d] = await idb.all<{ status: string }>("drafts");
    expect(d.status).toBe("conflict");
  });

  it("a server error can be retried with the same reference, so it cannot be saved twice", async () => {
    await saveDraft(expense("e9"));
    reply = () => ({ status: 500, body: { error: "Something went wrong" } });
    await syncDrafts();
    expect((await idb.all<{ status: string }>("drafts"))[0].status).toBe("error");
    await retryDraft("e9");
    reply = () => ({ status: 200, body: { id: 9 } });
    calls = [];
    await syncDrafts();
    expect(calls.map((c) => c.body.clientRef)).toEqual(["e9"]);
    expect(await idb.all("drafts")).toHaveLength(0);
  });
});
