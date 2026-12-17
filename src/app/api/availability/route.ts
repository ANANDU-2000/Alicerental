import { db } from "@/lib/db";
import { route, HttpError } from "@/lib/api";
import { isDate } from "@/lib/time";

/** Rooms free for [from, to). exclude=<bookingId> ignores that booking (when editing it). */
export const GET = route(async (req) => {
  const p = req.nextUrl.searchParams;
  const from = p.get("from");
  const to = p.get("to");
  const exclude = Number(p.get("exclude") || 0);
  if (!isDate(from) || !isDate(to) || to <= from) throw new HttpError(400, "Choose valid dates");
  const sql = db();
  const rooms = await sql<{ id: number; number: string; floor: number; rate_ac_paise: number; rate_nonac_paise: number; status: string; cleaning_status: string; conflict: { code: string; guest_name: string; check_in: string; check_out: string } | null }[]>`
    select r.id, r.number, r.floor, r.rate_ac_paise, r.rate_nonac_paise, r.status, r.cleaning_status,
      (select json_build_object('code', b.code, 'guest_name', b.guest_name, 'check_in', b.check_in, 'check_out', b.check_out)
         from bookings b
         where b.room_id = r.id and b.status in ('confirmed', 'checked_in') and b.id <> ${exclude}
           and b.stay && daterange(${from}::date, ${to}::date, '[)')
         order by b.check_in limit 1) as conflict
    from rooms r where not r.archived order by r.floor, r.sort_order, r.number`;
  return { rooms: rooms.map((r) => ({ ...r, available: r.status === "active" && !r.conflict })) };
}, { perm: ["bookings", "view"] });
