import { db, lockClientRef } from "@/lib/db";
import { route, readJson, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { expenseSchema, EXPENSE_CATEGORIES, METHODS } from "@/lib/schemas";
import { isDate, todayIST, addDays } from "@/lib/time";
import { formatINR } from "@/lib/money";
import { can } from "@/lib/permissions";

export const GET = route(async (req, { user }) => {
  // Totals are for the owner and accounts. Other staff see only the expenses they added.
  const full = can(user, "reports", "view");
  const p = req.nextUrl.searchParams;
  const today = todayIST();
  const from = p.get("from") || `${today.slice(0, 8)}01`;
  const to = p.get("to") || today;
  if (!isDate(from) || !isDate(to) || to < from) throw new HttpError(400, "Choose valid dates");
  const category = p.get("category") ?? "";
  const method = p.get("method") ?? "";
  const q = (p.get("q") ?? "").trim().slice(0, 60);
  const deleted = p.get("deleted") === "1";
  const sql = db();
  const conds = [sql`e.spent_on between ${from}::date and ${to}::date`, deleted ? sql`e.deleted_at is not null` : sql`e.deleted_at is null`];
  if ((EXPENSE_CATEGORIES as readonly string[]).includes(category)) conds.push(sql`e.category = ${category}`);
  if ((METHODS as readonly string[]).includes(method)) conds.push(sql`e.method = ${method}`);
  if (!full) conds.push(sql`e.created_by = ${user.id}`);
  if (q) conds.push(sql`(e.title ilike ${"%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%"} or e.notes ilike ${"%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%"})`);
  const where = conds.reduce((a, c) => sql`${a} and ${c}`);
  const [items, byCategory, byDay] = await Promise.all([
    sql`
      select e.id, e.title, e.category, e.amount_paise, e.spent_on, e.method, e.notes, e.receipt_file, e.version, e.created_by,
             e.created_at, e.updated_at, e.deleted_at, e.delete_reason, cu.name as created_by_name, cu.staff_id as created_by_staff,
             uu.name as updated_by_name, du.name as deleted_by_name
      from expenses e left join users cu on cu.id = e.created_by left join users uu on uu.id = e.updated_by left join users du on du.id = e.deleted_by
      where ${where} order by e.spent_on desc, e.id desc limit 500`,
    sql<{ category: string; total: number }[]>`select category, sum(amount_paise)::int as total from expenses e where ${where} group by category order by total desc`,
    sql<{ day: string; total: number }[]>`select spent_on as day, sum(amount_paise)::int as total from expenses e where ${where} group by spent_on order by spent_on desc`,
  ]);
  const total = byCategory.reduce((s, c) => s + c.total, 0);
  if (!full) return { from, to, items, byCategory: null, byDay: null, total: null, ownOnly: true };
  return { from, to, items, byCategory, byDay, total, ownOnly: false };
}, { perm: ["expenses", "view"] });

export const POST = route(async (req, { user }) => {
  const input = await readJson(req, expenseSchema);
  if (input.spentOn > todayIST()) throw new HttpError(400, "The date can't be in the future");
  if (input.spentOn < addDays(todayIST(), -366)) throw new HttpError(400, "The date is more than a year ago");
  const sql = db();
  return sql.begin(async (tx) => {
    if (input.clientRef) {
      await lockClientRef(tx, input.clientRef);
      const [dup] = await tx<{ id: number }[]>`select id from expenses where client_ref = ${input.clientRef}`;
      if (dup) return { id: dup.id, duplicate: true };
    }
    const [e] = await tx<{ id: number }[]>`
      insert into expenses (client_ref, title, category, amount_paise, spent_on, method, notes, receipt_file, created_by, updated_by)
      values (${input.clientRef ?? null}, ${input.title}, ${input.category}, ${input.amountPaise}, ${input.spentOn}, ${input.method},
              ${input.notes}, ${input.receiptFile}, ${user.id}, ${user.id}) returning id`;
    if (input.receiptFile) await tx`update files set ref_id = ${e.id} where id = ${input.receiptFile} and kind = 'expense_receipt'`;
    await audit(tx, user, { action: "expense.created", entity: "expense", entityId: e.id, detail: `Expense: ${input.title} · ${formatINR(input.amountPaise)} (${input.category}, ${({ cash: "cash", upi: "UPI", bank: "bank transfer", other: "other" } as Record<string, string>)[input.method] ?? input.method})`, after: input });
    return { id: e.id, duplicate: false };
  });
}, { perm: ["expenses", "create"] });
