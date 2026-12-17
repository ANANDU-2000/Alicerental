import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson } from "@/lib/api";
import { getSettings, propertySchema, staySchema } from "@/lib/settings";

export const GET = route(async () => getSettings());

const schema = z.object({ property: propertySchema.optional(), stay: staySchema.optional() });

/** Owner updates settings. Stay rules apply to new bookings; existing bookings keep theirs. */
export const PUT = route(async (req, { user }) => {
  const input = await readJson(req, schema);
  const sql = db();
  await sql.begin(async (tx) => {
    for (const key of ["property", "stay"] as const) {
      const value = input[key];
      if (!value) continue;
      await tx`insert into settings (key, value, updated_by) values (${key}, ${tx.json(value)}, ${user.id})
               on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
      await tx`insert into activity (user_id, action, detail) values (${user.id}, 'settings.updated', ${key === "stay" ? `Stay rules updated (billing: ${input.stay!.billingMode === "nights" ? "per night" : "per 24 hours"})` : "Property details updated"})`;
    }
  });
  return getSettings();
}, { role: "owner" });
