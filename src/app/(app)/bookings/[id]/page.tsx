"use client";

import Link from "next/link";
import { use, useState } from "react";
import { ArrowLeft, LogIn, LogOut, IndianRupee, Pencil, Ban, FileText, Share2, Download, Phone, Printer } from "lucide-react";
import { Button, Card, CardHeader, Badge, Dialog, Field, Input, MoneyInput, Segmented, Checkbox, ErrorNote, Skeleton, KV, Notice, Textarea, useToast } from "@/components/ui";
import { StatusBadge, unitLabel } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { useUser } from "@/components/shell";
import { api, useApi, refreshAll, newRef, ApiError, useOnline } from "@/lib/client/api";
import { formatINR, rupees, toPaise } from "@/lib/money";
import { formatDate, formatDateTime, todayIST } from "@/lib/time";
import type { BookingRow, PaymentRow } from "@/lib/bookings";

interface Detail {
  booking: BookingRow;
  payments: PaymentRow[];
  summary: { received: number; refunded: number; paid: number; balance: number; status: string };
  activity: { id: number; at: string; detail: string; user_name: string | null }[];
  due: number;
}

const KIND: Record<string, string> = { advance: "Advance", partial: "Part payment", final: "Final payment", refund: "Refund" };
const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank transfer" };

export default function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useApi<Detail>(`/api/bookings/${id}`);
  const user = useUser();
  const online = useOnline();
  const toast = useToast();
  const [dialog, setDialog] = useState<null | "pay" | "checkout" | "cancel" | "void">(null);
  const [voidTarget, setVoidTarget] = useState<PaymentRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (q.error && !q.data) {
    return (
      <div className="space-y-4">
        <BackLink />
        <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote>
      </div>
    );
  }
  if (!q.data) {
    return (
      <div className="space-y-4">
        <BackLink />
        <Skeleton className="h-24 rounded-[14px]" />
        <Skeleton className="h-64 rounded-[14px]" />
      </div>
    );
  }

  const { booking: b, payments, summary, activity, due } = q.data;
  const today = todayIST();
  const open = b.status === "confirmed" || b.status === "checked_in";
  const canCheckIn = b.status === "confirmed" && today >= b.check_in && today < b.check_out;

  const doCheckIn = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await api(`/api/bookings/${b.id}/checkin`, { method: "POST", body: { version: b.version } });
      toast(`${b.guest_name} checked in to room ${b.room_number}`);
      refreshAll();
    } catch (e) {
      setActionError((e as ApiError).message);
      if ((e as ApiError).code === "stale") q.reload();
    } finally {
      setBusy(false);
    }
  };

  const billUrl = `/api/bookings/${b.id}/bill`;
  const shareBill = async () => {
    try {
      const res = await fetch(billUrl, { credentials: "same-origin" });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const file = new File([blob], `bill-${b.code}.pdf`, { type: "application/pdf" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `Bill ${b.code}`, text: `Bill ${b.code} from Alico Haven` });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        toast("Sharing isn't supported on this device, so the bill was downloaded", "info");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast("Couldn't get the bill. Check the connection.", "bad");
    }
  };

  return (
    <div className="animate-fade-in space-y-5">
      <BackLink />
      <CachedNote show={q.fromCache} at={q.cachedAt} />

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">{b.guest_name}</h1>
            <StatusBadge status={b.status} />
          </div>
          <p className="mt-1 text-sm text-ink-3">
            {b.code} · Room {b.room_number} ({b.room_type === "AC" ? "AC" : "Non-AC"}) · {formatDate(b.check_in, { day: "numeric", month: "short" })} to {formatDate(b.check_out, { day: "numeric", month: "short", year: "numeric" })}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-ink-3">{summary.balance > 0 ? "Balance due" : summary.balance < 0 ? "Refund due" : "Balance"}</p>
          <p className={`tabular text-2xl font-semibold tracking-tight ${summary.balance > 0 ? "text-bad-700" : summary.balance < 0 ? "text-warn-700" : "text-ok-700"}`}>
            {summary.balance === 0 ? "Paid" : formatINR(Math.abs(summary.balance))}
          </p>
        </div>
      </div>

      {/* Actions */}
      <div className="no-print flex flex-wrap gap-2">
        {b.status === "confirmed" ? (
          <Button onClick={doCheckIn} loading={busy} disabled={!canCheckIn || !online} title={!canCheckIn ? `Check-in opens on ${formatDate(b.check_in)}` : undefined}>
            <LogIn className="h-4 w-4" /> Check in
          </Button>
        ) : null}
        {b.status === "checked_in" ? (
          <Button onClick={() => setDialog("checkout")} disabled={!online}><LogOut className="h-4 w-4" /> Check out</Button>
        ) : null}
        <Button variant={b.status === "checked_in" ? "secondary" : open ? "secondary" : "primary"} onClick={() => setDialog("pay")} disabled={!online}>
          <IndianRupee className="h-4 w-4" /> {summary.balance < 0 ? "Record refund" : "Record payment"}
        </Button>
        {open ? (
          <Link href={`/bookings/${b.id}/edit`} className="inline-flex h-11 items-center gap-2 rounded-lg border border-line-2 bg-surface px-4 text-sm font-medium shadow-sm hover:bg-canvas">
            <Pencil className="h-4 w-4" /> Edit
          </Link>
        ) : null}
        <a href={billUrl} target="_blank" rel="noopener" className="inline-flex h-11 items-center gap-2 rounded-lg border border-line-2 bg-surface px-4 text-sm font-medium shadow-sm hover:bg-canvas">
          <FileText className="h-4 w-4" /> Bill
        </a>
        <a href={`${billUrl}?download=1`} className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-line-2 bg-surface shadow-sm hover:bg-canvas" aria-label="Download bill PDF" title="Download PDF">
          <Download className="h-4 w-4" />
        </a>
        <Button variant="secondary" size="icon" onClick={shareBill} aria-label="Share bill" title="Share bill"><Share2 className="h-4 w-4" /></Button>
        {b.status === "confirmed" ? (
          <Button variant="danger" onClick={() => setDialog("cancel")} disabled={!online} className="sm:ml-auto"><Ban className="h-4 w-4" /> Cancel booking</Button>
        ) : null}
      </div>
      {b.status === "confirmed" && !canCheckIn && today < b.check_in ? (
        <p className="-mt-2 text-sm text-ink-3">Check-in opens on {formatDate(b.check_in, { weekday: "long", day: "numeric", month: "short" })}.</p>
      ) : null}
      {b.status === "confirmed" && today >= b.check_out ? (
        <Notice tone="warn">This booking&apos;s dates have passed without a check-in. Edit the dates if the guest is still coming, or cancel it.</Notice>
      ) : null}
      {actionError ? <ErrorNote>{actionError}</ErrorNote> : null}

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <Card>
            <CardHeader title="Charges" subtitle={b.billing_mode === "nights" ? "Billed per night" : "Billed per 24 hours"} />
            <dl className="space-y-2 border-t border-line px-4 py-4 text-sm sm:px-5">
              <Row label={`${unitLabel(b.billing_mode, b.units)} × ${formatINR(b.rate_paise)}`} value={formatINR(b.room_charge_paise)} />
              {b.extra_paise ? <Row label={`Extra${b.extra_note ? ` (${b.extra_note})` : ""}`} value={formatINR(b.extra_paise)} /> : null}
              {b.discount_paise ? <Row label="Discount" value={`− ${formatINR(b.discount_paise)}`} /> : null}
              {b.status === "cancelled" ? (
                <>
                  <Row label="Stay total (cancelled)" value={<s className="text-ink-3">{formatINR(b.total_paise)}</s>} />
                  <Row label="Cancellation charge" value={formatINR(b.cancel_charge_paise)} />
                </>
              ) : null}
              <Row label="Total" value={formatINR(due)} strong />
              <Row label="Paid" value={formatINR(summary.paid)} />
              <Row label={summary.balance < 0 ? "Refund due to guest" : "Balance"} value={formatINR(Math.abs(summary.balance))} strong />
            </dl>
          </Card>

          <Card>
            <CardHeader title="Payments" subtitle={payments.length ? `${payments.length} record${payments.length === 1 ? "" : "s"}` : undefined} />
            {payments.length ? (
              <ul className="divide-y divide-line border-t border-line">
                {payments.map((p) => (
                  <li key={p.id} className={`flex items-start justify-between gap-3 px-4 py-3 sm:px-5 ${p.voided ? "opacity-60" : ""}`}>
                    <div className="min-w-0 text-sm">
                      <p className="font-medium">
                        {KIND[p.kind]} · {METHOD[p.method]} {p.voided ? <Badge tone="bad" className="ml-1">Voided</Badge> : null}
                      </p>
                      <p className="text-ink-3">
                        {formatDateTime(p.received_at)}{p.recorded_by_name ? ` · by ${p.recorded_by_name}` : ""}{p.reference ? ` · Ref ${p.reference}` : ""}
                      </p>
                      {p.note ? <p className="text-ink-3">{p.note}</p> : null}
                      {p.voided && p.void_reason ? <p className="text-bad-700">Void reason: {p.void_reason}</p> : null}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className={`tabular font-semibold ${p.voided ? "line-through" : ""} ${p.kind === "refund" ? "text-warn-700" : ""}`}>
                        {p.kind === "refund" ? "− " : ""}{formatINR(p.amount_paise)}
                      </span>
                      {user?.role === "owner" && !p.voided ? (
                        <button className="text-xs font-medium text-ink-3 hover:text-bad-700" onClick={() => { setVoidTarget(p); setDialog("void"); }}>Void</button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="border-t border-line px-5 py-6 text-sm text-ink-3">No payments yet.</p>
            )}
          </Card>
        </div>

        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHeader title="Stay" />
            <dl className="grid grid-cols-2 gap-4 border-t border-line px-4 py-4 sm:px-5">
              <KV label="Check-in">{b.actual_check_in_at ? formatDateTime(b.actual_check_in_at) : `${formatDate(b.check_in)}, from ${b.check_in_time}`}</KV>
              <KV label="Check-out">{b.actual_check_out_at ? formatDateTime(b.actual_check_out_at) : `${formatDate(b.check_out)}, by ${b.check_out_time}`}</KV>
              <KV label="Room">{b.room_number} · {b.room_type === "AC" ? "AC" : "Non-AC"} · {b.room_floor === 0 ? "Ground" : "First"} floor</KV>
              <KV label="Guests">{b.guest_count}</KV>
              <KV label="Phone">{b.guest_phone ? <a className="inline-flex items-center gap-1 text-brand-700 hover:underline" href={`tel:${b.guest_phone.replace(/\s/g, "")}`}><Phone className="h-3.5 w-3.5" />{b.guest_phone}</a> : "—"}</KV>
              <KV label="ID proof">{b.id_proof || "—"}</KV>
              {b.guest_address ? <div className="col-span-2"><KV label="Address">{b.guest_address}</KV></div> : null}
              {b.notes ? <div className="col-span-2"><KV label="Notes">{b.notes}</KV></div> : null}
              {b.status === "cancelled" ? <div className="col-span-2"><KV label="Cancelled">{formatDateTime(b.cancelled_at)}{b.cancel_reason ? ` · ${b.cancel_reason}` : ""}</KV></div> : null}
              <div className="col-span-2"><KV label="Booked">{formatDateTime(b.created_at)}{b.created_by_name ? ` by ${b.created_by_name}` : ""}</KV></div>
            </dl>
          </Card>
          <Card>
            <CardHeader title="History" />
            <ol className="space-y-3 border-t border-line px-4 py-4 sm:px-5">
              {activity.map((a) => (
                <li key={a.id} className="text-sm">
                  <span className="text-ink">{a.detail}</span>
                  <span className="mt-0.5 block text-xs text-ink-3">{formatDateTime(a.at)}{a.user_name ? ` · ${a.user_name}` : ""}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {dialog === "pay" ? <PaymentDialog b={b} balance={summary.balance} paid={summary.paid} onClose={() => setDialog(null)} /> : null}
      {dialog === "checkout" ? <CheckoutDialog b={b} onClose={() => setDialog(null)} onStale={q.reload} /> : null}
      {dialog === "cancel" ? <CancelDialog b={b} paid={summary.paid} onClose={() => setDialog(null)} /> : null}
      {dialog === "void" && voidTarget ? <VoidDialog p={voidTarget} onClose={() => { setDialog(null); setVoidTarget(null); }} /> : null}
      <button onClick={() => window.print()} className="no-print hidden" aria-hidden tabIndex={-1}><Printer /></button>
    </div>
  );
}

function BackLink() {
  return (
    <Link href="/bookings" className="no-print inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink">
      <ArrowLeft className="h-4 w-4" /> Bookings
    </Link>
  );
}

function Row({ label, value, strong }: { label: React.ReactNode; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "border-t border-line pt-2 font-semibold" : ""}`}>
      <dt className={strong ? "" : "text-ink-3"}>{label}</dt>
      <dd className="tabular">{value}</dd>
    </div>
  );
}

function PaymentDialog({ b, balance, paid, onClose }: { b: BookingRow; balance: number; paid: number; onClose: () => void }) {
  const toast = useToast();
  const refundMode = balance < 0;
  const defaultKind = refundMode ? "refund" : b.status === "confirmed" ? "advance" : b.status === "checked_in" ? "partial" : "final";
  const [kind, setKind] = useState<"advance" | "partial" | "final" | "refund">(defaultKind);
  const [amount, setAmount] = useState(balance !== 0 ? rupees(Math.abs(balance)) : "");
  const [method, setMethod] = useState<"cash" | "upi" | "bank">("cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ref] = useState(newRef);
  const paise = toPaise(amount);

  const save = async () => {
    if (!paise || paise <= 0) return setError("Enter the amount");
    if (kind === "refund" && paise > paid) return setError(`A refund can't be more than the ${formatINR(paid)} received`);
    if (!confirmed) return setError(kind === "refund" ? "Confirm the refund was paid to the guest" : "Confirm the money was received");
    setBusy(true);
    setError(null);
    try {
      await api(`/api/bookings/${b.id}/payments`, { method: "POST", body: { clientRef: ref, kind, method, amountPaise: paise, reference: reference.trim() || null, note: note.trim() || null, confirmedReceived: true } });
      toast(kind === "refund" ? `Refund of ${formatINR(paise)} recorded` : `${formatINR(paise)} received from ${b.guest_name}`);
      refreshAll();
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={kind === "refund" ? "Record refund" : "Record payment"}
      description={balance > 0 ? `${formatINR(balance)} is still due.` : balance < 0 ? `${formatINR(-balance)} is owed back to the guest.` : "This booking is fully paid."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy} disabled={!confirmed}>Save {kind === "refund" ? "refund" : "payment"}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Field label="Type">
          <Segmented
            ariaLabel="Payment type"
            className="w-full"
            value={kind}
            onChange={setKind}
            options={[
              { value: "advance", label: "Advance" },
              { value: "partial", label: "Part" },
              { value: "final", label: "Final" },
              { value: "refund", label: "Refund" },
            ]}
          />
        </Field>
        <Field label="Amount" htmlFor="pay-amt" required>
          <MoneyInput id="pay-amt" value={amount} onChange={setAmount} autoFocus />
        </Field>
        <Field label={kind === "refund" ? "Paid back by" : "Paid by"}>
          <Segmented ariaLabel="Method" className="w-full" value={method} onChange={setMethod} options={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }]} />
        </Field>
        {method !== "cash" ? (
          <Field label="Reference" htmlFor="pay-ref" hint="Transaction ID (optional)">
            <Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} />
          </Field>
        ) : null}
        <Field label="Note" htmlFor="pay-note">
          <Input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Optional" />
        </Field>
        <Checkbox id="pay-ok" checked={confirmed} onChange={setConfirmed} label={kind === "refund" ? "I confirm this refund has been paid to the guest" : "I confirm this money has been received"} />
      </div>
    </Dialog>
  );
}

function CheckoutDialog({ b, onClose, onStale }: { b: BookingRow; onClose: () => void; onStale: () => void }) {
  const toast = useToast();
  const quote = useApi<{ units: number; plannedUnits: number; total: number; previousTotal: number; paid: number; balance: number; checkOut: string; plannedCheckOut: string; billingMode: "nights" | "hours24"; version: number }>(`/api/bookings/${b.id}/checkout`);
  const [allow, setAllow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const qd = quote.data;

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/bookings/${b.id}/checkout`, { method: "POST", body: { version: b.version, allowBalance: allow } });
      toast(`${b.guest_name} checked out. Room ${b.room_number} is free.`);
      refreshAll();
      onClose();
    } catch (e) {
      const err = e as ApiError;
      setError(err.message);
      setBusy(false);
      if (err.code === "stale") onStale();
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={`Check out ${b.guest_name}`}
      description={`Room ${b.room_number}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Not now</Button>
          <Button onClick={go} loading={busy} disabled={!qd || (qd.balance > 0 && !allow)}>Check out</Button>
        </>
      }
    >
      {!qd ? (
        quote.error ? <ErrorNote>{quote.error}</ErrorNote> : <Skeleton className="h-32" />
      ) : (
        <div className="space-y-4">
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          {qd.units !== qd.plannedUnits ? (
            <Notice tone="info">
              The guest is leaving {qd.units < qd.plannedUnits ? "early" : "later than booked"}. The bill changes from {unitLabel(qd.billingMode, qd.plannedUnits)} to {unitLabel(qd.billingMode, qd.units)}.
            </Notice>
          ) : null}
          <dl className="space-y-2 text-sm">
            <Row label={unitLabel(qd.billingMode, qd.units)} value={formatINR(qd.total)} strong />
            <Row label="Paid" value={formatINR(qd.paid)} />
            <Row label={qd.balance < 0 ? "Refund due to guest" : "Balance due"} value={formatINR(Math.abs(qd.balance))} strong />
          </dl>
          {qd.balance > 0 ? (
            <>
              <Notice tone="warn">Collect {formatINR(qd.balance)} before check-out, using Record payment.</Notice>
              <Checkbox id="allow-bal" checked={allow} onChange={setAllow} label="Check out anyway, with the balance still owed" description="The amount stays in Pending payments." />
            </>
          ) : qd.balance < 0 ? (
            <Notice tone="warn">The guest has paid {formatINR(-qd.balance)} more than the bill. Record a refund after check-out.</Notice>
          ) : (
            <Notice tone="ok">Fully paid.</Notice>
          )}
        </div>
      )}
    </Dialog>
  );
}

function CancelDialog({ b, paid, onClose }: { b: BookingRow; paid: number; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [charge, setCharge] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chargePaise = toPaise(charge || "0");

  const go = async () => {
    if (chargePaise === null) return setError("Enter a valid cancellation charge");
    if (chargePaise > b.total_paise) return setError("The charge can't be more than the booking total");
    setBusy(true);
    setError(null);
    try {
      await api(`/api/bookings/${b.id}/cancel`, { method: "POST", body: { version: b.version, reason: reason.trim() || null, chargePaise } });
      toast(`Booking ${b.code} cancelled. Room ${b.room_number} is free for those dates.`);
      refreshAll();
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };

  const refund = paid - (chargePaise ?? 0);
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={`Cancel booking ${b.code}?`}
      description="The booking stays in History. This can't be undone."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Keep booking</Button>
          <Button variant="danger" onClick={go} loading={busy}>Cancel booking</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Field label="Cancellation charge" htmlFor="cc" hint="Leave empty for no charge.">
          <MoneyInput id="cc" value={charge} onChange={setCharge} placeholder="0" />
        </Field>
        <Field label="Reason" htmlFor="cr">
          <Textarea id="cr" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Optional" />
        </Field>
        {paid > 0 ? (
          <Notice tone={refund > 0 ? "warn" : "info"}>
            {formatINR(paid)} has been paid. {refund > 0 ? `${formatINR(refund)} will be owed back to the guest. Record the refund once it's paid.` : refund < 0 ? `${formatINR(-refund)} of the charge is still to be collected.` : "That covers the charge exactly."}
          </Notice>
        ) : null}
      </div>
    </Dialog>
  );
}

function VoidDialog({ p, onClose }: { p: PaymentRow; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (reason.trim().length < 3) return setError("Give a reason");
    setBusy(true);
    try {
      await api(`/api/payments/${p.id}/void`, { method: "POST", body: { reason: reason.trim() } });
      toast("Payment voided. It stays in the records.");
      refreshAll();
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={`Void ${formatINR(p.amount_paise)} ${KIND[p.kind].toLowerCase()}?`}
      description="Use this only for a payment entered by mistake. The record stays, marked as voided."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Keep payment</Button>
          <Button variant="danger" onClick={go} loading={busy}>Void payment</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Field label="Reason" htmlFor="vr" required>
          <Input id="vr" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} autoFocus />
        </Field>
      </div>
    </Dialog>
  );
}
