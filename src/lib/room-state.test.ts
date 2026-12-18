import { describe, it, expect } from "vitest";
import { roomState } from "./room-state";

const base = { status: "active" as const, cleaning_status: "ready" as const, occupant: null };
const T = "2026-12-18";

describe("roomState", () => {
  it("empty clean room is ready", () => expect(roomState(base, T)).toBe("ready"));
  it("maintenance wins over everything", () => expect(roomState({ ...base, status: "maintenance", occupant: { status: "checked_in", check_out: "2026-12-20" } }, T)).toBe("out_of_service"));
  it("archived room is out of service", () => expect(roomState({ ...base, archived: true }, T)).toBe("out_of_service"));
  it("checked-in guest leaving later is occupied", () => expect(roomState({ ...base, occupant: { status: "checked_in", check_out: "2026-12-20" } }, T)).toBe("occupied"));
  it("checked-in guest leaving today is due out", () => expect(roomState({ ...base, occupant: { status: "checked_in", check_out: T } }, T)).toBe("due_out"));
  it("overstaying guest is still due out", () => expect(roomState({ ...base, occupant: { status: "checked_in", check_out: "2026-12-17" } }, T)).toBe("due_out"));
  it("reservation for today in a ready room is arriving", () => expect(roomState({ ...base, occupant: { status: "confirmed", check_out: "2026-12-19" } }, T)).toBe("arriving"));
  it("reservation for today in an unready room needs you", () => expect(roomState({ ...base, cleaning_status: "needs_cleaning", occupant: { status: "confirmed", check_out: "2026-12-19" } }, T)).toBe("needs_you"));
  it("cleaning states map through when empty", () => {
    expect(roomState({ ...base, cleaning_status: "needs_cleaning" }, T)).toBe("needs_cleaning");
    expect(roomState({ ...base, cleaning_status: "in_progress" }, T)).toBe("cleaning");
    expect(roomState({ ...base, cleaning_status: "inspection" }, T)).toBe("inspection");
  });
});
