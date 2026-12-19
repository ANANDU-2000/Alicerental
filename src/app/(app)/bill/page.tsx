"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search, Printer, FileText, FileCheck2, Receipt, Pencil, X, UserPlus } from "lucide-react";
import { Button, Input, Skeleton, ErrorNote, Notice, EmptyState, useToast, cn } from "@/components/ui";
import { StatusBadge, dueOf, type BookingListItem } from "@/components/booking-bits";
import { usePaymentForm } from "@/components/payment-dialog";
import { useCan } from "@/components/shell";
import { useApi, api, refreshAll, ApiError, useOnline } from "@/lib/client/api";
import { formatINR } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/time";
import { ICONS } from "@/lib/icons";

interface Payment { id: number; receipt_no: string; kind: string; method: string; amount_paise: number; status: string; received_at: string; voided: boolean; recorded_by_name: string | null }
interface Detail {
  booking: {
    id: number; code: string; status: string; guest_name: string; guest_phone: string | null; room_number: string; ac: boolean;
    check_in: string; check_out: string; adults: number; children: number; extra_beds: number; units: number; billing_mode: "nights" | "hours24";
    rate_paise: number; room_charge_paise: number; bed_charge_paise: number; guest_charge_paise: number; extra_paise: number; extra_note: string | null;
    discount_paise: number; cancel_charge_paise: number; total_paise: number; company_name: string | null;
  };
  payments: Payment[];
  summary: { paid: number; pending: number; balance: number };
  bills: { id: number; number: string; kind: string; issued_at: string; superseded_at: string | null }[];
  due: number;
}

const KIND: Record<string, string> = { advance: "Advance", partial: "Part", final: "Final", refund: "Refund" };
const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank", other: "Other" };
const short = (d: string) => formatDate(d, { day: "numeric", month: "short" });
const unit = (mode: string, n: number) => (mode === "nights" ? `${n} night${n === 1 ? "" : "s"}` : `${n} × 24 h`);

/**
 * Quick bill: pick the guest, see every charge and every payment, then save or print the bill and
 * take money. Saving or printing a bill never records a payment; Record payment is its own step and
 * uses the same payment form and API as everywhere else in the app.
 */
export default function QuickBillPage() {
  return <Suspense fallback={<Skeleton className="h-96" />}><QuickBill /></Suspense>;
}

function QuickBill() {
  const params = useSearchParams();
  const router = useRouter();
  const id = Number(params.get("booking")) || null;
  const canBill = useCan("bills", "view");
  const canPay = useCan("payments", "create");
  const canSeeBookings = useCan("bookings", "view");
  const canWalkIn = useCan("bookings", "create");
  if (!canSeeBookings || (!canBill && !canPay)) {
    return <EmptyState title="Quick bill isn't part of your account">Ask the owner to give you bills or payments in Staff.</EmptyState>;
  }
  const pick = (bid: number | null) => router.replace(bid ? `/bill?booking=${bid}` : "/bill", { scroll: false });
  return (
    <div className="animate-rise">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-page lg:text-page-lg text-ink">Quick bill</h1>
          <p className="mt-0.5 text-meta text-ink-3">Pick the guest, check the charges, then print or take a payment. Printing never marks a bill as paid.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {id ? <Button variant="secondary" onClick={() => pick(null)}><X className="h-4 w-4" /> Another guest</Button> : null}
          {canWalkIn ? <Button variant={id ? "secondary" : "primary"} onClick={() => router.push("/bookings/new?walkin=1")} title="Walk-in guest (W)"><UserPlus className="h-4 w-4" /> Walk-in guest</Button> : null}
        </div>
      </header>
      {id ? <BillWorkspace id={id} /> : <Picker onPick={pick} />}
    </div>
  );
}

/** Choose the booking: in-house guests first, then today's arrivals, then anyone who still owes. */
function Picker({ onPick }: { onPick: (id: number) => void }) {
  const [q, setQ] = useState("");
  const term = q.trim();
  const active = useApi<{ bookings: BookingListItem[] }>("/api/bookings?view=all");
  const owed = useApi<{ bookings: BookingListItem[] }>("/api/history?status=checked_out&pay=due");
  const search = useApi<{ bookings: BookingListItem[] }>(term.length >= 2 ? `/api/history?q=${encodeURIComponent(term)}` : null);
  const today = active.data ? (active.data as unknown as { today?: string }).today ?? "" : "";
  const list = useMemo(() => {
    if (term.length >= 2) return search.data?.bookings ?? [];
    const rank = (b: BookingListItem) => (b.status === "checked_in" ? 0 : b.check_in <= today ? 1 : b.status === "checked_out" ? 2 : 3);
    const all = [...(active.data?.bookings ?? []), ...(owed.data?.bookings ?? [])];
    return [...new Map(all.map((b) => [b.id, b])).values()].sort((a, b) => rank(a) - rank(b) || a.check_in.localeCompare(b.check_in) || a.room_number.localeCompare(b.room_number));
  }, [term, search.data, active.data, owed.data, today]);
  const loading = term.length >= 2 ? !search.data : !active.data;
  return (
    <section className="rounded-lg border border-line bg-surface" aria-label="Choose a booking">
      <div className="border-b border-line p-3">
        <label htmlFor="bill-q" className="sr-only">Search guest, phone, room, booking ID or receipt</label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <Input id="bill-q" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Guest, phone, room, booking ID or receipt" className="pl-9" />
        </div>
      </div>
      {loading ? <div className="space-y-2 p-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div> : list.length ? (
        <ul className="divide-y divide-line">
          {list.map((b) => {
            const owe = dueOf(b) - b.paid_paise;
            return (
              <li key={b.id}>
                <button onClick={() => onPick(b.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-raised focus-visible:bg-raised">
                  <span className="w-9 shrink-0 text-[1.0625rem] font-semibold tabular leading-none text-ink">{b.room_number}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-ink">{b.guest_name}</span>
                    <span className="block truncate text-xs text-ink-3">{b.code} · {short(b.check_in)} → {short(b.check_out)}{b.guest_phone ? ` · ${b.guest_phone}` : ""}</span>
                  </span>
                  <StatusBadge status={b.status} />
                  <span className={cn("tabular w-24 shrink-0 text-right text-meta font-semibold", owe > 0 ? "text-ink" : owe < 0 ? "text-warn-700" : "text-ok-700")}>{owe > 0 ? `${formatINR(owe)} due` : owe < 0 ? "Refund due" : "Paid"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : <p className="p-4 text-meta text-ink-3">{term.length >= 2 ? "No booking matches." : "No guests in house, arriving or owing money."}</p>}
    </section>
  );
}

function BillWorkspace({ id }: { id: number }) {
  const q = useApi<Detail>(`/api/bookings/${id}`);
  const canBill = useCan("bills", "view");
  const canIssue = useCan("bills", "create");
  const canPay = useCan("payments", "create");
  const canSeeMoney = useCan("payments", "view");
  const canEdit = useCan("bookings", "edit");
  const online = useOnline();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [lastReceipt, setLastReceipt] = useState<string | null>(null);
  useEffect(() => setLastReceipt(null), [id]);

  if (q.error && !q.data) return <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote>;
  const d = q.data;
  if (!d) return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_420px]"><Skeleton className="h-96" /><Skeleton className="h-96" /></div>;
  const b = d.booking;
  const bill = d.bills.find((x) => x.kind === "guest" && !x.superseded_at) ?? null;
  const cancelled = b.status === "cancelled";
  const received = d.payments.filter((p) => !p.voided && p.status === "received" && p.kind !== "refund");
  const lastPay = received[received.length - 1] ?? null;

  const saveBill = async () => {
    setBusy(true);
    try {
      const res = await api<{ number: string; existing?: boolean }>(`/api/bookings/${b.id}/bills`, { method: "POST", body: { kind: "guest" } });
      toast(res.existing ? `Bill ${res.number} is already saved` : `Bill ${res.number} saved. Not paid until money is recorded.`);
      q.reload();
    } catch (e) {
      toast((e as ApiError).message, "bad");
    } finally {
      setBusy(false);
    }
  };

  const lines: { k: string; v: number; sub?: string }[] = cancelled
    ? [{ k: "Cancellation charge", v: b.cancel_charge_paise }]
    : [
        { k: `Room ${b.room_number} · ${b.ac ? "AC" : "Non-AC"}`, v: b.room_charge_paise, sub: `${unit(b.billing_mode, b.units)} × ${formatINR(b.rate_paise)}` },
        ...(b.bed_charge_paise ? [{ k: `Extra bed × ${b.extra_beds}`, v: b.bed_charge_paise }] : []),
        ...(b.guest_charge_paise ? [{ k: "Extra guests", v: b.guest_charge_paise }] : []),
        ...(b.extra_paise ? [{ k: "Additional charges", v: b.extra_paise, sub: b.extra_note ?? undefined }] : []),
        ...(b.discount_paise ? [{ k: "Discount", v: -b.discount_paise }] : []),
      ];

  return (
    <div className="grid gap-4 pb-24 lg:grid-cols-[minmax(0,1fr)_420px] lg:pb-0">
      {/* Left: who and what is charged */}
      <div className="min-w-0 space-y-4">
        <section className="rounded-lg border border-line bg-surface px-4 py-3" aria-label="Guest">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-display text-[1.5rem] leading-8 text-ink">{b.guest_name}</p>
              <p className="text-meta text-ink-3">{b.code} · Room {b.room_number} · {short(b.check_in)} → {short(b.check_out)} · {b.adults + b.children} guest{b.adults + b.children === 1 ? "" : "s"}{b.guest_phone ? ` · ${b.guest_phone}` : ""}</p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={b.status as BookingListItem["status"]} />
              <Link href={`/bookings/${b.id}`} className="text-meta font-semibold text-brand-700 hover:underline">Booking</Link>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-line bg-surface" aria-label="Charges">
          <div className="flex items-center justify-between px-4 pt-3">
            <h2 className="text-meta font-semibold text-ink">Charges</h2>
            {canEdit && !cancelled ? <Link href={`/bookings/${b.id}/edit`} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"><Pencil className="h-3.5 w-3.5" />Change charges or discount</Link> : null}
          </div>
          <table className="mt-1 w-full text-meta">
            <tbody className="divide-y divide-line">
              {lines.map((l) => (
                <tr key={l.k}>
                  <td className="px-4 py-2"><span className="text-ink">{l.k}</span>{l.sub ? <span className="block text-xs text-ink-3">{l.sub}</span> : null}</td>
                  <td className={cn("tabular px-4 py-2 text-right", l.v < 0 ? "text-ok-700" : "text-ink")}>{l.v < 0 ? `− ${formatINR(-l.v)}` : formatINR(l.v)}</td>
                </tr>
              ))}
              <tr><td className="px-4 py-2.5 font-semibold text-ink">Bill total</td><td className="tabular px-4 py-2.5 text-right text-[1.125rem] font-semibold text-ink">{formatINR(d.due)}</td></tr>
            </tbody>
          </table>
          <p className="border-t border-line px-4 py-2 text-xs text-ink-3">
            {bill ? <>Bill <span className="font-semibold text-ink">{bill.number}</span> saved {formatDateTime(bill.issued_at)}. A saved bill is not a payment.</> : "No bill number yet. Save or print the bill to give it one."} Prices come from the booking; changing them is recorded in History.
          </p>
        </section>

        {canSeeMoney ? (
          <section className="rounded-lg border border-line bg-surface" aria-label="Payments">
            <h2 className="px-4 pt-3 text-meta font-semibold text-ink">Payments <span className="text-ink-3">{d.payments.length}</span></h2>
            {d.payments.length ? (
              <ul className="mt-1 divide-y divide-line text-meta">
                {d.payments.map((p) => (
                  <li key={p.id} className={cn("flex items-center gap-3 px-4 py-2", p.voided && "opacity-60")}>
                    <span className="min-w-0 flex-1">
                      <span className="text-ink">{KIND[p.kind]} · {METHOD[p.method]}</span>
                      <span className="block truncate text-xs text-ink-3">{p.receipt_no} · {formatDateTime(p.received_at)}{p.recorded_by_name ? ` · ${p.recorded_by_name}` : ""}</span>
                    </span>
                    <span className="text-xs">{p.voided ? <span className="text-bad-700">Voided</span> : p.status === "pending" ? <span className="text-warn-700">To verify</span> : p.status === "not_received" ? <span className="text-bad-700">Not received</span> : canBill ? <Link href={`/print/${b.id}?type=receipt&payment=${p.id}&size=58`} className="font-semibold text-brand-700 hover:underline">Receipt</Link> : null}</span>
                    <span className={cn("tabular w-24 text-right", p.voided && "line-through", p.kind === "refund" && "text-warn-700")}>{p.kind === "refund" ? "− " : ""}{formatINR(p.amount_paise)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="px-4 pb-3 pt-1 text-meta text-ink-3">No payments yet.</p>}
          </section>
        ) : null}
      </div>

      {/* Right: the money, and taking it */}
      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        {canSeeMoney ? (
          <section className="rounded-lg border border-line bg-surface px-4 py-3" aria-label="Balance">
            <dl className="space-y-1.5 text-meta">
              <div className="flex justify-between"><dt className="text-ink-2">Bill total</dt><dd className="tabular text-ink">{formatINR(d.due)}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-2">Paid (verified)</dt><dd className="tabular text-ink">{formatINR(d.summary.paid)}</dd></div>
              {d.summary.pending ? <div className="flex justify-between"><dt className="text-ink-2">Waiting for verification</dt><dd className="tabular text-warn-700">{formatINR(d.summary.pending)}</dd></div> : null}
              <div className="flex items-baseline justify-between border-t border-line pt-2">
                <dt className="font-semibold text-ink">{d.summary.balance < 0 ? "Refund due to guest" : "Balance"}</dt>
                <dd className={cn("tabular text-[1.75rem] font-semibold leading-8", d.summary.balance > 0 ? "text-ink" : d.summary.balance < 0 ? "text-warn-700" : "text-ok-700")}>{d.summary.balance === 0 ? "Paid" : formatINR(Math.abs(d.summary.balance))}</dd>
              </div>
            </dl>
          </section>
        ) : null}

        {canPay && !cancelled ? (
          <section className="rounded-lg border border-line bg-surface px-4 py-3" aria-label="Take a payment">
            <h2 className="mb-3 text-meta font-semibold text-ink">Take a payment</h2>
            {d.summary.balance === 0 && !d.summary.pending ? <Notice tone="ok">Nothing is due on this bill.</Notice> : (
              <PayBox key={`${formatKey(id, formKey)}-${d.summary.balance}-${d.summary.pending ?? 0}`} d={d} online={online} onSaved={(r) => { setLastReceipt(r); setFormKey((k) => k + 1); q.reload(); }} />
            )}
            {lastReceipt ? <p className="mt-2 text-xs text-ok-700">Saved as {lastReceipt}.</p> : null}
          </section>
        ) : cancelled && canPay ? <Notice tone="info">This booking is cancelled. Record any cancellation charge from the booking page.</Notice> : null}

        {canBill ? (
          <section className="rounded-lg border border-line bg-surface p-3" aria-label="Bill actions">
            <div className="grid grid-cols-2 gap-2">
              {canIssue ? <Button variant="secondary" onClick={saveBill} loading={busy} disabled={!online || !!bill}><FileCheck2 className="h-4 w-4" />{bill ? "Bill saved" : "Save bill"}</Button> : null}
              <Link href={`/print/${b.id}?type=bill&size=80`} className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-line-2 bg-surface px-3 text-button text-ink hover:bg-raised lg:h-10"><Printer className="h-4 w-4" />Print 80 mm</Link>
              {lastPay ? (
                <Link href={`/print/${b.id}?type=receipt&payment=${lastPay.id}&size=58`} className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-line-2 bg-surface px-3 text-button text-ink hover:bg-raised lg:h-10"><Receipt className="h-4 w-4" />58 mm receipt</Link>
              ) : <Button variant="secondary" disabled title="Record a payment first"><Receipt className="h-4 w-4" />58 mm receipt</Button>}
              <a href={`/api/bookings/${b.id}/pdf?type=bill&size=a4`} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-line-2 bg-surface px-3 text-button text-ink hover:bg-raised lg:h-10"><FileText className="h-4 w-4" />PDF</a>
            </div>
            <p className="mt-2 text-xs text-ink-3">A bill shows what the guest owes. Only a recorded payment marks money as received.</p>
          </section>
        ) : null}
      </aside>
    </div>
  );
}

const formatKey = (id: number, k: number) => `${id}-${k}`;

function PayBox({ d, online, onSaved }: { d: Detail; online: boolean; onSaved: (receipt: string) => void }) {
  const f = usePaymentForm({ b: d.booking, balance: d.summary.balance, paid: d.summary.paid, pending: d.summary.pending, onSaved });
  return (
    <>
      {f.fields}
      <div className="fixed inset-x-0 bottom-16 z-30 border-t border-line bg-surface/95 p-3 backdrop-blur lg:static lg:mt-4 lg:border-0 lg:bg-transparent lg:p-0">
        <Button className="w-full" onClick={() => f.save()} loading={f.busy} disabled={!f.canSave || !online}>
          <ICONS.recordPayment className="h-4 w-4" />{f.saveLabel}{f.paise ? ` · ${formatINR(f.paise)}` : ""}
        </Button>
      </div>
      {f.qr}
    </>
  );
}
