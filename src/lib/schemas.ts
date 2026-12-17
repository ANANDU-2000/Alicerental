import { z } from "zod";
import { isDate } from "./time";

const date = z.string().refine(isDate, "Enter a valid date");
const optText = (max: number) =>
  z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

export const paise = z.number().int().min(0).max(100_000_000);

export const guestFields = {
  guestName: z.string().trim().min(1, "Guest name is required").max(100),
  guestPhone: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^[0-9+ -]{6,20}$/.test(v), "Enter a valid phone number"),
  guestAddress: optText(300),
  guestCount: z.number().int().min(1).max(10).default(1),
  idProof: optText(60),
  notes: optText(500),
};

export const newBookingSchema = z
  .object({
    clientRef: z.string().uuid().optional(),
    roomId: z.number().int().positive("Choose a room"),
    checkIn: date,
    checkOut: date,
    ratePaise: paise.optional(),
    extraPaise: paise.default(0),
    extraNote: optText(200),
    discountPaise: paise.default(0),
    advance: z
      .object({
        amountPaise: paise.refine((v) => v > 0, "Advance must be more than zero"),
        method: z.enum(["cash", "upi", "bank"]),
        reference: optText(80),
        confirmedReceived: z.literal(true, { errorMap: () => ({ message: "Confirm the advance was received" }) }),
      })
      .optional()
      .nullable(),
    ...guestFields,
  })
  .refine((b) => b.checkOut > b.checkIn, { message: "Check-out must be after check-in", path: ["checkOut"] });

export const editBookingSchema = z
  .object({
    version: z.number().int().positive(),
    roomId: z.number().int().positive(),
    checkIn: date,
    checkOut: date,
    ratePaise: paise,
    extraPaise: paise.default(0),
    extraNote: optText(200),
    discountPaise: paise.default(0),
    ...guestFields,
  })
  .refine((b) => b.checkOut > b.checkIn, { message: "Check-out must be after check-in", path: ["checkOut"] });

export const paymentSchema = z.object({
  clientRef: z.string().uuid().optional(),
  kind: z.enum(["advance", "partial", "final", "refund"]),
  method: z.enum(["cash", "upi", "bank"]),
  amountPaise: paise.refine((v) => v > 0, "Amount must be more than zero"),
  reference: optText(80),
  note: optText(200),
  confirmedReceived: z.literal(true, { errorMap: () => ({ message: "Confirm the money was received or paid out" }) }),
});

export const versionSchema = z.object({ version: z.number().int().positive() });

export const checkoutSchema = z.object({
  version: z.number().int().positive(),
  allowBalance: z.boolean().default(false),
});

export const cancelSchema = z.object({
  version: z.number().int().positive(),
  reason: optText(300),
  chargePaise: paise.default(0),
});

export type NewBooking = z.infer<typeof newBookingSchema>;
export type EditBooking = z.infer<typeof editBookingSchema>;
export type NewPayment = z.infer<typeof paymentSchema>;
