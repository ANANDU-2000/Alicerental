import { describe, it, expect } from "vitest";
import { billableUnits, charges, paymentSummary, amountDue } from "./pricing";
import { daysBetween, addDays, isDate, todayIST } from "./time";
import { toPaise, formatINR } from "./money";

const base = { checkInTime: "12:00", checkOutTime: "11:00", graceMinutes: 60 };

describe("billableUnits — nights", () => {
  it("counts calendar nights", () => {
    expect(billableUnits({ ...base, mode: "nights", checkIn: "2026-12-20", checkOut: "2026-12-23" })).toBe(3);
  });
  it("crosses month and year boundaries", () => {
    expect(billableUnits({ ...base, mode: "nights", checkIn: "2026-12-30", checkOut: "2027-01-02" })).toBe(3);
    expect(billableUnits({ ...base, mode: "nights", checkIn: "2028-02-28", checkOut: "2028-03-01" })).toBe(2);
  });
  it("is at least one", () => {
    expect(billableUnits({ ...base, mode: "nights", checkIn: "2026-12-20", checkOut: "2026-12-20" })).toBe(1);
  });
});

describe("billableUnits — 24 hour blocks", () => {
  it("23 hours planned is one block", () => {
    expect(billableUnits({ ...base, mode: "hours24", checkIn: "2026-12-20", checkOut: "2026-12-21" })).toBe(1);
  });
  it("uses actual times and grace", () => {
    const s = { ...base, mode: "hours24" as const, checkIn: "2026-12-20", checkOut: "2026-12-22" };
    expect(billableUnits({ ...s, actualIn: "2026-12-20T15:00:00+05:30", actualOut: "2026-12-21T15:50:00+05:30" })).toBe(1);
    expect(billableUnits({ ...s, actualIn: "2026-12-20T15:00:00+05:30", actualOut: "2026-12-21T16:30:00+05:30" })).toBe(2);
    expect(billableUnits({ ...s, actualIn: "2026-12-20T15:00:00+05:30", actualOut: "2026-12-22T15:00:00+05:30" })).toBe(2);
  });
});

describe("charges", () => {
  it("computes totals with extras and discount", () => {
    expect(charges({ ratePaise: 200000, units: 3, extraPaise: 30000, discountPaise: 50000 })).toEqual({ roomCharge: 600000, extra: 30000, discount: 50000, total: 580000 });
  });
  it("never goes negative", () => {
    expect(charges({ ratePaise: 100, units: 1, discountPaise: 999 }).total).toBe(0);
  });
});

describe("paymentSummary", () => {
  it("tracks advance, partial and balance", () => {
    const s = paymentSummary(600000, [
      { kind: "advance", amount_paise: 100000 },
      { kind: "partial", amount_paise: 200000 },
      { kind: "partial", amount_paise: 50000, voided: true },
    ]);
    expect(s).toMatchObject({ paid: 300000, balance: 300000, status: "partial" });
  });
  it("paid and refund due", () => {
    expect(paymentSummary(1000, [{ kind: "final", amount_paise: 1000 }]).status).toBe("paid");
    expect(paymentSummary(0, [{ kind: "advance", amount_paise: 1000 }]).status).toBe("refund_due");
    expect(paymentSummary(0, [{ kind: "advance", amount_paise: 1000 }, { kind: "refund", amount_paise: 1000 }]).status).toBe("paid");
  });
  it("uses cancellation charge once cancelled", () => {
    expect(amountDue({ status: "cancelled", total_paise: 500000, cancel_charge_paise: 20000 })).toBe(20000);
  });
});

describe("helpers", () => {
  it("dates", () => {
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(isDate("2026-02-30")).toBe(false);
    expect(isDate("2026-02-28")).toBe(true);
    expect(todayIST(new Date("2026-12-17T19:00:00Z"))).toBe("2026-12-18");
  });
  it("money", () => {
    expect(toPaise("2,000")).toBe(200000);
    expect(toPaise("1500.5")).toBe(150050);
    expect(toPaise("-1")).toBeNull();
    expect(toPaise("abc")).toBeNull();
    expect(formatINR(200000)).toContain("2,000");
  });
});
