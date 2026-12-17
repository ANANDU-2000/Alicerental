import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { todayIST } from "@/lib/time";

const schema = z.object({ archived: z.boolean() });

/** Rooms are never deleted (their bookings must stay). Archiving hides them from booking. */
export const POST = route<{ id: string }>(async (req, { user, params }) => {
  const id = Number(params.id);
  const { archived } = await readJson(req, schema);
  const sql = db();
  return sql.begin(async (tx) => {
    const [r] = await tx<{ number: string; archived: boolean }[]>`select number, archived from rooms where id = ${id} for update`;
    if (!r) throw new HttpError(404, "Room not found");
    if (archived) {
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from bookings where room_id = ${id} and (status = 'checked_in' or (status = 'confirmed' and check_out > ${todayIST()}))`;
      if (n > 0) throw new HttpError(409, `Room ${r.number} has ${n} current or upcoming booking${n === 1 ? "" : "s"}. Move them first.`);
    }
    await tx`update rooms set archived = ${archived}, version = version + 1, updated_at = now() where id = ${id}`;
    await audit(tx, user, { action: archived ? "room.archived" : "room.restored", entity: "room", entityId: id, detail: `Room ${r.number} ${archived ? "archived" : "restored"}`, before: { archived: r.archived }, after: { archived } });
    return { ok: true };
  });
}, { perm: ["rooms", "delete"] });
