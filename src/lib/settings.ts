import type postgres from "postgres";
import { z } from "zod";
import { db } from "./db";

export const propertySchema = z.object({
  name: z.string().trim().min(1, "Property name is required").max(80),
  address: z.string().trim().max(300).default(""),
  phone: z.string().trim().max(40).default(""),
  email: z.string().trim().max(80).default(""),
  gstin: z.string().trim().max(20).default(""),
  whatsapp: z.string().trim().max(20).refine((v) => v === "" || /^[0-9+ -]{8,20}$/.test(v), "Enter a valid WhatsApp number").default(""),
  billFooter: z.string().trim().max(200).default(""),
  logoFileId: z.string().uuid().nullable().default(null),
});

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 11:00");

export const staySchema = z.object({
  billingMode: z.enum(["nights", "hours24"]),
  billingModeConfirmed: z.boolean().default(false),
  checkInTime: time,
  checkOutTime: time,
  graceMinutes: z.number().int().min(0).max(240),
  floorsConfirmed: z.boolean().default(false),
});

const money = z.number().int().min(0).max(10_000_000);

export const pricingSchema = z.object({
  baseOccupancy: z.number().int().min(1).max(6),
  extraBedPaise: money,
  extraGuestPaise: money,
  confirmed: z.boolean().default(false),
});

export const paymentSettingsSchema = z.object({
  upiId: z.string().trim().max(80).refine((v) => v === "" || /^[\w.\-]{2,}@[\w.\-]{2,}$/.test(v), "Enter a UPI ID like name@bank").default(""),
  upiName: z.string().trim().max(80).default(""),
  qrFileId: z.string().uuid().nullable().default(null),
});

/** Where each room sits on the map. Rooms not listed are placed in number order. */
export const roomLayoutSchema = z.object({
  order: z.number().int().min(0).max(99),
  side: z.enum(["back", "front"]),
  size: z.union([z.literal(1), z.literal(2)]),
  bed: z.enum(["double", "twin", "family"]),
});
export const layoutSchema = z.object({
  confirmed: z.boolean().default(false),
  rooms: z.record(z.string().regex(/^\d+$/), roomLayoutSchema).default({}),
});

export type PropertySettings = z.infer<typeof propertySchema>;
export type StaySettings = z.infer<typeof staySchema>;
export type PricingSettings = z.infer<typeof pricingSchema>;
export type PaymentSettings = z.infer<typeof paymentSettingsSchema>;
export type RoomLayout = z.infer<typeof roomLayoutSchema>;
export type LayoutSettings = z.infer<typeof layoutSchema>;
export interface Settings { property: PropertySettings; stay: StaySettings; pricing: PricingSettings; payments: PaymentSettings; layout: LayoutSettings }

const DEFAULTS: Settings = {
  property: { name: "Alico Haven", address: "", phone: "", email: "", gstin: "", whatsapp: "", billFooter: "", logoFileId: null },
  stay: { billingMode: "nights", billingModeConfirmed: false, checkInTime: "12:00", checkOutTime: "11:00", graceMinutes: 60, floorsConfirmed: false },
  pricing: { baseOccupancy: 2, extraBedPaise: 0, extraGuestPaise: 0, confirmed: false },
  payments: { upiId: "", upiName: "", qrFileId: null },
  layout: { confirmed: false, rooms: {} },
};

export const SETTING_KEYS = ["property", "stay", "pricing", "payments", "layout"] as const;

export async function getSettings(sql: postgres.Sql | postgres.TransactionSql = db()): Promise<Settings> {
  const rows = await sql<{ key: string; value: unknown }[]>`select key, value from settings where key in ${sql(SETTING_KEYS as unknown as string[])}`;
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    property: { ...DEFAULTS.property, ...(map.property as object) },
    stay: { ...DEFAULTS.stay, ...(map.stay as object) },
    pricing: { ...DEFAULTS.pricing, ...(map.pricing as object) },
    payments: { ...DEFAULTS.payments, ...(map.payments as object) },
    layout: { ...DEFAULTS.layout, ...(map.layout as object) },
  };
}
