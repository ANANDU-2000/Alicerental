import { db } from "@/lib/db";
import { route, HttpError, requirePerm } from "@/lib/api";
import { audit } from "@/lib/audit";

const MAX = 2_000_000;
const KINDS = { room_photo: ["rooms", "edit"], upi_qr: ["settings", "edit"], logo: ["settings", "edit"], expense_receipt: ["expenses", "create"], guest_id: ["checkin", "edit"] } as const;
const PDF_OK = new Set(["expense_receipt", "guest_id"]);

/** Checks the first bytes so a renamed file can't pass as an image. */
function sniff(buf: Buffer): string | null {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (buf.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  return null;
}

/** Upload one image (JPEG, PNG or WebP; PDF also allowed for expense receipts and guest IDs), up to 2 MB. */
export const POST = route(async (req, { user }) => {
  const form = await req.formData().catch(() => null);
  if (!form) throw new HttpError(400, "Upload a file");
  const kind = String(form.get("kind") ?? "") as keyof typeof KINDS;
  if (!(kind in KINDS)) throw new HttpError(400, "Unknown upload type");
  requirePerm(user, KINDS[kind][0], KINDS[kind][1]);
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Choose a file to upload");
  if (file.size === 0) throw new HttpError(400, "The file is empty");
  if (file.size > MAX) throw new HttpError(413, "The file is larger than 2 MB. Use a smaller photo.");
  const buf = Buffer.from(await file.arrayBuffer());
  const mime = sniff(buf);
  if (!mime || (mime === "application/pdf" && !PDF_OK.has(kind))) throw new HttpError(415, "Use a JPEG, PNG or WebP image");
  if (kind === "logo" && mime !== "image/png" && mime !== "image/jpeg") throw new HttpError(415, "Use a PNG or JPEG image for the logo");
  const refId = Number(form.get("refId") ?? 0) || null;
  const sql = db();
  let guestCode = "";
  if (kind === "guest_id") {
    if (!refId) throw new HttpError(400, "Booking is missing");
    const [b] = await sql<{ code: string; status: string }[]>`select code, status from bookings where id = ${refId}`;
    if (!b) throw new HttpError(404, "Booking not found");
    if (b.status === "cancelled") throw new HttpError(409, "This booking is cancelled");
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from files where kind = 'guest_id' and ref_id = ${refId} and deleted_at is null`;
    if (n >= 6) throw new HttpError(409, "A booking can have up to 6 ID files. Remove one first.");
    guestCode = b.code;
  }
  if (kind === "room_photo") {
    if (!refId) throw new HttpError(400, "Room is missing");
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from files where kind = 'room_photo' and ref_id = ${refId} and deleted_at is null`;
    if (n >= 4) throw new HttpError(409, "A room can have up to 4 photos. Remove one first.");
  }
  const [row] = await sql<{ id: string }[]>`
    insert into files (kind, ref_id, mime, size, data, created_by) values (${kind}, ${refId}, ${mime}, ${buf.length}, ${buf}, ${user.id}) returning id`;
  await audit(sql, user, { action: "file.uploaded", entity: "file", entityId: row.id, bookingId: kind === "guest_id" ? refId : undefined, detail: kind === "guest_id" ? `${guestCode} · Guest ID ${mime === "application/pdf" ? "PDF" : "photo"} added` : `${kind === "room_photo" ? "Room photo" : kind === "upi_qr" ? "UPI QR image" : kind === "logo" ? "Logo" : "Expense receipt"} uploaded` });
  return { id: row.id };
});
