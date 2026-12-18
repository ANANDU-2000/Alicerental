import { db } from "@/lib/db";
import { route, HttpError, requirePerm } from "@/lib/api";
import { audit } from "@/lib/audit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Serves an uploaded file to signed-in staff only. */
export const GET = route<{ id: string }>(async (_req, { user, params }) => {
  if (!UUID.test(params.id)) throw new HttpError(404, "File not found");
  const sql = db();
  const [f] = await sql<{ mime: string; data: Buffer; kind: string; ref_id: number | null }[]>`select mime, data, kind, ref_id from files where id = ${params.id} and deleted_at is null`;
  if (!f) throw new HttpError(404, "File not found");
  // Guest IDs: owner and reception only, never cached, and every view is logged.
  const guestId = f.kind === "guest_id";
  if (guestId) {
    requirePerm(user, "checkin", "edit");
    await audit(sql, user, { action: "guest_id.viewed", entity: "file", entityId: params.id, bookingId: f.ref_id ?? undefined, detail: "Guest ID viewed" });
  }
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": f.mime,
      "Cache-Control": guestId ? "private, no-store" : "private, max-age=86400",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

/** Removes a room photo (kept in the database, hidden). */
export const DELETE = route<{ id: string }>(async (_req, { user, params }) => {
  if (!UUID.test(params.id)) throw new HttpError(404, "File not found");
  const sql = db();
  const [f] = await sql<{ kind: string; ref_id: number | null }[]>`select kind, ref_id from files where id = ${params.id} and deleted_at is null`;
  if (!f) throw new HttpError(404, "File not found");
  if (f.kind === "room_photo") requirePerm(user, "rooms", "edit");
  else if (f.kind === "upi_qr") requirePerm(user, "settings", "edit");
  else if (f.kind === "guest_id") requirePerm(user, "checkin", "edit");
  else requirePerm(user, "expenses", "edit");
  await sql`update files set deleted_at = now() where id = ${params.id}`;
  await audit(sql, user, { action: "file.removed", entity: "file", entityId: params.id, bookingId: f.kind === "guest_id" ? f.ref_id ?? undefined : undefined, detail: `${f.kind === "room_photo" ? "Room photo" : f.kind === "upi_qr" ? "UPI QR image" : f.kind === "guest_id" ? "Guest ID" : "Expense receipt"} removed` });
  return { ok: true };
});
