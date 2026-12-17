import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError, requirePerm } from "@/lib/api";
import { audit } from "@/lib/audit";

const schema = z.object({
  kind: z.enum(["guest", "invoice"]),
  /** Set to replace the current bill with a corrected one (new number, old one kept). */
  reissueReason: z.string().trim().min(3, "Give a reason for the correction").max(200).optional(),
});

/**
 * Issues a bill number for a booking. Calling it again returns the same bill, so a double
 * tap never creates two numbers. A correction supersedes the old bill and keeps it on record.
 */
export const POST = route<{ id: string }>(async (req, { user, params }) => {
  const bookingId = Number(params.id);
  const { kind, reissueReason } = await readJson(req, schema);
  if (reissueReason) requirePerm(user, "bills", "edit");
  const sql = db();
  return sql.begin(async (tx) => {
    const [b] = await tx<{ id: number; code: string; company_name: string | null; company_address: string | null; company_contact: string | null; company_gstin: string | null }[]>`
      select id, code, company_name, company_address, company_contact, company_gstin from bookings where id = ${bookingId} for update`;
    if (!b) throw new HttpError(404, "Booking not found");
    if (kind === "invoice" && !b.company_name) throw new HttpError(400, "Add the company name to the booking before making an invoice", "invalid");
    const [current] = await tx<{ id: number; number: string }[]>`select id, number from bills where booking_id = ${bookingId} and kind = ${kind} and superseded_at is null`;
    if (current && !reissueReason) return { id: current.id, number: current.number, existing: true };
    const yy = new Date().getFullYear().toString().slice(2);
    const [{ n }] = kind === "invoice" ? await tx<{ n: number }[]>`select nextval('invoice_seq')::int as n` : await tx<{ n: number }[]>`select nextval('bill_seq')::int as n`;
    const number = `${kind === "invoice" ? "INV" : "B"}${yy}-${String(n).padStart(4, "0")}`;
    const company = kind === "invoice" ? { name: b.company_name, address: b.company_address, contact: b.company_contact, gstin: b.company_gstin } : null;
    if (current) await tx`update bills set superseded_at = now(), reason = ${reissueReason ?? null} where id = ${current.id}`;
    const [bill] = await tx<{ id: number }[]>`
      insert into bills (number, booking_id, kind, company, issued_by) values (${number}, ${bookingId}, ${kind}, ${company ? tx.json(company) : null}, ${user.id}) returning id`;
    if (current) await tx`update bills set superseded_by = ${bill.id} where id = ${current.id}`;
    await audit(tx, user, {
      action: current ? "bill.reissued" : "bill.issued",
      entity: "bill",
      entityId: bill.id,
      bookingId,
      detail: current ? `${b.code} · ${kind === "invoice" ? "Invoice" : "Bill"} ${current.number} replaced by ${number}: ${reissueReason}` : `${b.code} · ${kind === "invoice" ? "Invoice" : "Bill"} ${number} issued`,
      before: current ? { number: current.number } : undefined,
      after: { number },
    });
    return { id: bill.id, number, existing: false };
  });
}, { perm: ["bills", "create"] });
