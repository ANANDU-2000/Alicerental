import { route, readJson } from "@/lib/api";
import { checkIn } from "@/lib/bookings";
import { versionSchema } from "@/lib/schemas";

export const POST = route<{ id: string }>(async (req, { user, params }) => {
  const { version } = await readJson(req, versionSchema);
  return checkIn(user, Number(params.id), version);
}, { perm: ["checkin", "edit"] });
