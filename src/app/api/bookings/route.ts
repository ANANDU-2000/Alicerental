import { db } from "@/lib/db";
import { route, readJson } from "@/lib/api";
import { createBooking, listBookings } from "@/lib/bookings";
import { newBookingSchema } from "@/lib/schemas";
import { todayIST } from "@/lib/time";

const VIEWS = ["today", "inhouse", "upcoming", "all"] as const;

export const GET = route(async (req) => {
  const sql = db();
  const today = todayIST();
  const view = (VIEWS as readonly string[]).includes(req.nextUrl.searchParams.get("view") ?? "") ? req.nextUrl.searchParams.get("view") : "all";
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
  } else {
    rows = await listBookings(sql`b.status in ('confirmed', 'checked_in')`, sql`order by x.check_in, x.room_number`);
  }
  return { today, view, bookings: rows };
});

export const POST = route(async (req, { user }) => {
  const input = await readJson(req, newBookingSchema);
  return createBooking(user, input);
});
