import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError, requirePerm } from "@/lib/api";
import { audit } from "@/lib/audit";
import { formatINR } from "@/lib/money";

const schema = z.object({
  version: z.number().int().positive(),
  restore: z.boolean().default(false),
  reason: z.string().trim().max(200).optional().nullable(),
});

/** Soft-delete (or restore) an expense. The record is kept and marked. */
export const POST = route<{ id: string }>(async (req, { user, params }) => {
  const id = Number(params.id);
  const { version, restore, reason } = await readJson(req, schema);
  if (restore) requirePerm(user, "expenses", "edit");
  if (!restore && (!reason || reason.length < 3)) throw new HttpError(400, "Give a reason for deleting this expense");
  const sql = db();
  return sql.begin(async (tx) => {
    const [e] = await tx<{ title: string; amount_paise: number; version: number; deleted_at: Date | null }[]>`select title, amount_paise, version, deleted_at from expenses where id = ${id} for update`;
    if (!e) throw new HttpError(404, "Expense not found");
    if (e.version !== version) throw new HttpError(409, "Someone else changed this expense. Reload to see the latest version.", "stale");
    if (restore) {
      if (!e.deleted_at) return { id };
      await tx`update expenses set deleted_at = null, deleted_by = null, delete_reason = null, updated_by = ${user.id}, updated_at = now(), version = version + 1 where id = ${id}`;
    } else {
      if (e.deleted_at) return { id };
      await tx`update expenses set deleted_at = now(), deleted_by = ${user.id}, delete_reason = ${reason ?? null}, version = version + 1 where id = ${id}`;
    }
    await audit(tx, user, { action: restore ? "expense.restored" : "expense.deleted", entity: "expense", entityId: id, detail: `Expense ${restore ? "restored" : "deleted"}: ${e.title} · ${formatINR(e.amount_paise)}${!restore && reason ? ` · ${reason}` : ""}`, before: { deleted: !!e.deleted_at }, after: { deleted: !restore } });
    return { id };
  });
}, { perm: ["expenses", "delete"] });
