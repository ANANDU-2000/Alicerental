import { route, readJson } from "@/lib/api";
import { getBooking, updateBooking } from "@/lib/bookings";
import { editBookingSchema } from "@/lib/schemas";

type P = { id: string };

export const GET = route<P>(async (_req, { params }) => getBooking(Number(params.id)), { perm: ["bookings", "view"] });

export const PATCH = route<P>(async (req, { user, params }) => {
  const input = await readJson(req, editBookingSchema);
  return updateBooking(user, Number(params.id), input);
}, { perm: ["bookings", "edit"] });
