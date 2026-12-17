import { route, readJson } from "@/lib/api";
import { addPayment } from "@/lib/bookings";
import { paymentSchema } from "@/lib/schemas";

/** Record a payment or refund. Permission (payments.create or refunds.create) is checked inside. */
export const POST = route<{ id: string }>(async (req, { user, params }) => {
  const input = await readJson(req, paymentSchema);
  return addPayment(user, Number(params.id), input);
});
