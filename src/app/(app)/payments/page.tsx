"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Wallet, Plus, QrCode, Check, X, Search, Receipt, IndianRupee, Banknote, Smartphone, Landmark, CircleDollarSign, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Button, Card, CardHeader, Stat, PageHeader, Segmented, Field, Input, Select, Skeleton, ErrorNote, EmptyState, Badge, Dialog, useToast, cn } from "@/components/ui";
import { CachedNote } from "@/components/cached-note";
import { useCan } from "@/components/shell";
import { PaymentDialog, UpiQrDialog, type PayTarget } from "@/components/payment-dialog";
import { dueOf, KIND_LABEL, METHOD_LABEL, MethodIcon, type BookingListItem } from "@/components/booking-bits";
import { api, ApiError, refreshAll, useApi, useOnline } from "@/lib/client/api";
import { formatINR } from "@/lib/money";
import { addDays, formatDate, formatDateTime, todayIST } from "@/lib/time";
import type { BalanceRow } from "@/lib/bookings";

interface PayRow { id: number; receipt_no: string; booking_id: number; code: string; guest_name: string; room_number: string; kind: string; method: string; amount_paise: number; status: string; reference: string | null; received_at: string; recorded_by_name: string | null; staff_id: string | null; voided: boolean }
interface PaymentsData {
  from: string;
  to: string;
  payments: PayRow[];
  totals: { cash: number; upi: number; bank: number; other: number; received: number; refunded: number; net: number };
  owed: BalanceRow[];
  upcoming: BalanceRow[];
  refunds: BalanceRow[];
  pending: { id: number; receipt_no: string; booking_id: number; code: string; guest_name: string; amount_paise: number; method: string; received_at: string; reference: string | null }[];
}

type Range = "today" | "week" | "month" | "custom";

function rangeDates(r: Range, custom: { from: string; to: string }) {
  const today = todayIST();
  if (r === "today") return { from: today, to: today };
  if (r === "week") return { from: addDays(today, -6), to: today };
  if (r === "month") return { from: `${today.slice(0, 8)}01`, to: today };
  return custom;
}

function PaymentsInner() {
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const online = useOnline();
  const canPay = useCan("payments", "create");
  const canVerify = useCan("payments", "edit");
  const [range, setRange] = useState<Range>("today");
  const [custom, setCustom] = useState({ from: addDays(todayIST(), -30), to: todayIST() });
  const [method, setMethod] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(false);
  const [qText, setQText] = useState("");
  const [picker, setPicker] = useState(false);
  const [target, setTarget] = useState<{ b: PayTarget; balance: number; paid: number; pending?: number } | null>(null);
  const [qr, setQr] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const { from, to } = useMemo(() => rangeDates(range, custom), [range, custom]);

  useEffect(() => {
    const t = setTimeout(() => setQText(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    if (params.get("record") === "1" && canPay) {
      setPicker(true);
      router.replace("/payments", { scroll: false });
    }
  }, [params, canPay, router]);

  const url = from && to && to >= from ? `/api/payments?from=${from}&to=${to}&method=${method}&status=${status}&q=${encodeURIComponent(qText)}` : null;
  const q = useApi<PaymentsData>(url);
  const d = q.data;

  const verify = async (id: number, amount: number, received: boolean) => {
    setBusy(id);
    try {
      await api(`/api/payments/${id}/verify`, { method: "POST", body: { received } });
      toast(received ? `${formatINR(amount)} confirmed as received` : `${formatINR(amount)} marked as not received`);
      refreshAll();
    } catch (e) {
      toast((e as ApiError).message, "bad");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="animate-rise">
      <PageHeader
        title="Payments & Bills"
        subtitle="Money received, payments to verify, balances owed and refunds."
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setQr(true)}><QrCode className="h-4 w-4" /> UPI QR</Button>
            {canPay ? <Button onClick={() => setPicker(true)} disabled={!online}><Plus className="h-4 w-4" /> Record payment</Button> : null}
          </div>
        }
      />

      {d?.pending.length ? (
        <Card className="mb-5 overflow-hidden border-info-200 bg-info-50/60">
          <CardHeader icon={<ShieldCheck />} title={`${d.pending.length} payment${d.pending.length === 1 ? "" : "s"} waiting for verification`} subtitle="Check the account, then confirm. These don't count as received until then." />
          <ul className="divide-y divide-info-200/70 border-t border-info-200/70 bg-surface/60">
            {d.pending.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm sm:px-5">
                <Link href={`/bookings/${p.booking_id}`} className="min-w-0 hover:underline">
                  <span className="tabular font-semibold">{formatINR(p.amount_paise)}</span> {METHOD_LABEL[p.method]} · {p.guest_name} · {p.code}
                  <span className="block text-xs text-ink-3">{p.receipt_no} · {formatDateTime(p.received_at)}{p.reference ? ` · Ref ${p.reference}` : ""}</span>
                </Link>
                {canVerify ? (
                  <span className="flex gap-2">
                    <Button size="sm" onClick={() => verify(p.id, p.amount_paise, true)} loading={busy === p.id} disabled={!online}><Check className="h-4 w-4" /> Received</Button>
                    <Button size="sm" variant="secondary" onClick={() => verify(p.id, p.amount_paise, false)} disabled={!online || busy === p.id}><X className="h-4 w-4" /> Not received</Button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-full overflow-x-auto sm:w-auto">
          <Segmented ariaLabel="Date range" className="min-w-full sm:min-w-0" value={range} onChange={setRange} options={[{ value: "today", label: "Today" }, { value: "week", label: "7 days" }, { value: "month", label: "This month" }, { value: "custom", label: "Custom" }]} />
        </div>
        {range === "custom" ? (
          <div className="flex gap-2">
            <Field label="From" htmlFor="pf"><Input id="pf" type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></Field>
            <Field label="To" htmlFor="pt"><Input id="pt" type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></Field>
          </div>
        ) : null}
        <div className={cn("grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto", !filters && "max-sm:hidden")}>
          <Select aria-label="Method" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="">All methods</option>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="bank">Bank</option>
            <option value="other">Other</option>
          </Select>
          <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="received">Received</option>
            <option value="pending">To verify</option>
            <option value="not_received">Not received</option>
            <option value="voided">Voided</option>
          </Select>
        </div>
        <div className="flex w-full gap-2 sm:w-56">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
            <Input aria-label="Search payments" placeholder="Receipt, ref, guest" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Button variant="secondary" size="icon" className="sm:hidden" aria-expanded={filters} aria-label="Method and status filters" onClick={() => setFilters((f) => !f)}><SlidersHorizontal className="h-4 w-4" /></Button>
        </div>
      </div>

      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      {!d ? (
        q.error ? null : <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[84px] rounded-lg" />)}</div>
      ) : (
        <>
          <MoneyByMethod
            label={from === to ? `Collected ${from === todayIST() ? "today" : formatDate(from)}` : `Collected, ${formatDate(from, { day: "numeric", month: "short" })} to ${formatDate(to, { day: "numeric", month: "short" })}`}
            net={d.totals.net}
            note={d.totals.refunded ? `${formatINR(d.totals.received)} in, ${formatINR(d.totals.refunded)} refunded` : "Verified payments only"}
            parts={[
              { key: "cash", label: "Cash", value: d.totals.cash, cls: "bg-brand-600" },
              { key: "upi", label: "UPI", value: d.totals.upi, cls: "bg-info-500" },
              { key: "bank", label: "Bank", value: d.totals.bank, cls: "bg-ink-3" },
              { key: "other", label: "Other", value: d.totals.other, cls: "bg-line-control" },
            ]}
          />

          <div className="mt-4 grid items-start gap-4 *:min-w-0 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader icon={<Wallet />} title="Payments" subtitle={from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`} />
              {d.payments.length ? (
                <ul className="divide-y divide-line border-t border-line">
                  {d.payments.map((p) => (
                    <li key={p.id} className={`flex items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-canvas sm:px-5 ${p.voided || p.status === "not_received" ? "opacity-60" : ""}`}>
                      <MethodIcon method={p.method} refund={p.kind === "refund"} />
                      <Link href={`/bookings/${p.booking_id}`} className="min-w-0 flex-1 text-sm">
                        <span className="block truncate font-semibold">{p.guest_name} <span className="font-normal text-ink-3">· Room {p.room_number}</span></span>
                        <span className="block truncate text-ink-3">{p.receipt_no} · {formatDateTime(p.received_at)} · {KIND_LABEL[p.kind]} · {METHOD_LABEL[p.method]}{p.reference ? ` · ${p.reference}` : ""}</span>
                        {p.recorded_by_name ? <span className="block truncate text-xs text-ink-3">By {p.recorded_by_name}{p.staff_id ? ` (${p.staff_id})` : ""}</span> : null}
                      </Link>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className={`tabular font-semibold ${p.voided ? "line-through" : ""} ${p.kind === "refund" ? "text-warn-700" : ""}`}>{p.kind === "refund" ? "− " : ""}{formatINR(p.amount_paise)}</span>
                        {p.voided ? <Badge tone="bad">Voided</Badge> : p.status === "pending" ? <Badge tone="warn">To verify</Badge> : p.status === "not_received" ? <Badge tone="bad">Not received</Badge> : (
                          <Link href={`/print/${p.booking_id}?type=receipt&payment=${p.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline"><Receipt className="h-3.5 w-3.5" />Receipt</Link>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={<Wallet className="h-5 w-5" />} title="No payments match" />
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

      {picker ? (
        <BookingPicker
          owed={d?.owed ?? []}
          onClose={() => setPicker(false)}
          onPick={(t) => { setPicker(false); setTarget(t); }}
        />
      ) : null}
      {target ? <PaymentDialog b={target.b} balance={target.balance} paid={target.paid} pending={target.pending ?? 0} onClose={() => setTarget(null)} /> : null}
      {qr ? <UpiQrDialog amountPaise={0} onClose={() => setQr(false)} /> : null}
    </div>
  );
}

function BookingPicker({ owed, onClose, onPick }: { owed: BalanceRow[]; onClose: () => void; onPick: (t: { b: PayTarget; balance: number; paid: number; pending?: number }) => void }) {
  const open = useApi<{ bookings: BookingListItem[] }>("/api/bookings?view=all");
  const [s, setS] = useState("");
  const term = s.trim().toLowerCase();
  const match = (x: { guest_name: string; code: string; room_number: string; guest_phone: string | null }) =>
    !term || x.guest_name.toLowerCase().includes(term) || x.code.toLowerCase().includes(term) || x.room_number.includes(term) || (x.guest_phone ?? "").includes(term);
  const rows = [
    ...(open.data?.bookings ?? []).filter(match).map((b) => {
      const due = dueOf(b);
      return { key: `o${b.id}`, label: b.guest_name, sub: `Room ${b.room_number} · ${b.code} · ${formatDate(b.check_in, { day: "numeric", month: "short" })}`, balance: due - b.paid_paise, t: { b: { id: b.id, code: b.code, guest_name: b.guest_name, status: b.status }, balance: due - b.paid_paise, paid: b.paid_paise, pending: b.pending_paise ?? 0 } };
    }),
    ...owed.filter((r) => r.status === "checked_out" || r.status === "cancelled").filter(match).map((r) => ({
      key: `w${r.id}`, label: r.guest_name, sub: `Room ${r.room_number} · ${r.code} · left, still owes`, balance: r.balance, t: { b: { id: r.id, code: r.code, guest_name: r.guest_name, status: r.status }, balance: r.balance, paid: r.paid },
    })),
  ];
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Record payment for…" description="Choose the booking. Payments are always linked to a booking.">
      <div className="space-y-3">
        <Input aria-label="Search bookings" placeholder="Guest, phone, room or booking ID" value={s} onChange={(e) => setS(e.target.value)} autoFocus />
        {!open.data ? (
          open.error ? <ErrorNote onRetry={open.reload}>{open.error}</ErrorNote> : <Skeleton className="h-32" />
        ) : rows.length ? (
          <ul className="max-h-[50dvh] divide-y divide-line overflow-y-auto rounded-md border border-line">
            {rows.map((r) => (
              <li key={r.key}>
                <button type="button" onClick={() => onPick(r.t)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-canvas">
                  <span className="min-w-0 text-sm">
                    <span className="block truncate font-medium">{r.label}</span>
                    <span className="block truncate text-ink-3">{r.sub}</span>
                  </span>
                  <span className={`tabular shrink-0 text-sm font-semibold ${r.balance > 0 ? "text-bad-700" : r.balance < 0 ? "text-warn-700" : "text-ok-700"}`}>
                    {r.balance === 0 ? "Paid" : formatINR(Math.abs(r.balance))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-ink-3">No matching bookings.</p>
        )}
      </div>
    </Dialog>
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

/** One big figure, then how it splits by method as a single bar with its four amounts under it. */
function MoneyByMethod({ label, net, note, parts }: { label: string; net: number; note: string; parts: { key: string; label: string; value: number; cls: string }[] }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  return (
    <section aria-label="Totals" className="rounded-lg border border-line bg-surface p-4">
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] md:items-end md:gap-5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink-3">{label}</p>
          <p className="tabular mt-1 text-[1.625rem] font-semibold leading-8 tracking-[-0.02em] text-ink">{formatINR(net)}</p>
          <p className="text-xs text-ink-3">{note}</p>
        </div>
        <div className="min-w-0">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-sunken" role="img" aria-label={parts.map((p) => `${p.label} ${formatINR(p.value)}`).join(", ")}>
            {total > 0 ? parts.filter((p) => p.value > 0).map((p) => <span key={p.key} className={`${p.cls} h-full border-r-2 border-surface last:border-r-0`} style={{ width: `${(p.value / total) * 100}%` }} />) : null}
          </div>
          <dl className="mt-3 grid grid-cols-4 gap-x-3 gap-y-2">
            {parts.map((p) => (
              <div key={p.key} className="min-w-0">
                <dt className="flex items-center gap-1.5 text-xs text-ink-3"><span aria-hidden className={`h-2 w-2 rounded-full ${p.cls}`} />{p.label}</dt>
                <dd className="tabular text-body font-semibold text-ink">{formatINR(p.value)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

export default function PaymentsPage() {
  return (
    <Suspense>
      <PaymentsInner />
    </Suspense>
  );
}
