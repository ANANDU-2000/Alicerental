"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Wallet } from "lucide-react";
import { Card, CardHeader, Stat, PageHeader, Segmented, Field, Input, Skeleton, ErrorNote, EmptyState, Badge } from "@/components/ui";
import { CachedNote } from "@/components/cached-note";
import { useApi } from "@/lib/client/api";
import { formatINR } from "@/lib/money";
import { addDays, formatDate, formatDateTime, todayIST } from "@/lib/time";
import type { BalanceRow } from "@/lib/bookings";

interface PaymentsData {
  from: string;
  to: string;
  payments: { id: number; booking_id: number; code: string; guest_name: string; room_number: string; kind: string; method: string; amount_paise: number; reference: string | null; received_at: string; recorded_by_name: string | null; voided: boolean }[];
  totals: { cash: number; upi: number; bank: number; received: number; refunded: number; net: number };
  owed: BalanceRow[];
  upcoming: BalanceRow[];
  refunds: BalanceRow[];
}

type Range = "today" | "week" | "month" | "custom";
const KIND: Record<string, string> = { advance: "Advance", partial: "Part", final: "Final", refund: "Refund" };
const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank" };

function rangeDates(r: Range, custom: { from: string; to: string }) {
  const today = todayIST();
  if (r === "today") return { from: today, to: today };
  if (r === "week") return { from: addDays(today, -6), to: today };
  if (r === "month") return { from: `${today.slice(0, 8)}01`, to: today };
  return custom;
}

export default function PaymentsPage() {
  const [range, setRange] = useState<Range>("today");
  const [custom, setCustom] = useState({ from: addDays(todayIST(), -30), to: todayIST() });
  const { from, to } = useMemo(() => rangeDates(range, custom), [range, custom]);
  const q = useApi<PaymentsData>(from && to && to >= from ? `/api/payments?from=${from}&to=${to}` : null);
  const d = q.data;

  return (
    <div className="animate-fade-in">
      <PageHeader title="Payments & Bills" subtitle="Money received, balances owed and refunds. Open a booking to record a payment or get its bill." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-full overflow-x-auto sm:w-auto"><Segmented ariaLabel="Date range" className="min-w-full sm:min-w-0" value={range} onChange={setRange} options={[{ value: "today", label: "Today" }, { value: "week", label: "7 days" }, { value: "month", label: "This month" }, { value: "custom", label: "Custom" }]} /></div>
        {range === "custom" ? (
          <div className="flex gap-2">
            <Field label="From" htmlFor="pf"><Input id="pf" type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></Field>
            <Field label="To" htmlFor="pt"><Input id="pt" type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></Field>
          </div>
        ) : null}
      </div>
      <CachedNote show={q.fromCache} at={q.cachedAt} />
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      {!d ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[84px] rounded-[14px]" />)}</div>
      ) : (
        <>
          <section aria-label="Totals" className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label={from === to ? `Collected ${from === todayIST() ? "today" : formatDate(from)}` : "Collected"} value={formatINR(d.totals.net)} sub={d.totals.refunded ? `${formatINR(d.totals.received)} in, ${formatINR(d.totals.refunded)} refunded` : `${d.payments.filter((p) => !p.voided).length} payments`} tone="ok" />
            <Stat label="Cash" value={formatINR(d.totals.cash)} />
            <Stat label="UPI" value={formatINR(d.totals.upi)} />
            <Stat label="Bank transfer" value={formatINR(d.totals.bank)} />
          </section>

          <div className="mt-5 grid gap-5 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader title="Payments received" subtitle={from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`} />
              {d.payments.length ? (
                <ul className="divide-y divide-line border-t border-line">
                  {d.payments.map((p) => (
                    <li key={p.id}>
                      <Link href={`/bookings/${p.booking_id}`} className={`flex items-center justify-between gap-3 px-4 py-3 hover:bg-canvas sm:px-5 ${p.voided ? "opacity-60" : ""}`}>
                        <span className="min-w-0 text-sm">
                          <span className="block truncate font-medium">{p.guest_name} <span className="font-normal text-ink-3">· Room {p.room_number}</span></span>
                          <span className="block truncate text-ink-3">{formatDateTime(p.received_at)} · {KIND[p.kind]} · {METHOD[p.method]}{p.reference ? ` · ${p.reference}` : ""}</span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <span className={`tabular font-semibold ${p.voided ? "line-through" : ""} ${p.kind === "refund" ? "text-warn-700" : ""}`}>{p.kind === "refund" ? "− " : ""}{formatINR(p.amount_paise)}</span>
                          {p.voided ? <Badge tone="bad">Voided</Badge> : null}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={<Wallet className="h-5 w-5" />} title="No payments in this period" />
              )}
            </Card>

            <div className="space-y-5 lg:col-span-2">
              <BalanceCard title="Balances owed" subtitle="Guests who arrived or left without paying in full" rows={d.owed} tone="bad" empty="Nobody owes money" />
              <BalanceCard title="Due from upcoming stays" subtitle="Confirmed bookings not yet fully paid" rows={d.upcoming} empty="No upcoming balances" />
              <BalanceCard title="Refunds owed to guests" subtitle="Paid more than the bill or cancellation charge" rows={d.refunds} tone="warn" empty="No refunds owed" />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function BalanceCard({ title, subtitle, rows, tone, empty }: { title: string; subtitle: string; rows: BalanceRow[]; tone?: "bad" | "warn"; empty: string }) {
  const total = rows.reduce((s, r) => s + Math.abs(r.balance), 0);
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} action={rows.length ? <span className={`tabular text-sm font-semibold ${tone === "bad" ? "text-bad-700" : tone === "warn" ? "text-warn-700" : "text-ink"}`}>{formatINR(total)}</span> : undefined} />
      {rows.length ? (
        <ul className="divide-y divide-line border-t border-line">
          {rows.slice(0, 30).map((r) => (
            <li key={r.id}>
              <Link href={`/bookings/${r.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-canvas sm:px-5">
                <span className="min-w-0 text-sm">
                  <span className="block truncate font-medium">{r.guest_name}</span>
                  <span className="block truncate text-ink-3">Room {r.room_number} · {formatDate(r.check_in, { day: "numeric", month: "short" })} · {r.code}</span>
                </span>
                <span className="tabular shrink-0 text-sm font-semibold">{formatINR(Math.abs(r.balance))}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-line px-5 py-4 text-sm text-ink-3">{empty}</p>
      )}
    </Card>
  );
}
