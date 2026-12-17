import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError } from "@/lib/api";
import { formatINR } from "@/lib/money";

const schema = z.object({
  version: z.number().int().positive(),
  number: z.string().trim().min(1, "Room number is required").max(10),
  floor: z.union([z.literal(0), z.literal(1)]),
  type: z.enum(["AC", "NON_AC"]),
  ratePaise: z.number().int().min(100, "Enter a price").max(10_000_000),
  status: z.enum(["active", "maintenance"]),
  notes: z.string().trim().max(200).optional().nullable().transform((v) => (v ? v : null)),
});

/** Owner edits a room. Existing bookings keep the price they were booked at. */
export const PATCH = route<{ id: string }>(async (req, { user, params }) => {
  const id = Number(params.id);
  const input = await readJson(req, schema);
  const sql = db();
  return sql.begin(async (tx) => {
    const [room] = await tx<{ number: string; rate_paise: number; status: string; version: number }[]>`
      select number, rate_paise, status, version from rooms where id = ${id} for update`;
    if (!room) throw new HttpError(404, "Room not found");
    if (room.version !== input.version) throw new HttpError(409, "Someone else changed this room. Reload and try again.", "stale");
    if (input.status === "maintenance" && room.status !== "maintenance") {
      const [{ busy }] = await tx<{ busy: boolean }[]>`select exists(select 1 from bookings where room_id = ${id} and status = 'checked_in') as busy`;
      if (busy) throw new HttpError(409, "A guest is checked in to this room. Check them out before marking it under maintenance.");
    }
    const [dup] = await tx`select 1 from rooms where lower(number) = lower(${input.number}) and id <> ${id}`;
    if (dup) throw new HttpError(409, `Room ${input.number} already exists`);
    await tx`update rooms set number = ${input.number}, floor = ${input.floor}, type = ${input.type}, rate_paise = ${input.ratePaise},
             status = ${input.status}, notes = ${input.notes}, version = version + 1, updated_at = now() where id = ${id}`;
    const changes = [];
    if (room.rate_paise !== input.ratePaise) changes.push(`price ${formatINR(room.rate_paise)} → ${formatINR(input.ratePaise)}`);
    if (room.status !== input.status) changes.push(input.status === "maintenance" ? "marked under maintenance" : "back in service");
    await tx`insert into activity (user_id, action, detail) values (${user.id}, 'room.updated', ${`Room ${input.number} updated${changes.length ? ": " + changes.join(", ") : ""}`})`;
    return { ok: true };
  });
}, { role: "owner" });
