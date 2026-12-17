import type postgres from "postgres";
import type { Tx } from "./db";
import type { SessionUser } from "./auth";

type Sql = postgres.Sql | Tx;

export interface AuditEntry {
  action: string;
  entity?: string;
  entityId?: string | number | null;
  bookingId?: number | null;
  detail: string;
  before?: unknown;
  after?: unknown;
}

/** Writes one line to the audit trail. Call inside the same transaction as the change. */
export async function audit(sql: Sql, user: SessionUser | null, e: AuditEntry) {
  await sql`
    insert into activity (user_id, staff_id, user_name, action, entity, entity_id, booking_id, detail, before, after)
    values (${user?.id ?? null}, ${user?.staff_id ?? null}, ${user?.name ?? null}, ${e.action}, ${e.entity ?? null},
            ${e.entityId != null ? String(e.entityId) : null}, ${e.bookingId ?? null}, ${e.detail},
            ${e.before === undefined ? null : sql.json(e.before as postgres.JSONValue)},
            ${e.after === undefined ? null : sql.json(e.after as postgres.JSONValue)})`;
}

/** Only the fields that changed, for before/after columns. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const k of Object.keys(after)) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
      b[k] = before[k];
      a[k] = after[k];
    }
  }
  return { before: b, after: a, changed: Object.keys(a).length > 0 };
}
