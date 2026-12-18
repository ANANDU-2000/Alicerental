/**
 * Bills, payment receipts and company invoices in the usual Kerala lodge layout:
 * centred letterhead, title row with number and date, guest details in two columns,
 * a particulars table (Sl, Particulars, Days, Rate, Amount), right-aligned totals,
 * the amount in words, one line per payment and a short footer.
 *
 * The same blocks are drawn as HTML (print preview) and as PDF, so what staff see is what prints.
 * No tax lines are added: Alico Haven's GST treatment has not been confirmed, so a GSTIN
 * is printed only when the owner enters one, and the title stays "BILL" / "INVOICE".
 */
import type { BookingRow, PaymentRow } from "./bookings";
import type { PropertySettings, StaySettings } from "./settings";
import { formatINR } from "./money";
import { formatDate, formatTime, dateIST } from "./time";
import { paymentSummary } from "./pricing";

export type DocType = "bill" | "receipt" | "invoice";
export type PaperSize = "80" | "58" | "a4" | "a5";

export type { Align } from "./doc-layout";
import type { Align } from "./doc-layout";
import type { Col } from "./doc-layout";
export type { Col } from "./doc-layout";
export { tableLayout } from "./doc-layout";

export type Block =
  | { t: "logo"; fileId: string }
  | { t: "brand"; text: string }
  | { t: "center"; text: string; small?: boolean; strong?: boolean }
  /** Title with number on the left and date on the right. */
  | { t: "title"; text: string; left: string; right: string }
  /** Label/value pairs, two per row on wide paper, one per row on 58 mm. */
  | { t: "grid"; pairs: [string, string][] }
  | { t: "table"; cols: Col[]; rows: string[][]; small?: boolean }
  | { t: "totals"; rows: { k: string; v: string; strong?: boolean }[] }
  | { t: "words"; text: string }
  | { t: "text"; text: string; small?: boolean; strong?: boolean }
  | { t: "rule" }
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
const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank", other: "Other" };

export function floorLabel(floor: number): string {
  return floor === 0 ? "Ground floor" : floor === 1 ? "First floor" : floor === 2 ? "Second floor" : `Floor ${floor}`;
}

/** "Anu (S002)" for staff, "Anandu (S001, Owner)" for the owner. */
function person(name: string | null | undefined, staffId: string | null | undefined, role: string | null | undefined): string | null {
  if (!name) return null;
  const tags = [staffId, role === "owner" ? "Owner" : null].filter(Boolean).join(", ");
  return tags ? `${name} (${tags})` : name;
}

/** 2,000.00 */
function amt(paise: number): string {
  return new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);
}

function shortDate(d: Date | string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "2-digit" }).format(new Date(d));
}

function dateTime(d: Date | string): string {
  const x = new Date(d);
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric" }).format(x);
  const time = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(x);
  return `${date} ${time}`;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const rest = r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? ` ${ONES[r % 10]}` : ""}`;
  return [h ? `${ONES[h]} Hundred` : "", rest].filter(Boolean).join(" ");
}

/** Indian numbering: 4,50,000 → "Four Lakh Fifty Thousand". */
function indianWords(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(`${indianWords(crore)} Crore`);
  if (lakh) parts.push(`${below1000(lakh)} Lakh`);
  if (thousand) parts.push(`${below1000(thousand)} Thousand`);
  if (n) parts.push(below1000(n));
  return parts.join(" ");
}

export function rupeesInWords(paise: number): string {
  const p = Math.abs(Math.round(paise));
  const rupees = Math.floor(p / 100), ps = p % 100;
  return `Rupees ${indianWords(rupees)}${ps ? ` and ${indianWords(ps)} Paise` : ""} Only`;
}

/** Letterhead, all from Business settings. Only what the owner filled in is printed. */
function header(p: PropertySettings): Block[] {
  const out: Block[] = [];
  if (p.logoFileId) out.push({ t: "logo", fileId: p.logoFileId });
  out.push({ t: "brand", text: p.name.toUpperCase() });
  const address = p.address.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(", ");
  if (address) out.push({ t: "center", text: address, small: true });
  const contact = [p.phone && `Ph: ${p.phone}`, p.whatsapp && p.whatsapp !== p.phone && `WhatsApp: ${p.whatsapp}`, p.email && `Email: ${p.email}`].filter(Boolean).join(" | ");
  if (contact) out.push({ t: "center", text: contact, small: true });
  if (p.gstin) out.push({ t: "center", text: `GSTIN: ${p.gstin}`, small: true, strong: true });
  out.push({ t: "rule" });
  return out;
}

function guestGrid(b: BookingRow): Block {
  const inStr = b.actual_check_in_at ? dateTime(b.actual_check_in_at) : formatDate(b.check_in);
  const outStr = b.actual_check_out_at ? dateTime(b.actual_check_out_at) : formatDate(b.check_out);
  const guests = `${b.adults} Adult${b.adults === 1 ? "" : "s"}${b.children ? `, ${b.children} Child${b.children === 1 ? "" : "ren"}` : ""}`;
  return {
    t: "grid",
    pairs: [
      ["Guest", b.guest_name],
      ["Phone", b.guest_phone ?? "-"],
      ["Room", `${b.room_number}, ${floorLabel(b.room_floor)}`],
      ["Type", b.ac ? "AC" : "Non-AC"],
      ["Check-in", inStr],
      ["Check-out", outStr],
      ["Guests", guests],
      ["Booking ID", b.code],
    ],
  };
}

const PARTICULARS: Col[] = [
  { h: "Sl", w: 0.07, tw: 0, align: "c" },
  { h: "Particulars", w: 0.43, tw: 0.36 },
  { h: "Days", w: 0.1, tw: 0.12, align: "c" },
  { h: "Rate", w: 0.18, tw: 0.24, align: "r" },
  { h: "Amount", w: 0.22, tw: 0.28, align: "r" },
];

function particulars(b: BookingRow): Block {
  const rows: string[][] = [];
  const days = String(b.units);
  const push = (label: string, d: string, rate: string, amount: string) => rows.push([String(rows.length + 1), label, d, rate, amount]);
  if (b.status === "cancelled") {
    push(`${b.cancel_type === "no_show" ? "No-show" : "Cancellation"} charge, Room ${b.room_number}`, "", "", amt(b.cancel_charge_paise));
  } else {
    push(`Room ${b.room_number} ${b.ac ? "AC" : "Non-AC"} rent${b.billing_mode === "hours24" ? " (24 h)" : ""}`, days, amt(b.rate_paise), amt(b.room_charge_paise));
    if (b.bed_charge_paise) push(`Extra bed × ${b.extra_beds}`, days, amt(Math.round(b.bed_charge_paise / Math.max(1, b.units))), amt(b.bed_charge_paise));
    if (b.guest_charge_paise) push("Extra person charge", days, amt(Math.round(b.guest_charge_paise / Math.max(1, b.units))), amt(b.guest_charge_paise));
    if (b.extra_paise) push(b.extra_note ? b.extra_note : "Other charges", "", "", amt(b.extra_paise));
    if (b.discount_paise) push("Less: Discount", "", "", `-${amt(b.discount_paise)}`);
  }
  return { t: "table", cols: PARTICULARS, rows };
}

/** ₹5,000.00 — totals keep paise so they match the table. */
const rs = (paise: number) => `₹${amt(paise)}`;

function totals(due: number, paid: number, balance: number): Block {
  const rows: { k: string; v: string; strong?: boolean }[] = [{ k: "Total", v: rs(due), strong: true }];
  rows.push({ k: "Paid", v: rs(paid) });
  if (balance > 0) rows.push({ k: "Balance due", v: rs(balance), strong: true });
  else if (balance < 0) rows.push({ k: "Refund due", v: rs(-balance), strong: true });
  else rows.push({ k: "Balance", v: "Nil (fully paid)", strong: true });
  return { t: "totals", rows };
}

function paymentsTable(payments: PaymentRow[]): Block[] {
  const valid = payments.filter((p) => !p.voided && p.status === "received");
  if (!valid.length) return [];
  return [
    { t: "text", text: "Payments received", strong: true, small: true },
    {
      t: "table",
      small: true,
      cols: [
        { h: "Date", w: 0.16, tw: 0.25 },
        { h: "Mode", w: 0.13, tw: 0.2 },
        { h: "Rcpt No", w: 0.17, tw: 0.25 },
        { h: "Received by", w: 0.32, tw: 0 },
        { h: "Amount", w: 0.22, tw: 0.3, align: "r" },
      ],
      rows: valid.map((p) => [
        shortDate(p.received_at),
        `${METHOD[p.method]}${p.kind === "refund" ? " (refund)" : ""}`,
        p.receipt_no,
        person(p.recorded_by_name, p.recorded_by_staff, p.recorded_by_role) ?? "-",
        `${p.kind === "refund" ? "-" : ""}${amt(p.amount_paise)}`,
      ]),
    },
  ];
}

function footer(kind: DocType, p: PropertySettings, stay: StaySettings | undefined, preparedBy: string | null): Block[] {
  const out: Block[] = [{ t: "rule" }];
  out.push({ t: "center", text: kind === "receipt" ? "Thank you!" : p.billFooter || "Thank you for staying with us. Visit again!" });
  const note = [
    kind !== "receipt" && stay?.checkOutTime ? `Check-out time ${formatTime(stay.checkOutTime).toLowerCase()}` : null,
    `Computer generated ${kind === "receipt" ? "receipt" : kind === "invoice" ? "invoice" : "bill"}`,
  ].filter(Boolean).join(" | ");
  out.push({ t: "center", text: note, small: true });
  if (preparedBy) out.push({ t: "center", text: `${kind === "receipt" ? "Received by" : "Prepared by"}: ${preparedBy}`, small: true });
  out.push({ t: "signature", text: "Authorised signatory" });
  return out;
}

interface Input {
  property: PropertySettings;
  stay?: StaySettings;
  booking: BookingRow;
  payments: PaymentRow[];
  due: number;
  bill: { number: string; issued_at: Date; company: Record<string, string | null> | null; issued_by_name?: string | null; issued_by_staff?: string | null; issued_by_role?: string | null } | null;
  /** The owner's UPI details from Settings, printed on a bill that still has a balance. */
  upi?: { upiId: string; upiName: string } | null;
}

function upiLine(upi: Input["upi"], balance: number): Block[] {
  if (!upi?.upiId || balance <= 0) return [];
  return [{ t: "center", text: `Pay the balance by UPI: ${upi.upiId}${upi.upiName ? ` (${upi.upiName})` : ""}`, small: true }];
}

function issuedDate(bill: Input["bill"]) {
  return formatDate(dateIST(bill?.issued_at ?? new Date()));
}

export function guestBill({ property, stay, booking: b, payments, due, bill, upi }: Input): DocModel {
  const s = paymentSummary(due, payments);
  const number = bill?.number ?? "DRAFT";
  const final = b.status === "checked_out" || b.status === "cancelled";
  const prepared = bill ? person(bill.issued_by_name, bill.issued_by_staff, bill.issued_by_role) : null;
  const blocks: Block[] = [
    ...header(property),
    { t: "title", text: final ? "BILL" : "BILL (PROVISIONAL)", left: `Bill No: ${number}`, right: `Date: ${issuedDate(bill)}` },
    guestGrid(b),
    particulars(b),
    totals(due, s.paid, s.balance),
    { t: "words", text: rupeesInWords(due) },
    ...paymentsTable(payments),
    ...upiLine(upi, s.balance),
    ...footer("bill", property, stay, prepared),
  ];
  const shareText = [
    `${property.name} – Bill ${number}`,
    `Guest: ${b.guest_name}`,
    `Room ${b.room_number} (${b.ac ? "AC" : "Non-AC"}), ${formatDate(b.check_in)} to ${formatDate(b.check_out)}`,
    `Total: ${formatINR(due)}`,
    `Paid: ${formatINR(s.paid)}`,
    s.balance > 0 ? `Balance due: ${formatINR(s.balance)}` : s.balance < 0 ? `Refund due: ${formatINR(-s.balance)}` : "Fully paid. Thank you!",
    s.balance > 0 && upi?.upiId ? `UPI: ${upi.upiId}` : "",
  ].filter(Boolean).join("\n");
  return { type: "bill", number, title: `Bill ${number}`, blocks, draft: !bill, shareText, guestPhone: b.guest_phone };
}

export function paymentReceipt({ property, booking: b, payments, due }: Input, paymentId: number): DocModel {
  const idx = payments.findIndex((p) => p.id === paymentId);
  if (idx < 0) throw new Error("Payment not found");
  const p = payments[idx];
  // Balance after this payment, counting only money actually received up to it.
  const after = paymentSummary(due, payments.slice(0, idx + 1));
  const state = p.voided ? "VOID" : p.status === "pending" ? "PENDING VERIFICATION" : p.status === "not_received" ? "NOT RECEIVED" : null;
  const refund = p.kind === "refund";
  const receivedBy = person(p.recorded_by_name, p.recorded_by_staff, p.recorded_by_role);
  const pairs: [string, string][] = [
    [refund ? "Paid to" : "Received from", b.guest_name],
    ["Booking ID", b.code],
    ["Room", `${b.room_number} ${b.ac ? "AC" : "Non-AC"}, ${floorLabel(b.room_floor)}`],
    ["Towards", KIND[p.kind]],
    ["Mode", METHOD[p.method]],
    ["Reference", p.reference ?? "-"],
  ];
  if (p.verified_by_name && p.verified_by_staff !== p.recorded_by_staff) pairs.push(["Verified by", person(p.verified_by_name, p.verified_by_staff, p.verified_by_role)!]);
  const blocks: Block[] = [
    ...header(property),
    { t: "title", text: refund ? "REFUND RECEIPT" : "RECEIPT", left: `Rcpt No: ${p.receipt_no}`, right: `Date: ${dateTime(p.received_at)}` },
    ...(state ? [{ t: "center" as const, text: state, strong: true }] : []),
    { t: "grid", pairs },
    {
      t: "totals",
      rows: [
        { k: refund ? "Amount refunded" : "Amount received", v: rs(p.amount_paise), strong: true },
        { k: "Bill total", v: rs(due) },
        { k: "Balance", v: after.balance > 0 ? rs(after.balance) : after.balance < 0 ? `${rs(-after.balance)} refund due` : "Nil" },
      ],
    },
    { t: "words", text: rupeesInWords(p.amount_paise) },
    ...footer("receipt", property, undefined, receivedBy),
  ];
  const shareText = [
    `${property.name} – Receipt ${p.receipt_no}`,
    `${refund ? "Refunded" : "Received"} ${formatINR(p.amount_paise)} by ${METHOD[p.method]} ${refund ? "to" : "from"} ${b.guest_name}`,
    `Booking ${b.code}, Room ${b.room_number}`,
    after.balance > 0 ? `Balance: ${formatINR(after.balance)}` : "Fully paid. Thank you!",
  ].join("\n");
  return { type: "receipt", number: p.receipt_no, title: `Receipt ${p.receipt_no}`, blocks, draft: !!state, shareText, guestPhone: b.guest_phone };
}

export function companyInvoice({ property, stay, booking: b, payments, due, bill }: Input): DocModel {
  const s = paymentSummary(due, payments);
  const number = bill?.number ?? "DRAFT";
  const c = (bill?.company ?? { name: b.company_name, address: b.company_address, contact: b.company_contact, gstin: b.company_gstin }) as Record<string, string | null>;
  const prepared = bill ? person(bill.issued_by_name, bill.issued_by_staff, bill.issued_by_role) : null;
  const billedTo: [string, string][] = [["Billed to", c.name ?? ""]];
  if (c.gstin) billedTo.push(["GSTIN", c.gstin]);
  if (c.address) billedTo.push(["Address", c.address]);
  if (c.contact) billedTo.push(["Contact", c.contact]);
  const blocks: Block[] = [
    ...header(property),
    { t: "title", text: "INVOICE", left: `Invoice No: ${number}`, right: `Date: ${issuedDate(bill)}` },
    { t: "grid", pairs: billedTo },
    guestGrid(b),
    particulars(b),
    totals(due, s.paid, s.balance),
    { t: "words", text: rupeesInWords(due) },
    ...paymentsTable(payments),
    ...footer("invoice", property, stay, prepared),
  ];
  const shareText = [`${property.name} – Invoice ${number}`, `To: ${c.name ?? ""}`, `Guest: ${b.guest_name}, Room ${b.room_number}`, `Total: ${formatINR(due)}`, `Paid: ${formatINR(s.paid)}`, s.balance > 0 ? `Balance due: ${formatINR(s.balance)}` : "Fully paid."].join("\n");
  return { type: "invoice", number, title: `Invoice ${number}`, blocks, draft: !bill, shareText, guestPhone: b.guest_phone };
}
