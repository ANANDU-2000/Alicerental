import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, requirePerm, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { getSettings, propertySchema, staySchema, pricingSchema, paymentSettingsSchema, layoutSchema } from "@/lib/settings";

/** Every signed-in user can read settings: booking forms need stay rules, prices and the UPI QR. */
export const GET = route(async () => getSettings());

const schema = z.object({
  property: propertySchema.optional(),
  stay: staySchema.optional(),
  pricing: pricingSchema.optional(),
  payments: paymentSettingsSchema.optional(),
  layout: layoutSchema.optional(),
});

const LABEL = { property: "Property details", stay: "Stay rules", pricing: "Extra bed and guest charges", payments: "UPI payment details", layout: "Room map layout" } as const;

/** Stay rules and charges apply to new bookings; existing bookings keep theirs. */
export const PUT = route(async (req, { user }) => {
  const input = await readJson(req, schema);
  if (input.pricing) requirePerm(user, "pricing", "edit");
  if (input.property || input.stay || input.payments || input.layout) requirePerm(user, "settings", "edit");
  const sql = db();
  const current = await getSettings();
  if (input.payments?.qrFileId) {
    const [f] = await sql`select 1 from files where id = ${input.payments.qrFileId} and kind = 'upi_qr' and deleted_at is null`;
    if (!f) throw new HttpError(400, "Upload the QR image again");
  }
  await sql.begin(async (tx) => {
    for (const key of ["property", "stay", "pricing", "payments", "layout"] as const) {
      const value = input[key];
      if (!value) continue;
      if (JSON.stringify(value) === JSON.stringify(current[key])) continue;
      await tx`insert into settings (key, value, updated_by) values (${key}, ${tx.json(value as never)}, ${user.id})
               on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
      await audit(tx, user, { action: key === "pricing" ? "settings.pricing" : "settings.updated", entity: "settings", entityId: key, detail: `${LABEL[key]} updated`, before: current[key], after: value });
    }
  });
  return getSettings();
});
