import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError, requirePerm } from "@/lib/api";
import { audit } from "@/lib/audit";
import { formatINR } from "@/lib/money";
import { todayIST, formatDate } from "@/lib/time";

const schema = z.object({
  version: z.number().int().positive(),
  number: z.string().trim().min(1, "Room number is required").max(10),
  floor: z.union([z.literal(0), z.literal(1)]),
  description: z.string().trim().max(300).optional().nullable().transform((v) => (v ? v : null)),
  rateAcPaise: z.number().int().min(100, "Enter the AC price").max(10_000_000),
  rateNonAcPaise: z.number().int().min(100, "Enter the Non-AC price").max(10_000_000),
  status: z.enum(["active", "maintenance"]),
  maintenanceNote: z.string().trim().max(300).optional().nullable().transform((v) => (v ? v : null)),
});

/** Edit a room. Existing bookings keep the price they were booked at. */
export const PATCH = route<{ id: string }>(async (req, { user, params }) => {
  const id = Number(params.id);
  const input = await readJson(req, schema);
  const sql = db();
  return sql.begin(async (tx) => {
    const [room] = await tx<{ number: string; floor: number; description: string | null; rate_ac_paise: number; rate_nonac_paise: number; status: string; maintenance_note: string | null; version: number }[]>`
      select number, floor, description, rate_ac_paise, rate_nonac_paise, status, maintenance_note, version from rooms where id = ${id} for update`;
    if (!room) throw new HttpError(404, "Room not found");
    if (room.version !== input.version) throw new HttpError(409, "Someone else changed this room. Reload and try again.", "stale");
    if (room.rate_ac_paise !== input.rateAcPaise || room.rate_nonac_paise !== input.rateNonAcPaise) requirePerm(user, "pricing", "edit");
    let warning: string | null = null;
    if (input.status === "maintenance" && room.status !== "maintenance") {
      const [{ busy }] = await tx<{ busy: boolean }[]>`select exists(select 1 from bookings where room_id = ${id} and status = 'checked_in') as busy`;
      if (busy) throw new HttpError(409, "A guest is checked in to this room. Check them out or move them before marking it under maintenance.");
      const upcoming = await tx<{ code: string; guest_name: string; check_in: string }[]>`
        select code, guest_name, check_in from bookings where room_id = ${id} and status = 'confirmed' and check_out > ${todayIST()} order by check_in`;
      if (upcoming.length) warning = `${upcoming.length} upcoming booking${upcoming.length === 1 ? "" : "s"} in this room need moving: ${upcoming.map((u) => `${u.guest_name} (${formatDate(u.check_in, { day: "numeric", month: "short" })})`).join(", ")}`;
    }
    const [dup] = await tx`select 1 from rooms where lower(number) = lower(${input.number}) and id <> ${id}`;
    if (dup) throw new HttpError(409, `Room ${input.number} already exists`);
    await tx`update rooms set number = ${input.number}, floor = ${input.floor}, description = ${input.description},
             rate_ac_paise = ${input.rateAcPaise}, rate_nonac_paise = ${input.rateNonAcPaise}, status = ${input.status},
             maintenance_note = ${input.maintenanceNote}, version = version + 1, updated_at = now() where id = ${id}`;
    const changes: string[] = [];
    if (room.rate_ac_paise !== input.rateAcPaise) changes.push(`AC price ${formatINR(room.rate_ac_paise)} → ${formatINR(input.rateAcPaise)}`);
    if (room.rate_nonac_paise !== input.rateNonAcPaise) changes.push(`Non-AC price ${formatINR(room.rate_nonac_paise)} → ${formatINR(input.rateNonAcPaise)}`);
    if (room.status !== input.status) changes.push(input.status === "maintenance" ? "marked under maintenance" : "back in service");
    if (room.floor !== input.floor) changes.push(input.floor === 0 ? "moved to ground floor" : "moved to first floor");
    if (room.number !== input.number) changes.push(`renumbered from ${room.number}`);
    await audit(tx, user, {
      action: room.rate_ac_paise !== input.rateAcPaise || room.rate_nonac_paise !== input.rateNonAcPaise ? "room.price_changed" : "room.updated",
      entity: "room",
      entityId: id,
      detail: `Room ${input.number} updated${changes.length ? ": " + changes.join(", ") : ""}`,
      before: { number: room.number, floor: room.floor, rateAc: room.rate_ac_paise, rateNonAc: room.rate_nonac_paise, status: room.status },
      after: { number: input.number, floor: input.floor, rateAc: input.rateAcPaise, rateNonAc: input.rateNonAcPaise, status: input.status },
    });
    return { ok: true, warning };
  });
}, { perm: ["rooms", "edit"] });
