import type postgres from "postgres";
import { z } from "zod";
import { db } from "./db";

export const propertySchema = z.object({
  name: z.string().trim().min(1, "Property name is required").max(80),
  address: z.string().trim().max(200).default(""),
  phone: z.string().trim().max(40).default(""),
  email: z.string().trim().max(80).default(""),
  gstin: z.string().trim().max(20).default(""),
  billFooter: z.string().trim().max(200).default(""),
});

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 11:00");

export const staySchema = z.object({
  billingMode: z.enum(["nights", "hours24"]),
  billingModeConfirmed: z.boolean().default(false),
  checkInTime: time,
  checkOutTime: time,
  graceMinutes: z.number().int().min(0).max(240),
});

export type PropertySettings = z.infer<typeof propertySchema>;
export type StaySettings = z.infer<typeof staySchema>;
export interface Settings { property: PropertySettings; stay: StaySettings }

const DEFAULTS: Settings = {
  property: { name: "Alico Haven", address: "", phone: "", email: "", gstin: "", billFooter: "" },
  stay: { billingMode: "nights", billingModeConfirmed: false, checkInTime: "12:00", checkOutTime: "11:00", graceMinutes: 60 },
};

export async function getSettings(sql: postgres.Sql | postgres.TransactionSql = db()): Promise<Settings> {
  const rows = await sql<{ key: string; value: unknown }[]>`select key, value from settings where key in ('property', 'stay')`;
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    property: { ...DEFAULTS.property, ...(map.property as object) },
    stay: { ...DEFAULTS.stay, ...(map.stay as object) },
  };
}
