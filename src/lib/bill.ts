import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { BookingRow, PaymentRow } from "./bookings";
import type { PropertySettings } from "./settings";
import { formatRs } from "./money";
import { formatDate, formatDateTime } from "./time";

interface BillInput {
  property: PropertySettings;
  booking: BookingRow;
  payments: PaymentRow[];
  summary: { paid: number; balance: number };
  due: number;
}

// Standard PDF fonts only cover Latin-1; replace anything else so a name never breaks the bill.
const safe = (s: string | null | undefined) => (s ?? "").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

const KIND: Record<string, string> = { advance: "Advance", partial: "Part payment", final: "Final payment", refund: "Refund" };
const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank transfer" };

export async function renderBill({ property, booking: b, payments, summary, due }: BillInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Bill ${b.code} - ${property.name}`);
  pdf.setAuthor(property.name);
  const page = pdf.addPage([595.28, 841.89]); // A4
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.11, 0.12, 0.14);
  const muted = rgb(0.42, 0.44, 0.48);
  const line = rgb(0.86, 0.87, 0.89);
  const L = 48, R = 547;
  let y = 790;

  const text = (s: string, x: number, yy: number, o: { f?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; right?: boolean } = {}) => {
    const f = o.f ?? font, size = o.size ?? 10, str = safe(s);
    const w = f.widthOfTextAtSize(str, size);
    page.drawText(str, { x: o.right ? x - w : x, y: yy, size, font: f, color: o.color ?? ink });
  };
  const rule = (yy: number, p: PDFPage = page) => p.drawLine({ start: { x: L, y: yy }, end: { x: R, y: yy }, thickness: 0.7, color: line });

  // Header
  text(property.name, L, y, { f: bold, size: 18 });
  text(b.status === "cancelled" ? "CANCELLATION BILL" : b.status === "checked_out" ? "FINAL BILL" : "BILL (PROVISIONAL)", R, y + 2, { f: bold, size: 11, right: true, color: muted });
  y -= 16;
  for (const l of [property.address, [property.phone, property.email].filter(Boolean).join("  ·  "), property.gstin ? `GSTIN: ${property.gstin}` : ""].filter(Boolean)) {
    text(l, L, y, { size: 9, color: muted });
    y -= 12;
  }
  y -= 8;
  rule(y);
  y -= 22;

  // Booking + guest
  const col2 = 320;
  const kv = (k: string, v: string, x: number, yy: number) => {
    text(k, x, yy, { size: 8, color: muted });
    text(v, x, yy - 12, { size: 10.5, f: bold });
  };
  kv("BILL NO.", b.code, L, y);
  kv("DATE", formatDate(new Date().toISOString().slice(0, 10)), col2, y);
  y -= 34;
  kv("GUEST", b.guest_name, L, y);
  kv("PHONE", b.guest_phone || "-", col2, y);
  y -= 34;
  kv("ROOM", `${b.room_number} (${b.room_type === "AC" ? "AC" : "Non-AC"}, ${b.room_floor === 0 ? "Ground floor" : "First floor"})`, L, y);
  kv("GUESTS", String(b.guest_count), col2, y);
  y -= 34;
  const inStr = b.actual_check_in_at ? formatDateTime(b.actual_check_in_at) : formatDate(b.check_in);
  const outStr = b.actual_check_out_at ? formatDateTime(b.actual_check_out_at) : formatDate(b.check_out);
  kv("CHECK-IN", inStr, L, y);
  kv("CHECK-OUT", outStr, col2, y);
  y -= 34;
  if (b.guest_address) {
    text("ADDRESS", L, y, { size: 8, color: muted });
    text(b.guest_address.slice(0, 95), L, y - 12, { size: 10 });
    y -= 34;
  }
  rule(y + 8);
  y -= 14;

  // Charges
  text("DESCRIPTION", L, y, { size: 8, color: muted });
  text("AMOUNT", R, y, { size: 8, color: muted, right: true });
  y -= 18;
  const row = (label: string, amount: string, o: { f?: PDFFont; color?: ReturnType<typeof rgb> } = {}) => {
    text(label, L, y, { f: o.f, color: o.color });
    text(amount, R, y, { f: o.f, right: true, color: o.color });
    y -= 18;
  };
  const unit = b.billing_mode === "nights" ? (b.units === 1 ? "night" : "nights") : b.units === 1 ? "day (24 hours)" : "days (24 hours each)";
  row(`Room charge: ${b.units} ${unit} x ${formatRs(b.rate_paise)}`, formatRs(b.room_charge_paise));
  if (b.extra_paise) row(`Extra charges${b.extra_note ? `: ${b.extra_note.slice(0, 60)}` : ""}`, formatRs(b.extra_paise));
  if (b.discount_paise) row("Discount", `- ${formatRs(b.discount_paise)}`);
  if (b.status === "cancelled") {
    row(`Stay total (cancelled on ${formatDate(b.cancelled_at ? new Date(b.cancelled_at).toISOString().slice(0, 10) : "")})`, formatRs(b.total_paise), { color: muted });
    row("Cancellation charge", formatRs(b.cancel_charge_paise));
  }
  rule(y + 10);
  y -= 6;
  row("Total amount", formatRs(due), { f: bold });

  // Payments
  y -= 10;
  text("PAYMENTS", L, y, { size: 8, color: muted });
  y -= 18;
  const valid = payments.filter((p) => !p.voided);
  if (valid.length === 0) {
    text("No payments recorded", L, y, { color: muted });
    y -= 18;
  }
  for (const p of valid) {
    if (y < 140) break;
    const label = `${formatDateTime(p.received_at)}  ·  ${KIND[p.kind]}  ·  ${METHOD[p.method]}${p.reference ? `  ·  Ref ${p.reference.slice(0, 24)}` : ""}`;
    row(label, `${p.kind === "refund" ? "- " : ""}${formatRs(p.amount_paise)}`);
  }
  rule(y + 10);
  y -= 6;
  row("Total paid", formatRs(summary.paid), { f: bold });
  if (summary.balance > 0) row("Balance due", formatRs(summary.balance), { f: bold, color: rgb(0.7, 0.2, 0.15) });
  else if (summary.balance < 0) row("Refund due to guest", formatRs(-summary.balance), { f: bold, color: rgb(0.7, 0.2, 0.15) });
  else row("Balance", "Fully paid", { f: bold, color: rgb(0.1, 0.45, 0.25) });

  // Footer
  const footY = 70;
  page.drawLine({ start: { x: L, y: footY + 18 }, end: { x: R, y: footY + 18 }, thickness: 0.7, color: line });
  if (property.billFooter) text(property.billFooter.slice(0, 110), L, footY, { size: 9, color: muted });
  text(`Generated ${formatDateTime(new Date())}`, R, footY, { size: 8, color: muted, right: true });

  return pdf.save();
}
