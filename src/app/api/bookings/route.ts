import { db } from "@/lib/db";
import { route, readJson } from "@/lib/api";
import { createBooking, listBookings } from "@/lib/bookings";
import { newBookingSchema } from "@/lib/schemas";
import { todayIST, isDate } from "@/lib/time";

const VIEWS = ["today", "inhouse", "upcoming", "all", "calendar"] as const;

export const GET = route(async (req) => {
  const sql = db();
  const today = todayIST();
  const p = req.nextUrl.searchParams;
  const view = (VIEWS as readonly string[]).includes(p.get("view") ?? "") ? p.get("view") : "all";
  let rows;
  if (view === "today") {
    rows = await listBookings(
      sql`(b.status = 'confirmed' and b.check_in <= ${today} and b.check_out > ${today}) or (b.status = 'checked_in' and b.check_out <= ${today})`,
      sql`order by x.room_number`,
    );
  } else if (view === "inhouse") {
    rows = await listBookings(sql`b.status = 'checked_in'`, sql`order by x.room_number`);
  } else if (view === "upcoming") {
    rows = await listBookings(sql`b.status = 'confirmed' and b.check_in > ${today}`, sql`order by x.check_in, x.room_number`);
  } else if (view === "calendar") {
    const from = isDate(p.get("from")) ? p.get("from")! : today;
    const to = isDate(p.get("to")) ? p.get("to")! : today;
    rows = await listBookings(sql`b.status in ('confirmed', 'checked_in', 'checked_out') and b.stay && daterange(${from}::date, ${to}::date, '[]')`, sql`order by x.check_in`, 500);
  } else {
    rows = await listBookings(sql`b.status in ('confirmed', 'checked_in')`, sql`order by x.check_in, x.room_number`);
  }
  return { today, view, bookings: rows };
}, { perm: ["bookings", "view"] });

export const POST = route(async (req, { user }) => {
  const input = await readJson(req, newBookingSchema);
  return createBooking(user, input);
}, { perm: ["bookings", "create"] });
