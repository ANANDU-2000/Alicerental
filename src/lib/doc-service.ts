import { db } from "./db";
import { HttpError } from "./api";
import { getBooking } from "./bookings";
import { getSettings } from "./settings";
import { guestBill, paymentReceipt, companyInvoice, type DocType } from "./documents";

/** Builds a bill, receipt or invoice for a booking from its stored records. */
export async function buildDocument(bookingId: number, type: DocType, paymentId?: number) {
  const data = await getBooking(bookingId);
  const { property, stay, payments: upi } = await getSettings();
  const kind = type === "invoice" ? "invoice" : "guest";
  const [bill] = await db()<{ number: string; issued_at: Date; company: Record<string, string | null> | null; issued_by_name: string | null; issued_by_staff: string | null; issued_by_role: "owner" | "staff" | null }[]>`
    select bl.number, bl.issued_at, bl.company, u.name as issued_by_name, u.staff_id as issued_by_staff, u.role as issued_by_role
    from bills bl left join users u on u.id = bl.issued_by
    where bl.booking_id = ${bookingId} and bl.kind = ${kind} and bl.superseded_at is null`;
  const input = { property, stay, booking: data.booking, payments: data.payments, due: data.due, bill: bill ?? null, upi };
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

/** The uploaded logo, if any, for drawing into PDFs (PNG or JPEG only). */
export async function loadLogo(): Promise<{ mime: string; data: Uint8Array } | null> {
  const { property } = await getSettings();
  if (!property.logoFileId) return null;
  const [f] = await db()<{ mime: string; data: Buffer }[]>`select mime, data from files where id = ${property.logoFileId} and deleted_at is null`;
  if (!f || (f.mime !== "image/png" && f.mime !== "image/jpeg")) return null;
  return { mime: f.mime, data: new Uint8Array(f.data) };
}
