import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError, requirePerm } from "@/lib/api";
import { audit } from "@/lib/audit";
import { todayIST } from "@/lib/time";
import { formatINR } from "@/lib/money";

export interface RoomView {
  id: number;
  number: string;
  floor: number;
  description: string | null;
  rate_ac_paise: number;
  rate_nonac_paise: number;
  status: "active" | "maintenance";
  maintenance_note: string | null;
  cleaning_status: "ready" | "needs_cleaning" | "in_progress" | "inspection";
  cleaning_at: string | null;
  cleaning_by_name: string | null;
  archived: boolean;
  version: number;
  photos: string[];
  occupant: { booking_id: number; code: string; guest_name: string; guest_phone: string | null; adults: number; children: number; check_in: string; check_out: string; arrival_time: string | null; status: string; ac: boolean } | null;
  next_arrival: { booking_id: number; code: string; guest_name: string; check_in: string } | null;
  upcoming_count: number;
}

export const GET = route(async (req) => {
  const sql = db();
  const today = todayIST();
  const withArchived = req.nextUrl.searchParams.get("archived") === "1";
  const rooms = await sql<RoomView[]>`
    select r.id, r.number, r.floor, r.description, r.rate_ac_paise, r.rate_nonac_paise, r.status, r.maintenance_note,
      r.cleaning_status, r.cleaning_at, cu.name as cleaning_by_name, r.archived, r.version,
      coalesce((select json_agg(f.id order by f.created_at) from files f where f.kind = 'room_photo' and f.ref_id = r.id and f.deleted_at is null), '[]') as photos,
      (select json_build_object('booking_id', b.id, 'code', b.code, 'guest_name', b.guest_name, 'guest_phone', b.guest_phone, 'adults', b.adults, 'children', b.children, 'check_in', b.check_in, 'check_out', b.check_out, 'arrival_time', to_char(b.arrival_time, 'HH24:MI'), 'status', b.status, 'ac', b.ac)
         from bookings b where b.room_id = r.id and (b.status = 'checked_in'
           or (b.status = 'confirmed' and b.check_in <= ${today} and b.check_out > ${today}))
         order by (b.status = 'checked_in') desc limit 1) as occupant,
      (select json_build_object('booking_id', b.id, 'code', b.code, 'guest_name', b.guest_name, 'check_in', b.check_in)
         from bookings b where b.room_id = r.id and b.status = 'confirmed' and b.check_in > ${today}
         order by b.check_in limit 1) as next_arrival,
      (select count(*)::int from bookings b where b.room_id = r.id and b.status = 'confirmed' and b.check_out > ${today}) as upcoming_count
    from rooms r left join users cu on cu.id = r.cleaning_by
    where ${withArchived ? sql`true` : sql`not r.archived`}
    order by r.archived, r.floor, r.sort_order, r.number`;
  return { today, rooms };
}, { perm: ["rooms", "view"] });

const createSchema = z.object({
  number: z.string().trim().min(1, "Enter a room number").max(10),
  floor: z.union([z.literal(0), z.literal(1)]),
  description: z.string().trim().max(300).optional().nullable().transform((v) => v || null),
  rateAcPaise: z.number().int().min(100).max(10_000_000),
  rateNonAcPaise: z.number().int().min(100).max(10_000_000),
});

/** Add a room. */
export const POST = route(async (req, { user }) => {
  requirePerm(user, "pricing", "edit");
  const input = await readJson(req, createSchema);
  const sql = db();
  return sql.begin(async (tx) => {
    const [dup] = await tx`select 1 from rooms where lower(number) = lower(${input.number})`;
    if (dup) throw new HttpError(409, `Room ${input.number} already exists`);
    const [{ max }] = await tx<{ max: number }[]>`select coalesce(max(sort_order), 0)::int as max from rooms`;
    const [r] = await tx<{ id: number }[]>`
      insert into rooms (number, floor, description, rate_ac_paise, rate_nonac_paise, sort_order)
      values (${input.number}, ${input.floor}, ${input.description}, ${input.rateAcPaise}, ${input.rateNonAcPaise}, ${max + 1}) returning id`;
    await audit(tx, user, { action: "room.created", entity: "room", entityId: r.id, detail: `Room ${input.number} added (AC ${formatINR(input.rateAcPaise)}, Non-AC ${formatINR(input.rateNonAcPaise)})`, after: input });
    return { id: r.id };
  });
}, { perm: ["rooms", "create"] });
