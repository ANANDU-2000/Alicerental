import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { todayIST } from "@/lib/time";

export interface RoomView {
  id: number;
  number: string;
  floor: number;
  type: "AC" | "NON_AC";
  rate_paise: number;
  status: "active" | "maintenance";
  notes: string | null;
  version: number;
  occupant: { booking_id: number; code: string; guest_name: string; check_out: string; status: string } | null;
  next_arrival: { booking_id: number; code: string; guest_name: string; check_in: string } | null;
}

export const GET = route(async () => {
  const sql = db();
  const today = todayIST();
  const rooms = await sql<RoomView[]>`
    select r.id, r.number, r.floor, r.type, r.rate_paise, r.status, r.notes, r.version,
      (select json_build_object('booking_id', b.id, 'code', b.code, 'guest_name', b.guest_name, 'check_out', b.check_out, 'status', b.status)
         from bookings b where b.room_id = r.id and (b.status = 'checked_in'
           or (b.status = 'confirmed' and b.check_in <= ${today} and b.check_out > ${today}))
         order by (b.status = 'checked_in') desc limit 1) as occupant,
      (select json_build_object('booking_id', b.id, 'code', b.code, 'guest_name', b.guest_name, 'check_in', b.check_in)
         from bookings b where b.room_id = r.id and b.status = 'confirmed' and b.check_in > ${today}
         order by b.check_in limit 1) as next_arrival
    from rooms r order by r.floor, r.sort_order, r.number`;
  return { today, rooms };
});
