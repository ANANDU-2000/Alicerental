import { db } from "./db";
import { balances } from "./bookings";

export interface DaySummary {
  day: string;
  opening: number | null;
  openingSetBy: string | null;
  cash: { received: number; refunds: number; expenses: number; adjustments: number; expectedClosing: number | null };
  digital: { upi: number; bank: number; other: number; refunds: number };
  collectedTotal: number;
  pendingVerification: number;
  expenses: { total: number; byCategory: { category: string; total: number }[] };
  bookings: { created: number; checkIns: number; checkOuts: number; cancelled: number };
  outstanding: number;
  adjustments: { id: number; kind: string; amount_paise: number; reason: string; at: Date; by_name: string | null }[];
  closed: { at: Date; by: string | null; note: string | null; snapshot: Omit<DaySummary, "closed" | "adjustments"> | null } | null;
  version: number;
}

/** Money and activity for one India calendar day, worked out from the records themselves. */
export async function daySummary(day: string): Promise<DaySummary> {
  const sql = db();
  const [[cd], pays, exp, expCat, adj, bk, owed, pend] = await Promise.all([
    sql<{ opening_cash_paise: number | null; opening_by: string | null; closed_at: Date | null; closed_by: string | null; close_note: string | null; snapshot: DaySummary | null; version: number }[]>`
      select c.opening_cash_paise, ou.name as opening_by, c.closed_at, cu.name as closed_by, c.close_note, c.snapshot, c.version
      from cash_days c left join users ou on ou.id = c.opening_set_by left join users cu on cu.id = c.closed_by where c.day = ${day}`,
    sql<{ method: string; kind: string; total: number }[]>`
      select method, kind, sum(amount_paise)::int as total from payments
      where not voided and status = 'received' and (received_at at time zone 'Asia/Kolkata')::date = ${day}::date
      group by method, kind`,
    sql<{ method: string; total: number }[]>`select method, sum(amount_paise)::int as total from expenses where deleted_at is null and spent_on = ${day} group by method`,
    sql<{ category: string; total: number }[]>`select category, sum(amount_paise)::int as total from expenses where deleted_at is null and spent_on = ${day} group by category order by total desc`,
    sql<{ id: number; kind: string; amount_paise: number; reason: string; at: Date; by_name: string | null }[]>`
      select a.id, a.kind, a.amount_paise, a.reason, a.at, u.name as by_name from cash_adjustments a left join users u on u.id = a.by_user where a.day = ${day} order by a.at`,
    sql<{ created: number; check_ins: number; check_outs: number; cancelled: number }[]>`
      select
        count(*) filter (where (created_at at time zone 'Asia/Kolkata')::date = ${day}::date)::int as created,
        count(*) filter (where (actual_check_in_at at time zone 'Asia/Kolkata')::date = ${day}::date)::int as check_ins,
        count(*) filter (where (actual_check_out_at at time zone 'Asia/Kolkata')::date = ${day}::date)::int as check_outs,
        count(*) filter (where (cancelled_at at time zone 'Asia/Kolkata')::date = ${day}::date)::int as cancelled
      from bookings`,
    balances("owed"),
    sql<{ total: number }[]>`select coalesce(sum(amount_paise), 0)::int as total from payments where status = 'pending' and not voided and kind <> 'refund'`,
  ]);
  const sum = (method: string, refund: boolean) => pays.filter((p) => p.method === method && (p.kind === "refund") === refund).reduce((s, p) => s + p.total, 0);
  const cashExpenses = exp.find((e) => e.method === "cash")?.total ?? 0;
  const cashIn = sum("cash", false);
  const cashRefunds = sum("cash", true);
  const adjustments = adj.reduce((s, a) => s + a.amount_paise, 0);
  const opening = cd?.opening_cash_paise ?? null;
  const digitalRefunds = sum("upi", true) + sum("bank", true) + sum("other", true);
  const collectedTotal = pays.filter((p) => p.kind !== "refund").reduce((s, p) => s + p.total, 0) - pays.filter((p) => p.kind === "refund").reduce((s, p) => s + p.total, 0);
  return {
    day,
    opening,
    openingSetBy: cd?.opening_by ?? null,
    cash: {
      received: cashIn,
      refunds: cashRefunds,
      expenses: cashExpenses,
      adjustments,
      expectedClosing: opening === null ? null : opening + cashIn - cashRefunds - cashExpenses + adjustments,
    },
    digital: { upi: sum("upi", false), bank: sum("bank", false), other: sum("other", false), refunds: digitalRefunds },
    collectedTotal,
    pendingVerification: pend[0].total,
    expenses: { total: expCat.reduce((s, c) => s + c.total, 0), byCategory: expCat },
    bookings: { created: bk[0].created, checkIns: bk[0].check_ins, checkOuts: bk[0].check_outs, cancelled: bk[0].cancelled },
    outstanding: owed.reduce((s, b) => s + b.balance, 0),
    adjustments: adj,
    closed: cd?.closed_at ? { at: cd.closed_at, by: cd.closed_by, note: cd.close_note, snapshot: cd.snapshot } : null,
    version: cd?.version ?? 0,
  };
}
