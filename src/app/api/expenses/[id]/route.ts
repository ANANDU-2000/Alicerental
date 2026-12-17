import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError } from "@/lib/api";
import { audit, diff } from "@/lib/audit";
import { expenseSchema } from "@/lib/schemas";
import { todayIST } from "@/lib/time";
import { formatINR } from "@/lib/money";

const editSchema = expenseSchema.omit({ clientRef: true }).extend({ version: z.number().int().positive() });

export const PATCH = route<{ id: string }>(async (req, { user, params }) => {
  const id = Number(params.id);
  const input = await readJson(req, editSchema);
  if (input.spentOn > todayIST()) throw new HttpError(400, "The date can't be in the future");
  const sql = db();
  return sql.begin(async (tx) => {
    const [e] = await tx<{ title: string; category: string; amount_paise: number; spent_on: string; method: string; notes: string | null; receipt_file: string | null; version: number; deleted_at: Date | null }[]>`
      select title, category, amount_paise, spent_on, method, notes, receipt_file, version, deleted_at from expenses where id = ${id} for update`;
    if (!e) throw new HttpError(404, "Expense not found");
    if (e.deleted_at) throw new HttpError(409, "This expense was deleted. Restore it first.");
    if (e.version !== input.version) throw new HttpError(409, "Someone else changed this expense. Reload to see the latest version.", "stale");
    const next = { title: input.title, category: input.category, amount_paise: input.amountPaise, spent_on: input.spentOn, method: input.method, notes: input.notes, receipt_file: input.receiptFile };
    const d = diff(e as unknown as Record<string, unknown>, next);
    if (!d.changed) return { id };
    await tx`update expenses set title = ${input.title}, category = ${input.category}, amount_paise = ${input.amountPaise}, spent_on = ${input.spentOn},
             method = ${input.method}, notes = ${input.notes}, receipt_file = ${input.receiptFile}, updated_by = ${user.id}, updated_at = now(),
             version = version + 1 where id = ${id}`;
    if (input.receiptFile) await tx`update files set ref_id = ${id} where id = ${input.receiptFile} and kind = 'expense_receipt'`;
    await audit(tx, user, { action: "expense.updated", entity: "expense", entityId: id, detail: `Expense edited: ${input.title}${e.amount_paise !== input.amountPaise ? ` · ${formatINR(e.amount_paise)} → ${formatINR(input.amountPaise)}` : ""}`, before: d.before, after: d.after });
    return { id };
  });
}, { perm: ["expenses", "edit"] });
