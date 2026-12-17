import { z } from "zod";
import { route, readJson } from "@/lib/api";
import { verifyPayment } from "@/lib/bookings";

const schema = z.object({ received: z.boolean() });

/** Confirm that a pending UPI/bank payment arrived (or that it never did). */
export const POST = route<{ id: string }>(async (req, { user, params }) => {
  const { received } = await readJson(req, schema);
  return verifyPayment(user, Number(params.id), received);
}, { perm: ["payments", "edit"] });
