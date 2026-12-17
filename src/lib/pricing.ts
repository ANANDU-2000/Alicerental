/**
 * Central pricing rules. Used by the server (authoritative) and by forms for previews.
 * All money is integer paise.
 */
import { daysBetween, istInstant } from "./time";

export type BillingMode = "nights" | "hours24";

export interface StayInput {
  mode: BillingMode;
  checkIn: string; // YYYY-MM-DD
  checkOut: string;
  checkInTime: string; // HH:MM
  checkOutTime: string;
  graceMinutes: number;
  /** Actual times, when known (check-in / check-out happened). */
  actualIn?: Date | string | null;
  actualOut?: Date | string | null;
}

/** Number of billable units (nights, or 24-hour blocks). Always >= 1. */
export function billableUnits(s: StayInput): number {
  if (s.mode === "nights") {
    return Math.max(1, daysBetween(s.checkIn, s.checkOut));
  }
  const start = s.actualIn ? new Date(s.actualIn) : istInstant(s.checkIn, s.checkInTime);
  const end = s.actualOut ? new Date(s.actualOut) : istInstant(s.checkOut, s.checkOutTime);
  const minutes = Math.max(0, (end.getTime() - start.getTime()) / 60_000);
  const chargeable = Math.max(0, minutes - Math.max(0, s.graceMinutes));
  return Math.max(1, Math.ceil(chargeable / 1440));
}

export interface ChargeInput {
  ratePaise: number;
  units: number;
  extraPaise?: number;
  discountPaise?: number;
}

export function charges(c: ChargeInput) {
  const roomCharge = c.ratePaise * c.units;
  const extra = c.extraPaise ?? 0;
  const discount = Math.min(c.discountPaise ?? 0, roomCharge + extra);
  return { roomCharge, extra, discount, total: roomCharge + extra - discount };
}

export interface PaymentLike {
  kind: "advance" | "partial" | "final" | "refund";
  amount_paise: number;
  voided?: boolean;
}

export type PayStatus = "unpaid" | "partial" | "paid" | "refund_due";

/** Amount due for a booking: the stay total, or the cancellation charge once cancelled. */
export function amountDue(b: { status: string; total_paise: number; cancel_charge_paise: number }) {
  return b.status === "cancelled" ? b.cancel_charge_paise : b.total_paise;
}

export function paymentSummary(due: number, payments: PaymentLike[]) {
  let received = 0;
  let refunded = 0;
  for (const p of payments) {
    if (p.voided) continue;
    if (p.kind === "refund") refunded += p.amount_paise;
    else received += p.amount_paise;
  }
  const paid = received - refunded;
  const balance = due - paid;
  let status: PayStatus;
  if (balance < 0) status = "refund_due";
  else if (balance === 0) status = "paid";
  else status = paid > 0 ? "partial" : "unpaid";
  return { received, refunded, paid, balance, status };
}
