import { db } from "@/lib/db";
import { route, readJson } from "@/lib/api";
import { checkOut, checkoutQuote } from "@/lib/bookings";
import { checkoutSchema } from "@/lib/schemas";

type P = { id: string };

/** Preview of the final bill if the guest checks out now. */
export const GET = route<P>(async (_req, { params }) => checkoutQuote(db(), Number(params.id)), { perm: ["bookings", "view"] });

export const POST = route<P>(async (req, { user, params }) => {
  const { version, allowBalance } = await readJson(req, checkoutSchema);
  return checkOut(user, Number(params.id), version, allowBalance);
}, { perm: ["checkin", "edit"] });
