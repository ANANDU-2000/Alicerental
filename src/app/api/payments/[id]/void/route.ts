import { z } from "zod";
import { route, readJson } from "@/lib/api";
import { voidPayment } from "@/lib/bookings";

const schema = z.object({ reason: z.string().trim().min(3, "Give a reason").max(200) });

/** Marks a wrongly entered payment as void. The record stays in history. */
export const POST = route<{ id: string }>(async (req, { user, params }) => {
  const { reason } = await readJson(req, schema);
  return voidPayment(user, Number(params.id), reason);
}, { perm: ["payments", "cancel"] });
