import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError, requirePerm } from "@/lib/api";
import { audit } from "@/lib/audit";
import { daySummary } from "@/lib/closing";
import { isDate, todayIST, formatDate } from "@/lib/time";
import { formatINR } from "@/lib/money";

export const GET = route(async (req) => {
  const day = req.nextUrl.searchParams.get("day") || todayIST();
  if (!isDate(day)) throw new HttpError(400, "Choose a valid date");
  if (day > todayIST()) throw new HttpError(400, "That day hasn't happened yet");
  return daySummary(day);
}, { perm: ["closing", "view"] });

const date = z.string().refine(isDate, "Choose a valid date");
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("opening"), day: date, amountPaise: z.number().int().min(0).max(100_000_000) }),
  z.object({ action: z.literal("adjust"), day: date, kind: z.enum(["adjustment", "withdrawal", "deposit"]), amountPaise: z.number().int().refine((v) => v !== 0, "Enter an amount").refine((v) => Math.abs(v) <= 100_000_000), reason: z.string().trim().min(3, "Give a reason").max(300) }),
  z.object({ action: z.literal("close"), day: date, note: z.string().trim().max(500).optional().nullable().transform((v) => v || null) }),
]);

export const POST = route(async (req, { user }) => {
  const input = await readJson(req, schema);
  if (input.day > todayIST()) throw new HttpError(400, "That day hasn't happened yet");
  const sql = db();
  if (input.action === "close") requirePerm(user, "closing", "create");
  else requirePerm(user, "closing", "edit");
  return sql.begin(async (tx) => {
    await tx`insert into cash_days (day) values (${input.day}) on conflict (day) do nothing`;
    const [cd] = await tx<{ opening_cash_paise: number | null; closed_at: Date | null }[]>`select opening_cash_paise, closed_at from cash_days where day = ${input.day} for update`;
    if (input.action === "opening") {
      if (cd.closed_at) throw new HttpError(409, "This day is closed. Record a cash adjustment instead.", "closed");
      await tx`update cash_days set opening_cash_paise = ${input.amountPaise}, opening_set_by = ${user.id}, opening_set_at = now(), version = version + 1 where day = ${input.day}`;
      await audit(tx, user, { action: "closing.opening", entity: "day", entityId: input.day, detail: `Opening cash for ${formatDate(input.day)} set to ${formatINR(input.amountPaise)}`, before: { opening: cd.opening_cash_paise }, after: { opening: input.amountPaise } });
    } else if (input.action === "adjust") {
      const amount = input.kind === "withdrawal" ? -Math.abs(input.amountPaise) : input.kind === "deposit" ? Math.abs(input.amountPaise) : input.amountPaise;
      await tx`insert into cash_adjustments (day, kind, amount_paise, reason, by_user) values (${input.day}, ${input.kind}, ${amount}, ${input.reason}, ${user.id})`;
      await tx`update cash_days set version = version + 1 where day = ${input.day}`;
      await audit(tx, user, { action: "closing.adjustment", entity: "day", entityId: input.day, detail: `Cash ${input.kind} on ${formatDate(input.day)}: ${amount > 0 ? "+" : "−"}${formatINR(Math.abs(amount))} · ${input.reason}${cd.closed_at ? " (after closing)" : ""}`, after: { kind: input.kind, amount, reason: input.reason } });
    } else {
      if (cd.closed_at) throw new HttpError(409, "This day is already closed", "closed");
      const summary = await daySummary(input.day);
      const { closed: _c, adjustments: _a, ...snapshot } = summary;
      await tx`update cash_days set closed_at = now(), closed_by = ${user.id}, close_note = ${input.note}, snapshot = ${tx.json(snapshot as never)}, version = version + 1 where day = ${input.day}`;
      await audit(tx, user, { action: "closing.closed", entity: "day", entityId: input.day, detail: `Day closed: ${formatDate(input.day)} · collected ${formatINR(summary.collectedTotal)} · expenses ${formatINR(summary.expenses.total)}${summary.cash.expectedClosing !== null ? ` · expected cash ${formatINR(summary.cash.expectedClosing)}` : ""}`, after: { collected: summary.collectedTotal, expenses: summary.expenses.total, expectedCash: summary.cash.expectedClosing } });
    }
    return { ok: true };
  });
});
