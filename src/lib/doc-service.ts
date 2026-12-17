import { db } from "./db";
import { HttpError } from "./api";
import { getBooking } from "./bookings";
import { getSettings } from "./settings";
import { guestBill, paymentReceipt, companyInvoice, type DocType } from "./documents";

/** Builds a bill, receipt or invoice for a booking from its stored records. */
export async function buildDocument(bookingId: number, type: DocType, paymentId?: number) {
  const data = await getBooking(bookingId);
  const { property } = await getSettings();
  const kind = type === "invoice" ? "invoice" : "guest";
  const [bill] = await db()<{ number: string; issued_at: Date; company: Record<string, string | null> | null }[]>`
    select number, issued_at, company from bills where booking_id = ${bookingId} and kind = ${kind} and superseded_at is null`;
  const input = { property, booking: data.booking, payments: data.payments, due: data.due, bill: bill ?? null };
  if (type === "receipt") {
    if (!paymentId || !data.payments.some((p) => p.id === paymentId)) throw new HttpError(404, "Payment not found for this booking");
    return paymentReceipt(input, paymentId);
  }
  if (type === "invoice") {
    if (!data.booking.company_name && !bill?.company) throw new HttpError(400, "Add the company name to the booking before making an invoice", "invalid");
    return companyInvoice(input);
  }
  return guestBill(input);
}
