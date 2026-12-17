import { db } from "@/lib/db";
import { route, HttpError, requirePerm } from "@/lib/api";
import { audit } from "@/lib/audit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Serves an uploaded file to signed-in staff only. */
export const GET = route<{ id: string }>(async (_req, { params }) => {
  if (!UUID.test(params.id)) throw new HttpError(404, "File not found");
  const [f] = await db()<{ mime: string; data: Buffer }[]>`select mime, data from files where id = ${params.id} and deleted_at is null`;
  if (!f) throw new HttpError(404, "File not found");
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": f.mime,
      "Cache-Control": "private, max-age=86400",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

/** Removes a room photo (kept in the database, hidden). */
export const DELETE = route<{ id: string }>(async (_req, { user, params }) => {
  if (!UUID.test(params.id)) throw new HttpError(404, "File not found");
  const sql = db();
  const [f] = await sql<{ kind: string }[]>`select kind from files where id = ${params.id} and deleted_at is null`;
  if (!f) throw new HttpError(404, "File not found");
  if (f.kind === "room_photo") requirePerm(user, "rooms", "edit");
  else if (f.kind === "upi_qr") requirePerm(user, "settings", "edit");
  else requirePerm(user, "expenses", "edit");
  await sql`update files set deleted_at = now() where id = ${params.id}`;
  await audit(sql, user, { action: "file.removed", entity: "file", entityId: params.id, detail: `${f.kind === "room_photo" ? "Room photo" : f.kind === "upi_qr" ? "UPI QR image" : "Expense receipt"} removed` });
  return { ok: true };
});
