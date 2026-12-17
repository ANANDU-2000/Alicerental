/**
 * Bills, payment receipts and company invoices as a list of simple blocks.
 * The same blocks are drawn as HTML (print preview, thermal printers) and as PDF, so
 * what staff see is what prints. No tax lines are added: Alico Haven's GST treatment
 * has not been confirmed, so a GSTIN is printed only when the owner enters one.
 */
import type { BookingRow, PaymentRow } from "./bookings";
import type { PropertySettings, StaySettings } from "./settings";
import { formatINR } from "./money";
import { formatDate, formatDateTime, formatTime } from "./time";
import { paymentSummary } from "./pricing";

export type DocType = "bill" | "receipt" | "invoice";
export type PaperSize = "80" | "58" | "a4" | "a5";

export type Block =
  | { t: "logo"; fileId: string }
  | { t: "brand"; text: string }
  | { t: "center"; text: string; small?: boolean }
  | { t: "heading"; text: string }
  | { t: "kv"; k: string; v: string }
  | { t: "amount"; k: string; v: string; strong?: boolean }
  | { t: "rule" }
  | { t: "text"; text: string; small?: boolean; strong?: boolean }
  | { t: "space" }
  /** Signature line; drawn on A4 and A5 only. */
  | { t: "signature"; text: string };

export interface DocModel {
  type: DocType;
  number: string;
  title: string;
  blocks: Block[];
  draft: boolean;
  shareText: string;
  guestPhone: string | null;
}

const KIND: Record<string, string> = { advance: "Advance", partial: "Part payment", final: "Final payment", refund: "Refund" };
const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank transfer", other: "Other" };

/** Business letterhead, all from Business settings. Only what the owner filled in is printed. */
function header(p: PropertySettings): Block[] {
  const out: Block[] = [];
  if (p.logoFileId) out.push({ t: "logo", fileId: p.logoFileId });
  out.push({ t: "brand", text: p.name });
  for (const line of p.address.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) out.push({ t: "center", text: line, small: true });
  if (p.phone) out.push({ t: "center", text: `Ph: ${p.phone}`, small: true });
  if (p.whatsapp && p.whatsapp !== p.phone) out.push({ t: "center", text: `WhatsApp: ${p.whatsapp}`, small: true });
  if (p.email) out.push({ t: "center", text: `Email: ${p.email}`, small: true });
  if (p.gstin) out.push({ t: "center", text: `GSTIN: ${p.gstin}`, small: true });
  return out;
}

function footer(kind: "bill" | "receipt" | "invoice", p: PropertySettings, stay?: StaySettings): Block[] {
  const out: Block[] = [{ t: "rule" }];
  if (kind !== "receipt") out.push({ t: "center", text: p.billFooter || "Thank you for staying with us!" });
  else out.push({ t: "center", text: "Thank you!" });
  if (kind !== "receipt" && stay?.checkOutTime) out.push({ t: "center", text: `Check-out time: ${formatTime(stay.checkOutTime).toLowerCase()}`, small: true });
  out.push({ t: "center", text: `This is a computer-generated ${kind === "bill" ? "bill" : kind}.`, small: true });
  out.push({ t: "signature", text: "Authorised signatory" });
  return out;
}

export function floorLabel(floor: number): string {
  return floor === 0 ? "Ground floor" : floor === 1 ? "First floor" : floor === 2 ? "Second floor" : `Floor ${floor}`;
}

/** "Anu (S002)" for staff, "Anandu (S001, Owner)" for the owner. */
function person(name: string | null | undefined, staffId: string | null | undefined, role: string | null | undefined): string | null {
  if (!name) return null;
  const tags = [staffId, role === "owner" ? "Owner" : null].filter(Boolean).join(", ");
  return tags ? `${name} (${tags})` : name;
}

function unitLabel(mode: string, n: number) {
  return mode === "nights" ? `${n} night${n === 1 ? "" : "s"}` : `${n} day${n === 1 ? "" : "s"} (24 h)`;
}

function chargeBlocks(b: BookingRow, due: number): Block[] {
  const out: Block[] = [];
  out.push({ t: "amount", k: `Room ${b.ac ? "AC" : "Non-AC"}: ${unitLabel(b.billing_mode, b.units)} × ${formatINR(b.rate_paise)}`, v: formatINR(b.room_charge_paise) });
  if (b.bed_charge_paise) out.push({ t: "amount", k: `Extra bed × ${b.extra_beds}: ${b.units} × ${formatINR(b.bed_rate_paise)}`, v: formatINR(b.bed_charge_paise) });
  if (b.guest_charge_paise) out.push({ t: "amount", k: `Extra guest charge`, v: formatINR(b.guest_charge_paise) });
  if (b.extra_paise) out.push({ t: "amount", k: `Additional${b.extra_note ? `: ${b.extra_note}` : ""}`, v: formatINR(b.extra_paise) });
  if (b.discount_paise) out.push({ t: "amount", k: "Discount", v: `− ${formatINR(b.discount_paise)}` });
  if (b.status === "cancelled") {
    out.push({ t: "amount", k: `Stay total (${b.cancel_type === "no_show" ? "no-show" : "cancelled"})`, v: formatINR(b.total_paise) });
    out.push({ t: "amount", k: "Cancellation charge", v: formatINR(b.cancel_charge_paise) });
  }
  out.push({ t: "rule" });
  out.push({ t: "amount", k: "Total amount", v: formatINR(due), strong: true });
  return out;
}

function stayBlocks(b: BookingRow): Block[] {
  const inStr = b.actual_check_in_at ? formatDateTime(b.actual_check_in_at) : `${formatDate(b.check_in)}`;
  const outStr = b.actual_check_out_at ? formatDateTime(b.actual_check_out_at) : `${formatDate(b.check_out)}`;
  return [
    { t: "kv", k: "Room", v: `${b.room_number} (${b.ac ? "AC" : "Non-AC"}), ${floorLabel(b.room_floor)}` },
    { t: "kv", k: "Check-in", v: inStr },
    { t: "kv", k: "Check-out", v: outStr },
    { t: "kv", k: "Guests", v: `${b.adults} adult${b.adults === 1 ? "" : "s"}${b.children ? `, ${b.children} child${b.children === 1 ? "" : "ren"}` : ""}${b.extra_beds ? `, ${b.extra_beds} extra bed${b.extra_beds === 1 ? "" : "s"}` : ""}` },
  ];
}

function paymentBlocks(payments: PaymentRow[]): Block[] {
  const valid = payments.filter((p) => !p.voided && p.status === "received");
  if (!valid.length) return [{ t: "text", text: "No payments received yet", small: true }];
  return valid.flatMap((p) => {
    const by = person(p.recorded_by_name, p.recorded_by_staff, p.recorded_by_role);
    return [
      { t: "amount" as const, k: `${formatDateTime(p.received_at)} · ${KIND[p.kind]} · ${METHOD[p.method]}`, v: `${p.kind === "refund" ? "− " : ""}${formatINR(p.amount_paise)}` },
      ...(by || p.receipt_no ? [{ t: "text" as const, text: [p.receipt_no && `Receipt ${p.receipt_no}`, by && `received by ${by}`].filter(Boolean).join(", "), small: true }] : []),
    ];
  });
}

function totalsBlocks(paid: number, balance: number): Block[] {
  const out: Block[] = [{ t: "rule" }, { t: "amount", k: "Total paid", v: formatINR(paid), strong: true }];
  if (balance > 0) out.push({ t: "amount", k: "Balance due", v: formatINR(balance), strong: true });
  else if (balance < 0) out.push({ t: "amount", k: "Refund due to guest", v: formatINR(-balance), strong: true });
  else out.push({ t: "amount", k: "Balance", v: "Fully paid", strong: true });
  return out;
}

interface Input {
  property: PropertySettings;
  stay?: StaySettings;
  booking: BookingRow;
  payments: PaymentRow[];
  due: number;
  bill: { number: string; issued_at: Date; company: Record<string, string | null> | null; issued_by_name?: string | null; issued_by_staff?: string | null; issued_by_role?: string | null } | null;
}

function madeBy(bill: Input["bill"], label: string): Block[] {
  const who = bill ? person(bill.issued_by_name, bill.issued_by_staff, bill.issued_by_role) : null;
  return who ? [{ t: "kv", k: label, v: who }] : [];
}

export function guestBill({ property, stay, booking: b, payments, due, bill }: Input): DocModel {
  const s = paymentSummary(due, payments);
  const number = bill?.number ?? "DRAFT";
  const final = b.status === "checked_out" || b.status === "cancelled";
  const blocks: Block[] = [
    ...header(property),
    { t: "rule" },
    { t: "heading", text: final ? "GUEST BILL" : "GUEST BILL (PROVISIONAL)" },
    { t: "kv", k: "Bill no.", v: number },
    { t: "kv", k: "Booking ID", v: b.code },
    { t: "kv", k: "Bill date", v: formatDate((bill?.issued_at ?? new Date()).toISOString().slice(0, 10)) },
    ...madeBy(bill, "Bill made by"),
    { t: "kv", k: "Guest", v: b.guest_name },
    ...(b.guest_phone ? [{ t: "kv" as const, k: "Phone", v: b.guest_phone }] : []),
    ...stayBlocks(b),
    { t: "rule" },
    ...chargeBlocks(b, due),
    { t: "space" },
    { t: "text", text: "Payments", strong: true },
    ...paymentBlocks(payments),
    ...totalsBlocks(s.paid, s.balance),
    { t: "space" },
    ...footer("bill", property, stay),
  ];
  const shareText = [
    `${property.name} – Bill ${number}`,
    `Guest: ${b.guest_name}`,
    `Room ${b.room_number} (${b.ac ? "AC" : "Non-AC"}), ${formatDate(b.check_in)} to ${formatDate(b.check_out)}`,
    `Total: ${formatINR(due)}`,
    `Paid: ${formatINR(s.paid)}`,
    s.balance > 0 ? `Balance due: ${formatINR(s.balance)}` : s.balance < 0 ? `Refund due: ${formatINR(-s.balance)}` : "Fully paid. Thank you!",
  ].join("\n");
  return { type: "bill", number, title: `Bill ${number}`, blocks, draft: !bill, shareText, guestPhone: b.guest_phone };
}

export function paymentReceipt({ property, booking: b, payments, due }: Input, paymentId: number): DocModel {
  const idx = payments.findIndex((p) => p.id === paymentId);
  if (idx < 0) throw new Error("Payment not found");
  const p = payments[idx];
  // Balance before and after this payment, counting only money actually received before it.
  const before = paymentSummary(due, payments.slice(0, idx));
  const after = paymentSummary(due, payments.slice(0, idx + 1));
  const state = p.voided ? "VOID" : p.status === "pending" ? "PENDING VERIFICATION" : p.status === "not_received" ? "NOT RECEIVED" : null;
  const blocks: Block[] = [
    ...header(property),
    { t: "rule" },
    { t: "heading", text: p.kind === "refund" ? "REFUND RECEIPT" : "PAYMENT RECEIPT" },
    ...(state ? [{ t: "text" as const, text: state, strong: true }] : []),
    { t: "kv", k: "Receipt no.", v: p.receipt_no },
    { t: "kv", k: "Booking ID", v: b.code },
    { t: "kv", k: "Guest", v: b.guest_name },
    { t: "kv", k: "Room", v: `${b.room_number} (${b.ac ? "AC" : "Non-AC"}), ${floorLabel(b.room_floor)}` },
    { t: "kv", k: "Date", v: formatDateTime(p.received_at) },
    { t: "kv", k: "Method", v: METHOD[p.method] },
    ...(p.reference ? [{ t: "kv" as const, k: "Reference", v: p.reference }] : []),
    { t: "rule" },
    { t: "amount", k: p.kind === "refund" ? "Amount refunded" : "Amount received", v: formatINR(p.amount_paise), strong: true },
    { t: "amount", k: "Previous balance", v: formatINR(before.balance) },
    { t: "amount", k: "Updated balance", v: formatINR(after.balance), strong: true },
    { t: "space" },
    ...(person(p.recorded_by_name, p.recorded_by_staff, p.recorded_by_role) ? [{ t: "kv" as const, k: p.kind === "refund" ? "Refunded by" : "Received by", v: person(p.recorded_by_name, p.recorded_by_staff, p.recorded_by_role)! }] : []),
    ...(p.verified_by_name && p.verified_by_staff !== p.recorded_by_staff ? [{ t: "kv" as const, k: "Verified by", v: person(p.verified_by_name, p.verified_by_staff, p.verified_by_role)! }] : []),
    ...footer("receipt", property),
  ];
  const shareText = [
    `${property.name} – Receipt ${p.receipt_no}`,
    `${p.kind === "refund" ? "Refunded" : "Received"} ${formatINR(p.amount_paise)} by ${METHOD[p.method]} from ${b.guest_name}`,
    `Booking ${b.code}, Room ${b.room_number}`,
    after.balance > 0 ? `Balance: ${formatINR(after.balance)}` : "Fully paid. Thank you!",
  ].join("\n");
  return { type: "receipt", number: p.receipt_no, title: `Receipt ${p.receipt_no}`, blocks, draft: !!state, shareText, guestPhone: b.guest_phone };
}

export function companyInvoice({ property, stay, booking: b, payments, due, bill }: Input): DocModel {
  const s = paymentSummary(due, payments);
  const number = bill?.number ?? "DRAFT";
  const c = (bill?.company ?? { name: b.company_name, address: b.company_address, contact: b.company_contact, gstin: b.company_gstin }) as Record<string, string | null>;
  const blocks: Block[] = [
    ...header(property),
    { t: "rule" },
    { t: "heading", text: "INVOICE" },
    { t: "kv", k: "Invoice no.", v: number },
    { t: "kv", k: "Invoice date", v: formatDate((bill?.issued_at ?? new Date()).toISOString().slice(0, 10)) },
    ...madeBy(bill, "Invoice made by"),
    { t: "kv", k: "Booking ID", v: b.code },
    { t: "space" },
    { t: "text", text: "Billed to", strong: true },
    { t: "text", text: c.name ?? "" },
    ...(c.address ? [{ t: "text" as const, text: c.address }] : []),
    ...(c.contact ? [{ t: "text" as const, text: `Contact: ${c.contact}` }] : []),
    ...(c.gstin ? [{ t: "text" as const, text: `GSTIN: ${c.gstin}` }] : []),
    { t: "space" },
    { t: "kv", k: "Guest", v: b.guest_name },
    ...stayBlocks(b),
    { t: "rule" },
    ...chargeBlocks(b, due),
    ...totalsBlocks(s.paid, s.balance),
    { t: "space" },
    ...footer("invoice", property, stay),
  ];
  const shareText = [`${property.name} – Invoice ${number}`, `To: ${c.name ?? ""}`, `Guest: ${b.guest_name}, Room ${b.room_number}`, `Total: ${formatINR(due)}`, `Paid: ${formatINR(s.paid)}`, s.balance > 0 ? `Balance due: ${formatINR(s.balance)}` : "Fully paid."].join("\n");
  return { type: "invoice", number, title: `Invoice ${number}`, blocks, draft: !bill, shareText, guestPhone: b.guest_phone };
}
