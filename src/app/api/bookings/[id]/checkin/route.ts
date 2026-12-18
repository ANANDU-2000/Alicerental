import { route, readJson } from "@/lib/api";
import { checkIn } from "@/lib/bookings";
import { checkinSchema } from "@/lib/schemas";

export const POST = route<{ id: string }>(async (req, { user, params }) => {
  const { version, ...opts } = await readJson(req, checkinSchema);
  return checkIn(user, Number(params.id), version, opts);
}, { perm: ["checkin", "edit"] });
