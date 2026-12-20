"use client";

import Link from "next/link";
import { use, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, LogIn, LogOut, IndianRupee, Pencil, Ban, Phone, Printer, ReceiptIndianRupee, MessageCircle, Receipt, Building2, UserX, Check, X, Wallet, BedDouble, History } from "lucide-react";
import { Button, Card, CardHeader, Badge, Dialog, Field, Input, MoneyInput, Checkbox, ErrorNote, Skeleton, KV, Notice, Textarea, useToast } from "@/components/ui";
import { StatusBadge, unitLabel, KIND_LABEL, METHOD_LABEL, CLEAN_LABEL, MethodIcon } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { useCan } from "@/components/shell";
import { PaymentDialog } from "@/components/payment-dialog";
import { api, useApi, refreshAll, ApiError, useOnline } from "@/lib/client/api";
import { formatINR, toPaise } from "@/lib/money";
import { formatDate, formatDateTime, todayIST } from "@/lib/time";
import { confirmationText, reminderText, waLink, waNumber } from "@/lib/whatsapp";
import { useSheets } from "@/components/front-desk/context";
import type { BookingRow, PaymentRow } from "@/lib/bookings";
import type { Settings } from "@/lib/settings";

interface Detail {
  booking: BookingRow;
  payments: (PaymentRow & { verified_by_name: string | null; verified_at: string | null; voided: boolean; void_reason: string | null })[];
  summary: { received: number; refunded: number; paid: number; pending: number; balance: number; status: string };
  activity: { id: number; at: string; detail: string; user_name: string | null; staff_id: string | null }[];
  bills: { id: number; number: string; kind: string; issued_at: string; superseded_at: string | null }[];
  due: number;
}

export default function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useApi<Detail>(`/api/bookings/${id}`);
  const settings = useApi<Settings>("/api/settings");
  const online = useOnline();
  const toast = useToast();
  const canEdit = useCan("bookings", "edit");
  const canCancel = useCan("bookings", "cancel");
  const canCheck = useCan("checkin", "edit");
  const canPay = useCan("payments", "create");
  const canVerify = useCan("payments", "edit");
  const canVoid = useCan("payments", "cancel");
  const canBill = useCan("bills", "view");
  const [dialog, setDialog] = useState<null | "pay" | "checkout" | "cancel" | "noshow" | "void">(null);
  const [voidTarget, setVoidTarget] = useState<PaymentRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // Links from the room panel (?action=checkout or ?action=pay) open the dialog once the booking has loaded
  const search = useSearchParams();
  const actionDone = useRef(false);
  useEffect(() => {
    if (actionDone.current || !q.data) return;
    actionDone.current = true;
    const a = search.get("action");
    const st = q.data.booking.status;
    if (a === "checkout" && st === "checked_in" && canCheck) setDialog("checkout");
    else if (a === "pay" && canPay && st !== "cancelled") setDialog("pay");
  }, [q.data, search, canCheck, canPay]);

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
        <Skeleton className="h-24 rounded-lg" />
        <Skeleton className="h-64 rounded-lg" />
      </div>
    );
  }

  const { booking: b, payments, summary, activity, bills, due } = q.data;
  const today = todayIST();
  const open = b.status === "confirmed" || b.status === "checked_in";
  const canCheckInNow = b.status === "confirmed" && today >= b.check_in && today < b.check_out;
  const roomNotReady = b.room_cleaning !== "ready";
  const pendingPays = payments.filter((p) => p.status === "pending" && !p.voided);
  const property = settings.data?.property;
  const activeBill = bills.find((x) => x.kind === "guest" && !x.superseded_at);
  const activeInvoice = bills.find((x) => x.kind === "invoice" && !x.superseded_at);

  const sheets = useSheets();
  const doCheckIn = () => { setActionError(null); sheets.openCheckIn(b.id); };

  const verify = async (p: PaymentRow, received: boolean) => {
    setBusy(`v${p.id}`);
    setActionError(null);
    try {
      await api(`/api/payments/${p.id}/verify`, { method: "POST", body: { received } });
      toast(received ? `${formatINR(p.amount_paise)} confirmed as received` : `${formatINR(p.amount_paise)} marked as not received`);
      refreshAll();
    } catch (e) {
      setActionError((e as ApiError).message);
    } finally {
      setBusy(null);
    }
  };

  const waConfirm = property && b.guest_phone && waNumber(b.guest_phone)
    ? waLink(b.guest_phone, confirmationText(property, b, due, summary.paid))
    : null;
  const waRemind = property && b.guest_phone && waNumber(b.guest_phone) && summary.balance > 0 && (b.status === "checked_in" || b.status === "confirmed")
    ? waLink(b.guest_phone, reminderText(property.name, b.guest_name, b.room_number, summary.balance, settings.data?.payments?.upiId))
    : null;

  return (
    <div className="animate-rise space-y-5">
      <BackLink />
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display truncate text-page lg:text-page-lg">{b.guest_name}</h1>
            <StatusBadge status={b.status} />
            {b.cancel_type === "no_show" ? <Badge tone="bad">No-show</Badge> : null}
            {b.source === "walk_in" ? <Badge>Walk-in</Badge> : null}
            {b.company_name ? <Badge tone="info">Company</Badge> : null}
          </div>
          <p className="mt-1 text-sm text-ink-3">
            {b.code} · Room {b.room_number} ({b.ac ? "AC" : "Non-AC"}) · {formatDate(b.check_in, { day: "numeric", month: "short" })} to {formatDate(b.check_out, { day: "numeric", month: "short", year: "numeric" })}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-ink-3">{summary.balance > 0 ? "Balance due" : summary.balance < 0 ? "Refund due" : "Balance"}</p>
          <p className={`tabular text-figure tracking-[-0.02em] ${summary.balance > 0 ? "text-bad-700" : summary.balance < 0 ? "text-warn-700" : "text-ok-700"}`}>
            {summary.balance === 0 ? "Paid" : formatINR(Math.abs(summary.balance))}
          </p>
          {summary.pending ? <p className="text-xs text-warn-700">{formatINR(summary.pending)} waiting for verification</p> : null}
        </div>
      </div>

      <StayTimeline b={b} paid={summary.balance <= 0 && due > 0} />

      <div className="no-print grid grid-cols-2 gap-2 *:w-full sm:flex sm:flex-wrap sm:*:w-auto">
        {b.status === "confirmed" && canCheck ? (
          <Button onClick={doCheckIn} disabled={!canCheckInNow || !online || roomNotReady || b.room_status !== "active"} title={!canCheckInNow ? `Check-in opens on ${formatDate(b.check_in)}` : undefined}>
            <LogIn className="h-4 w-4" /> Check in
          </Button>
        ) : null}
        {b.status === "checked_in" && canCheck ? (
          <Button onClick={() => setDialog("checkout")} disabled={!online}><LogOut className="h-4 w-4" /> Check out</Button>
        ) : null}
        {canPay ? (
          <Button variant={b.status === "checked_out" && summary.balance > 0 ? "primary" : "secondary"} onClick={() => setDialog("pay")} disabled={!online && summary.balance <= 0} title={!online ? "Offline: the payment is saved on this device and sent when the connection returns" : undefined}>
            <IndianRupee className="h-4 w-4" /> {summary.balance < 0 ? "Record refund" : "Record payment"}
          </Button>
        ) : null}
        {open && canEdit ? (
          <LinkButton href={`/bookings/${b.id}/edit`}><Pencil className="h-4 w-4" /> Edit</LinkButton>
        ) : null}
        {canBill || canPay ? (
          <LinkButton href={`/bill?booking=${b.id}`}><ReceiptIndianRupee className="h-4 w-4" /> Quick bill</LinkButton>
        ) : null}
        {canBill ? (
          <LinkButton href={`/print/${b.id}?type=bill`}><Printer className="h-4 w-4" /> Bill</LinkButton>
        ) : null}
        {canBill && b.company_name ? (
          <LinkButton href={`/print/${b.id}?type=invoice`}><Building2 className="h-4 w-4" /> Invoice</LinkButton>
        ) : null}
        {waConfirm && b.status !== "cancelled" ? (
          <a href={waConfirm} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 lg:h-9 items-center justify-center gap-2 rounded-md border border-line-2 bg-surface px-4 text-sm font-medium shadow-sm hover:bg-canvas">
            <MessageCircle className="h-4 w-4" /> WhatsApp
          </a>
        ) : null}
        {waRemind ? (
          <a href={waRemind} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 lg:h-9 items-center justify-center gap-2 rounded-md border border-line-2 bg-surface px-4 text-sm font-medium shadow-sm hover:bg-canvas">
            <MessageCircle className="h-4 w-4" /> <span className="sm:hidden">Reminder</span><span className="hidden sm:inline">Payment reminder</span>
          </a>
        ) : null}
        {b.status === "confirmed" && canCancel ? (
          <div className="col-span-2 grid grid-cols-2 gap-2 *:w-full sm:ml-auto sm:flex sm:*:w-auto">
            {today >= b.check_in ? (
              <Button variant="secondary" onClick={() => setDialog("noshow")} disabled={!online}><UserX className="h-4 w-4" /> No-show</Button>
            ) : null}
            <Button variant="danger" onClick={() => setDialog("cancel")} disabled={!online}><Ban className="h-4 w-4" /> Cancel</Button>
          </div>
        ) : null}
      </div>

      {b.status === "confirmed" && !canCheckInNow && today < b.check_in ? (
        <p className="-mt-2 text-sm text-ink-3">Check-in opens on {formatDate(b.check_in, { weekday: "long", day: "numeric", month: "short" })}.</p>
      ) : null}
      {b.status === "confirmed" && canCheckInNow && b.room_status !== "active" ? (
        <Notice tone="warn">Room {b.room_number} is under maintenance. Move the guest to another room with Edit before check-in.</Notice>
      ) : b.status === "confirmed" && canCheckInNow && roomNotReady ? (
        <Notice tone="warn">
          Room {b.room_number} is not ready ({CLEAN_LABEL[b.room_cleaning]}). Mark it clean on the <Link href="/rooms" className="font-medium underline">Rooms</Link> page before check-in.
        </Notice>
      ) : null}
      {b.status === "confirmed" && today >= b.check_out ? (
        <Notice tone="warn">This booking&apos;s dates have passed without a check-in. Edit the dates if the guest is still coming, or mark it as a no-show.</Notice>
      ) : null}
      {actionError ? <ErrorNote>{actionError}</ErrorNote> : null}

      {pendingPays.length ? (
        <Card className="border-warn-200 bg-warn-50">
          <div className="space-y-3 p-4 sm:p-5">
            <p className="text-sm font-semibold text-warn-800">{pendingPays.length === 1 ? "1 payment is" : `${pendingPays.length} payments are`} waiting for verification</p>
            {pendingPays.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span><span className="tabular font-medium">{formatINR(p.amount_paise)}</span> · {METHOD_LABEL[p.method]}{p.reference ? ` · Ref ${p.reference}` : ""} · {p.receipt_no}</span>
                {canVerify ? (
                  <span className="flex gap-2">
                    <Button size="sm" onClick={() => verify(p, true)} loading={busy === `v${p.id}`} disabled={!online}><Check className="h-4 w-4" /> Received</Button>
                    <Button size="sm" variant="secondary" onClick={() => verify(p, false)} disabled={!online || busy === `v${p.id}`}><X className="h-4 w-4" /> Not received</Button>
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <Card>
            <CardHeader icon={<Receipt />} title="Charges" subtitle={`${b.billing_mode === "nights" ? "Billed per night" : "Billed per 24 hours"} · price saved at booking`} />
            <dl className="space-y-2 border-t border-line px-4 py-4 text-sm sm:px-5">
              <Row label={`${unitLabel(b.billing_mode, b.units)} × ${formatINR(b.rate_paise)}`} value={formatINR(b.room_charge_paise)} />
              {b.bed_charge_paise ? <Row label={`Extra bed × ${b.extra_beds}`} value={formatINR(b.bed_charge_paise)} /> : null}
              {b.guest_charge_paise ? <Row label="Extra adults" value={formatINR(b.guest_charge_paise)} /> : null}
              {b.extra_paise ? <Row label={`Additional${b.extra_note ? ` (${b.extra_note})` : ""}`} value={formatINR(b.extra_paise)} /> : null}
              {b.discount_paise ? <Row label="Discount" value={`− ${formatINR(b.discount_paise)}`} /> : null}
              {b.status === "cancelled" ? (
                <>
                  <Row label="Stay total (cancelled)" value={<s className="text-ink-3">{formatINR(b.total_paise)}</s>} />
                  <Row label={b.cancel_type === "no_show" ? "No-show charge" : "Cancellation charge"} value={formatINR(b.cancel_charge_paise)} />
                </>
              ) : null}
              <Row label="Total" value={formatINR(due)} strong />
              <Row label="Paid (verified)" value={formatINR(summary.paid)} />
              {summary.pending ? <Row label="Waiting for verification" value={formatINR(summary.pending)} /> : null}
              <Row label={summary.balance < 0 ? "Refund due to guest" : "Balance"} value={formatINR(Math.abs(summary.balance))} strong />
            </dl>
          </Card>

          <Card>
            <CardHeader icon={<Wallet />} title="Payments" subtitle={payments.length ? `${payments.length} record${payments.length === 1 ? "" : "s"}` : undefined} />
            {payments.length ? (
              <ul className="divide-y divide-line border-t border-line">
                {payments.map((p) => (
                  <li key={p.id} className={`flex items-start gap-3 px-4 py-3 sm:px-5 ${p.voided || p.status === "not_received" ? "opacity-60" : ""}`}>
                    <MethodIcon method={p.method} refund={p.kind === "refund"} />
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-medium">
                        {KIND_LABEL[p.kind]} · {METHOD_LABEL[p.method]}
                        {p.voided ? <Badge tone="bad" className="ml-1">Voided</Badge> : p.status === "pending" ? <Badge tone="warn" className="ml-1">To verify</Badge> : p.status === "not_received" ? <Badge tone="bad" className="ml-1">Not received</Badge> : null}
                      </p>
                      <p className="text-ink-3">
                        {p.receipt_no} · {formatDateTime(p.received_at)}{p.recorded_by_name ? ` · by ${p.recorded_by_name}${p.recorded_by_staff ? ` (${p.recorded_by_staff})` : ""}` : ""}
                      </p>
                      {p.reference ? <p className="text-ink-3">Ref {p.reference}</p> : null}
                      {p.verified_by_name && p.status !== "pending" ? <p className="text-ink-3">Checked by {p.verified_by_name}{p.verified_at ? `, ${formatDateTime(p.verified_at)}` : ""}</p> : null}
                      {p.note ? <p className="text-ink-3">{p.note}</p> : null}
                      {p.voided && p.void_reason ? <p className="text-bad-700">Void reason: {p.void_reason}</p> : null}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className={`tabular font-semibold ${p.voided ? "line-through" : ""} ${p.kind === "refund" ? "text-warn-700" : ""}`}>
                        {p.kind === "refund" ? "− " : ""}{formatINR(p.amount_paise)}
                      </span>
                      <span className="flex gap-3">
                        {canBill && !p.voided && p.status === "received" ? (
                          <Link href={`/print/${b.id}?type=receipt&payment=${p.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline"><Receipt className="h-3.5 w-3.5" />Receipt</Link>
                        ) : null}
                        {canVoid && !p.voided ? (
                          <button className="text-xs font-medium text-ink-3 hover:text-bad-700" onClick={() => { setVoidTarget(p); setDialog("void"); }}>Void</button>
                        ) : null}
                      </span>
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
            <CardHeader icon={<BedDouble />} title="Stay" />
            <dl className="grid grid-cols-2 gap-4 border-t border-line px-4 py-4 sm:px-5">
              <KV label="Check-in">{b.actual_check_in_at ? formatDateTime(b.actual_check_in_at) : `${formatDate(b.check_in)}, from ${b.check_in_time}`}</KV>
              <KV label="Check-out">{b.actual_check_out_at ? formatDateTime(b.actual_check_out_at) : `${formatDate(b.check_out)}, by ${b.check_out_time}`}</KV>
              <KV label="Room">{b.room_number} · {b.ac ? "AC" : "Non-AC"} · {b.room_floor === 0 ? "Ground" : "First"} floor</KV>
              <KV label="Guests">{b.adults} adult{b.adults === 1 ? "" : "s"}{b.children ? `, ${b.children} child${b.children === 1 ? "" : "ren"}` : ""}{b.extra_beds ? ` · ${b.extra_beds} extra bed${b.extra_beds === 1 ? "" : "s"}` : ""}</KV>
              <KV label="Phone">{b.guest_phone ? <a className="inline-flex items-center gap-1 text-brand-700 hover:underline" href={`tel:${b.guest_phone.replace(/\s/g, "")}`}><Phone className="h-3.5 w-3.5" />{b.guest_phone}</a> : "—"}</KV>
              <KV label="Expected arrival">{b.arrival_time ? b.arrival_time.slice(0, 5) : "—"}</KV>
              <KV label="ID proof">{b.id_proof || "—"}</KV>
              <KV label="Room status">{CLEAN_LABEL[b.room_cleaning]}</KV>
              {b.guest_address ? <div className="col-span-2"><KV label="Address">{b.guest_address}</KV></div> : null}
              {b.company_name ? (
                <div className="col-span-2">
                  <KV label="Company">
                    {b.company_name}
                    {b.company_contact ? ` · ${b.company_contact}` : ""}
                    {b.company_gstin ? ` · GSTIN ${b.company_gstin}` : ""}
                    {b.company_address ? <span className="block text-ink-3">{b.company_address}</span> : null}
                  </KV>
                </div>
              ) : null}
              {b.notes ? <div className="col-span-2"><KV label="Notes">{b.notes}</KV></div> : null}
              {b.status === "cancelled" ? <div className="col-span-2"><KV label={b.cancel_type === "no_show" ? "No-show" : "Cancelled"}>{formatDateTime(b.cancelled_at)}{b.cancel_reason ? ` · ${b.cancel_reason}` : ""}</KV></div> : null}
              <div className="col-span-2"><KV label="Booked">{formatDateTime(b.created_at)}{b.created_by_name ? ` by ${b.created_by_name}` : ""}</KV></div>
              {activeBill || activeInvoice ? (
                <div className="col-span-2">
                  <KV label="Documents">
                    {[activeBill ? `Bill ${activeBill.number}` : null, activeInvoice ? `Invoice ${activeInvoice.number}` : null].filter(Boolean).join(" · ")}
                  </KV>
                </div>
              ) : null}
            </dl>
          </Card>
          <Card>
            <CardHeader icon={<History />} title="History" />
            <ol className="space-y-3 border-t border-line px-4 py-4 sm:px-5">
              {activity.map((a) => (
                <li key={a.id} className="text-sm">
                  <span className="text-ink">{a.detail}</span>
                  <span className="mt-0.5 block text-xs text-ink-3">{formatDateTime(a.at)}{a.user_name ? ` · ${a.user_name}${a.staff_id ? ` (${a.staff_id})` : ""}` : ""}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {dialog === "pay" ? <PaymentDialog b={b} balance={summary.balance} paid={summary.paid} pending={summary.pending ?? 0} onClose={() => setDialog(null)} /> : null}
      {dialog === "checkout" ? <CheckoutDialog b={b} onClose={() => setDialog(null)} onStale={q.reload} onPay={canPay && online ? () => setDialog("pay") : undefined} /> : null}
      {dialog === "cancel" || dialog === "noshow" ? <CancelDialog b={b} paid={summary.paid} type={dialog === "noshow" ? "no_show" : "cancelled"} onClose={() => setDialog(null)} /> : null}
      {dialog === "void" && voidTarget ? <VoidDialog p={voidTarget} onClose={() => { setDialog(null); setVoidTarget(null); }} /> : null}
    </div>
  );
}

function LinkButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex h-11 lg:h-9 items-center justify-center gap-2 rounded-md border border-line-2 bg-surface px-4 text-sm font-medium shadow-sm hover:bg-canvas">
      {children}
    </Link>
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

function CheckoutDialog({ b, onClose, onStale, onPay }: { b: BookingRow; onClose: () => void; onStale: () => void; onPay?: () => void }) {
  const toast = useToast();
  const canBill = useCan("bills", "view");
  const [done, setDone] = useState(false);
  const quote = useApi<{ units: number; plannedUnits: number; total: number; previousTotal: number; paid: number; pending: number; balance: number; checkOut: string; plannedCheckOut: string; billingMode: "nights" | "hours24"; version: number }>(`/api/bookings/${b.id}/checkout`);
  const [allow, setAllow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const qd = quote.data;

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/bookings/${b.id}/checkout`, { method: "POST", body: { version: b.version, allowBalance: allow } });
      toast(`${b.guest_name} checked out. Room ${b.room_number} now needs cleaning.`);
      refreshAll();
      if (canBill) {
        setDone(true);
        setBusy(false);
      } else onClose();
    } catch (e) {
      const err = e as ApiError;
      setError(err.message);
      setBusy(false);
      if (err.code === "stale") onStale();
    }
  };

  if (done) {
    return (
      <Dialog
        open
        onOpenChange={(v) => !v && onClose()}
        title={`${b.guest_name} has checked out`}
        description={`Room ${b.room_number} is now marked as needing cleaning.`}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>Done</Button>
            <Link href={`/print/${b.id}?type=bill`} className="inline-flex h-11 lg:h-9 items-center gap-2 rounded-md bg-brand-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-brand-700">
              <Printer className="h-4 w-4" /> Print final bill
            </Link>
          </>
        }
      >
        <p className="text-sm text-ink-2">The final bill is ready to print or save as PDF.</p>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={`Check out ${b.guest_name}`}
      description={`Room ${b.room_number}. After check-out the room is marked as needing cleaning.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Not now</Button>
          {qd && qd.balance > 0 && onPay && !allow ? (
            // Money is still due: collecting it is the main step, so it takes the primary place.
            <>
              <Button variant="secondary" disabled>Check out</Button>
              <Button onClick={onPay}>Record payment</Button>
            </>
          ) : (
            <Button onClick={go} loading={busy} disabled={!qd || (qd.balance > 0 && !allow)}>Check out</Button>
          )}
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
            <Row label={`Final bill (${unitLabel(qd.billingMode, qd.units)})`} value={formatINR(qd.total)} strong />
            <Row label="Paid (verified)" value={formatINR(qd.paid)} />
            {qd.pending ? <Row label="Waiting for verification" value={formatINR(qd.pending)} /> : null}
            <Row label={qd.balance < 0 ? "Refund due to guest" : "Balance due"} value={formatINR(Math.abs(qd.balance))} strong />
          </dl>
          {qd.balance > 0 ? (
            <>
              <Notice tone="warn">Collect {formatINR(qd.balance)} before check-out{onPay ? " with Record payment" : ""}.{qd.pending ? " Payments waiting for verification don't count yet." : ""}</Notice>
              <Checkbox id="allow-bal" checked={allow} onChange={setAllow} label="Check out anyway, with the balance still owed" description="The amount stays under Balances owed on the Payments page." />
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

function CancelDialog({ b, paid, type, onClose }: { b: BookingRow; paid: number; type: "cancelled" | "no_show"; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [charge, setCharge] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chargePaise = toPaise(charge || "0");
  const noShow = type === "no_show";

  const go = async () => {
    if (chargePaise === null) return setError("Enter a valid charge");
    if (chargePaise > b.total_paise) return setError("The charge can't be more than the booking total");
    setBusy(true);
    setError(null);
    try {
      await api(`/api/bookings/${b.id}/cancel`, { method: "POST", body: { version: b.version, type, reason: reason.trim() || null, chargePaise } });
      toast(noShow ? `${b.guest_name} marked as a no-show. Room ${b.room_number} is free.` : `Booking ${b.code} cancelled. Room ${b.room_number} is free for those dates.`);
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
      title={noShow ? `Mark ${b.guest_name} as a no-show?` : `Cancel booking ${b.code}?`}
      description="The booking stays in History. This can't be undone."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Keep booking</Button>
          <Button variant="danger" onClick={go} loading={busy}>{noShow ? "Mark no-show" : "Cancel booking"}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Field label={noShow ? "No-show charge" : "Cancellation charge"} htmlFor="cc" hint="Leave empty for no charge.">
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
      title={`Void ${formatINR(p.amount_paise)} ${KIND_LABEL[p.kind].toLowerCase()}?`}
      description={`Receipt ${p.receipt_no}. Use this only for a payment entered by mistake. The record stays, marked as voided.`}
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


/** Booked → Checked in → Paid → Checked out, from the booking's own fields. Display only. */
function StayTimeline({ b, paid }: { b: BookingRow; paid: boolean }) {
  if (b.status === "cancelled") return null;
  const steps: { label: string; done: boolean; when?: string }[] = [
    { label: "Booked", done: true, when: formatDateTime(b.created_at) },
    { label: "Checked in", done: !!b.actual_check_in_at, when: b.actual_check_in_at ? formatDateTime(b.actual_check_in_at) : undefined },
    { label: "Paid", done: paid },
    { label: "Checked out", done: !!b.actual_check_out_at, when: b.actual_check_out_at ? formatDateTime(b.actual_check_out_at) : formatDate(b.check_out, { day: "numeric", month: "short" }) + " due" },
  ];
  const current = steps.findIndex((x) => !x.done);
  return (
    <ol aria-label="Stay progress" className="no-print grid grid-cols-4 gap-1 rounded-lg border border-line bg-surface px-3 py-3 sm:px-4">
      {steps.map((st, i) => (
        <li key={st.label} className="relative min-w-0">
          <div className="flex items-center gap-1.5">
            <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] ${st.done ? "border-brand-600 bg-brand-600 text-white" : i === current ? "border-terra-500 bg-terra-50 text-terra-700" : "border-line-2 bg-raised text-ink-3"}`}>
              {st.done ? <Check className="h-3 w-3" /> : i + 1}
            </span>
            {i < steps.length - 1 ? <span aria-hidden className={`h-px flex-1 ${st.done ? "bg-brand-500" : "bg-line-2"}`} /> : null}
          </div>
          <p className={`mt-1.5 truncate text-xs font-medium ${st.done || i === current ? "text-ink" : "text-ink-3"}`}>
            {st.label}<span className="sr-only">{st.done ? ", done" : i === current ? ", next" : ", not yet"}</span>
          </p>
          {st.when ? <p className="hidden truncate text-[11px] text-ink-3 sm:block">{st.when}</p> : null}
        </li>
      ))}
    </ol>
  );
}
