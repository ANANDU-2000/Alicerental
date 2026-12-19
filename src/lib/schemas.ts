import { z } from "zod";
import { isDate } from "./time";

const date = z.string().refine(isDate, "Enter a valid date");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid time");
const optText = (max: number) =>
  z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

export const paise = z.number().int().min(0).max(100_000_000);
export const METHODS = ["cash", "upi", "bank", "other"] as const;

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
  adults: z.number().int().min(1, "At least 1 adult").max(10),
  children: z.number().int().min(0).max(10).default(0),
  extraBeds: z.number().int().min(0).max(4).default(0),
  idProof: optText(60),
  notes: optText(500),
  arrivalTime: z.string().optional().nullable().transform((v) => (v ? v : null)).refine((v) => v === null || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), "Enter a valid time"),
  companyName: optText(120),
  companyAddress: optText(300),
  companyContact: optText(100),
  companyGstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^[0-9A-Z]{15}$/.test(v), "GSTIN has 15 letters and numbers"),
};

const stayFields = {
  roomId: z.number().int().positive("Choose a room"),
  ac: z.boolean(),
  checkIn: date,
  checkOut: date,
  extraPaise: paise.default(0),
  extraNote: optText(200),
  discountPaise: paise.default(0),
};

export const newBookingSchema = z
  .object({
    clientRef: z.string().uuid().optional(),
    source: z.enum(["walk_in", "reservation"]).default("reservation"),
    ratePaise: paise.optional(),
    checkInNow: z.boolean().default(false),
    idSkipReason: optText(200),
    advance: z
      .object({
        amountPaise: paise.refine((v) => v > 0, "Advance must be more than zero"),
        method: z.enum(METHODS),
        reference: optText(80),
        verified: z.boolean(),
      })
      .optional()
      .nullable(),
    ...stayFields,
    ...guestFields,
  })
  .refine((b) => b.checkOut > b.checkIn, { message: "Check-out must be after check-in", path: ["checkOut"] });

export const editBookingSchema = z
  .object({
    version: z.number().int().positive(),
    ratePaise: paise,
    ...stayFields,
    ...guestFields,
  })
  .refine((b) => b.checkOut > b.checkIn, { message: "Check-out must be after check-in", path: ["checkOut"] });

/**
 * A payment. `verified` says staff have seen the money (cash in hand, or the UPI/bank credit
 * on the phone). Unverified UPI/bank payments are saved as pending and do not count yet.
 */
export const paymentSchema = z.object({
  clientRef: z.string().uuid().optional(),
  kind: z.enum(["advance", "partial", "final", "refund"]),
  method: z.enum(METHODS),
  amountPaise: paise.refine((v) => v > 0, "Amount must be more than zero"),
  reference: optText(80),
  note: optText(200),
  verified: z.boolean(),
});

export const versionSchema = z.object({ version: z.number().int().positive() });

export const ID_TYPES = ["aadhaar", "passport", "driving_licence", "voter_id", "other"] as const;

/** Check-in with the guest ID step: photos are uploaded first; a skip needs a short reason. */
export const checkinSchema = z.object({
  version: z.number().int().positive(),
  idType: z.enum(ID_TYPES).optional().nullable(),
  idLast4: z.string().trim().regex(/^[0-9A-Za-z]{2,6}$/, "Enter the last 4 characters").optional().nullable(),
  idSkipReason: optText(200),
  foreignGuest: z.boolean().optional(),
});

export const checkoutSchema = z.object({
  version: z.number().int().positive(),
  allowBalance: z.boolean().default(false),
});

export const cancelSchema = z.object({
  version: z.number().int().positive(),
  type: z.enum(["cancelled", "no_show"]).default("cancelled"),
  reason: optText(300),
  chargePaise: paise.default(0),
});

export const EXPENSE_CATEGORIES = ["electricity", "water", "cleaning", "maintenance", "staff", "supplies", "other"] as const;

export const expenseSchema = z.object({
  clientRef: z.string().uuid().optional(),
  title: z.string().trim().min(1, "Enter what the expense was for").max(120),
  category: z.enum(EXPENSE_CATEGORIES),
  amountPaise: paise.refine((v) => v > 0, "Amount must be more than zero"),
  spentOn: date,
  method: z.enum(METHODS),
  notes: optText(500),
  receiptFile: z.string().uuid().optional().nullable().transform((v) => v ?? null),
});

export const timeSchema = time;

export type NewBooking = z.infer<typeof newBookingSchema>;
export type EditBooking = z.infer<typeof editBookingSchema>;
export type NewPayment = z.infer<typeof paymentSchema>;
export type ExpenseInput = z.infer<typeof expenseSchema>;
