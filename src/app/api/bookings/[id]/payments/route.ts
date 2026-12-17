import { route, readJson } from "@/lib/api";
import { addPayment } from "@/lib/bookings";
import { paymentSchema } from "@/lib/schemas";

export const POST = route<{ id: string }>(async (req, { user, params }) => {
  const input = await readJson(req, paymentSchema);
  return addPayment(user, Number(params.id), input);
});
