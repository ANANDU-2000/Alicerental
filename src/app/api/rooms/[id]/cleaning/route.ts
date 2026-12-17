import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";

const LABEL: Record<string, string> = { ready: "Clean / Ready", needs_cleaning: "Needs cleaning", in_progress: "Cleaning in progress", inspection: "Inspection required" };

const schema = z.object({
  version: z.number().int().positive(),
  to: z.enum(["ready", "needs_cleaning", "in_progress", "inspection"]),
  note: z.string().trim().max(200).optional().nullable().transform((v) => v || null),
});

/** Change a room's cleaning status. This never changes whether the room is booked. */
export const POST = route<{ id: string }>(async (req, { user, params }) => {
  const id = Number(params.id);
  const input = await readJson(req, schema);
  const sql = db();
  return sql.begin(async (tx) => {
    const [r] = await tx<{ number: string; cleaning_status: string; version: number }[]>`select number, cleaning_status, version from rooms where id = ${id} for update`;
    if (!r) throw new HttpError(404, "Room not found");
    if (r.version !== input.version) throw new HttpError(409, "Someone else just updated this room. Reload and try again.", "stale");
    if (r.cleaning_status === input.to) return { ok: true };
    await tx`update rooms set cleaning_status = ${input.to}, cleaning_at = now(), cleaning_by = ${user.id}, version = version + 1, updated_at = now() where id = ${id}`;
    await tx`insert into cleaning_log (room_id, from_status, to_status, reason, by_user) values (${id}, ${r.cleaning_status}, ${input.to}, ${input.note}, ${user.id})`;
    await audit(tx, user, { action: "room.cleaning", entity: "room", entityId: id, detail: `Room ${r.number}: ${LABEL[r.cleaning_status]} → ${LABEL[input.to]}${input.note ? ` · ${input.note}` : ""}`, before: { cleaning: r.cleaning_status }, after: { cleaning: input.to } });
    return { ok: true };
  });
}, { perm: ["cleaning", "edit"] });

/** Cleaning history for one room. */
export const GET = route<{ id: string }>(async (_req, { params }) => {
  const log = await db()`
    select l.id, l.from_status, l.to_status, l.reason, l.at, u.name as by_name, u.staff_id
    from cleaning_log l left join users u on u.id = l.by_user where l.room_id = ${Number(params.id)} order by l.at desc limit 50`;
  return { log };
}, { perm: ["cleaning", "view"] });
