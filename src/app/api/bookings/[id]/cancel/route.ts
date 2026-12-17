import { route, readJson } from "@/lib/api";
import { cancelBooking } from "@/lib/bookings";
import { cancelSchema } from "@/lib/schemas";

export const POST = route<{ id: string }>(async (req, { user, params }) => {
  const { version, type, reason, chargePaise } = await readJson(req, cancelSchema);
  return cancelBooking(user, Number(params.id), version, type, reason, chargePaise);
}, { perm: ["bookings", "cancel"] });
