import { describe, expect, it } from "vitest";
import { pageBlockedFor, CLEANING_PRESET, RECEPTION_PRESET, ACCOUNTS_PRESET } from "./permissions";

const staff = (permissions: object) => ({ role: "staff", permissions });

describe("pageBlockedFor", () => {
  it("lets the owner open every page", () => {
    for (const p of ["/bookings/new", "/payments", "/expenses", "/history", "/reports"]) expect(pageBlockedFor({ role: "owner" }, p)).toBeNull();
  });
  it("keeps cleaning staff out of bookings and money pages typed by address", () => {
    const u = staff(CLEANING_PRESET);
    expect(pageBlockedFor(u, "/bookings/new")).toBe("make bookings");
    expect(pageBlockedFor(u, "/bookings/12")).toBe("bookings");
    expect(pageBlockedFor(u, "/payments")).toBe("payments and bills");
    expect(pageBlockedFor(u, "/expenses")).toBe("expenses");
    expect(pageBlockedFor(u, "/rooms")).toBeNull();
    expect(pageBlockedFor(u, "/")).toBeNull();
  });
  it("lets reception book and see the daily closing, but keeps cleaning staff out of reports", () => {
    const u = staff(RECEPTION_PRESET);
    expect(pageBlockedFor(u, "/bookings/new")).toBeNull();
    expect(pageBlockedFor(u, "/reports")).toBeNull();
    expect(pageBlockedFor(staff(CLEANING_PRESET), "/reports")).toBe("reports");
  });
  it("lets accounts see bookings but not make them", () => {
    const u = staff(ACCOUNTS_PRESET);
    expect(pageBlockedFor(u, "/bookings")).toBeNull();
    expect(pageBlockedFor(u, "/bookings/new")).toBe("make bookings");
    expect(pageBlockedFor(u, "/reports")).toBeNull();
  });
});
