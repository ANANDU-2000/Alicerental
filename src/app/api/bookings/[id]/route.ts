import { db } from "@/lib/db";
import { route, readJson } from "@/lib/api";
import { can } from "@/lib/permissions";
import { getBooking, updateBooking } from "@/lib/bookings";
import { editBookingSchema } from "@/lib/schemas";

type P = { id: string };

export const GET = route<P>(async (_req, { user, params }) => {
  const id = Number(params.id);
  const data = await getBooking(id);
  // Guest ID photos are shown to people who check guests in (owner and reception), never to cleaning staff.
  const idFiles = can(user, "checkin", "edit")
    ? await db()<{ id: string; mime: string; created_at: Date }[]>`select id, mime, created_at from files where kind = 'guest_id' and ref_id = ${id} and deleted_at is null order by created_at`
    : null;
  return { ...data, idFiles };
}, { perm: ["bookings", "view"] });

export const PATCH = route<P>(async (req, { user, params }) => {
  const input = await readJson(req, editBookingSchema);
  return updateBooking(user, Number(params.id), input);
}, { perm: ["bookings", "edit"] });
