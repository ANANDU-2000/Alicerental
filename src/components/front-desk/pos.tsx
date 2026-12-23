"use client";

import Link from "next/link";
import { useState } from "react";
import { Banknote, Landmark, QrCode } from "lucide-react";
import { Sheet, Skeleton, Notice, useToast, cn } from "@/components/ui";
import { useCan } from "@/components/shell";
import { ICheck, ICheckIn, ICheckOut, IChevron } from "@/components/icons";
import { api, ApiError, newRef, refreshAll, useApi, useOnline } from "@/lib/client/api";
import { formatINR, toPaise } from "@/lib/money";
import type { Settings } from "@/lib/settings";
import type { BookingListItem } from "@/components/booking-bits";
import { dueOf } from "@/components/booking-bits";

/**
 * Point-of-sale pieces for the front desk: one colour per job, big tap targets, one button to finish.
 * Blue books, green checks in, orange takes money, dark checks out.
 */
export const POS = {
  book: "bg-[#2563D9] hover:bg-[#1F56BF] text-white",
  checkin: "bg-[#1A7F45] hover:bg-[#156B3A] text-white",
  collect: "bg-[#B35A00] hover:bg-[#A04F00] text-white",
  checkout: "bg-[#26272B] hover:bg-[#35363B] text-white",
  clean: "bg-sand-200 hover:bg-line-2 text-ink",
} as const;

/** A big POS tile: icon top-left, count badge top-right, title and a short line at the bottom. */
export function ActionTile({ tone, icon, title, line, count, onClick, href, disabled }: { tone: keyof typeof POS; icon: React.ReactNode; title: string; line: string; count?: number; onClick?: () => void; href?: string; disabled?: boolean }) {
  const inner = (
    <>
      <span className="flex w-full items-start justify-between">
        <span className="[&>svg]:h-7 [&>svg]:w-7" aria-hidden>{icon}</span>
        {count ? <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-white/25 px-2.5 text-[1.0625rem] font-bold tabular">{count}</span> : null}
      </span>
      <span className="block text-left">
        <span className="block text-[1.1875rem] font-bold leading-6 tracking-[-0.01em]">{title}</span>
        <span className="mt-0.5 block truncate text-meta font-medium">{line}</span>
      </span>
    </>
  );
  const cls = cn("press relative flex h-[104px] flex-col justify-between overflow-hidden rounded-[20px] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition-colors sm:h-[118px] sm:p-[18px]", POS[tone], disabled && "pointer-events-none opacity-50");
  return href ? <Link href={href} className={cls}>{inner}</Link> : <button type="button" onClick={onClick} disabled={disabled} className={cls}>{inner}</button>;
}

/** A full-width big button in a POS colour. */
export function BigButton({ tone, children, className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone: keyof typeof POS }) {
  return <button type="button" {...rest} className={cn("press inline-flex h-12 w-full items-center justify-center gap-2 rounded-[14px] px-4 text-[1rem] font-bold transition-colors disabled:opacity-50 [&>svg]:h-5 [&>svg]:w-5", POS[tone], className)}>{children}</button>;
}

/** Same look as BigButton, for links. */
export function BigLink({ tone, children, className, href, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { tone: keyof typeof POS; href: string }) {
  return <Link href={href} {...rest} className={cn("press inline-flex h-12 w-full items-center justify-center gap-2 rounded-[14px] px-4 text-[1rem] font-bold transition-colors [&>svg]:h-5 [&>svg]:w-5", POS[tone], className)}>{children}</Link>;
}

/** A selectable POS tile (radio). */
export function PickTile({ on, onClick, title, line, icon, label }: { on: boolean; onClick: () => void; title: React.ReactNode; line?: React.ReactNode; icon?: React.ReactNode; label?: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} aria-label={label} onClick={onClick}
      className={cn("press flex min-h-[76px] flex-col items-start justify-between gap-1 rounded-[16px] border-2 px-3.5 py-3 text-left transition-colors",
        on ? "border-[#2563D9] bg-[#EAF1FE]" : "border-line bg-surface hover:border-line-2")}>
      {icon ? <span className={cn("[&>svg]:h-6 [&>svg]:w-6", on ? "text-[#2563D9]" : "text-ink-2")} aria-hidden>{icon}</span> : null}
      <span className={cn("block text-[1.1875rem] font-bold leading-6 tabular", on ? "text-[#2563D9]" : "text-ink")}>{title}</span>
      {line ? <span className="block text-xs font-medium text-ink-3">{line}</span> : null}
    </button>
  );
}

type Method = "cash" | "upi" | "bank";

/**
 * Take money the POS way: how much (full, half, ₹1,000 or typed), how (cash, UPI, bank), one big button.
 * Cash is confirmed by pressing the button. UPI and bank count only once someone ticks that the money
 * arrived; otherwise they wait in Payments to be checked, as everywhere else in the app.
 */
export function PayPanel({ booking, balance, pending, paid, onDone, compact }: { booking: { id: number; code: string; guest_name: string; status: string; room_number: string }; balance: number; pending: number; paid: number; onDone: () => void; compact?: boolean }) {
  const open = Math.max(0, balance - pending);
  const [mode, setMode] = useState<"full" | "half" | "1000" | "custom">("full");
  const [custom, setCustom] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [seen, setSeen] = useState(false);
  const [given, setGiven] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ref] = useState(newRef);
  const online = useOnline();
  const toast = useToast();
  const settings = useApi<Settings>("/api/settings");
  const pay = settings.data?.payments;
  const half = Math.round(open / 2 / 100_00) * 100_00 || Math.round(open / 2);
  const amount = mode === "full" ? open : mode === "half" ? half : mode === "1000" ? Math.min(open, 1000_00) : toPaise(custom || "0") ?? 0;
  const verified = method === "cash" || seen;
  const kind = booking.status === "confirmed" ? "advance" : amount >= open ? "final" : "partial";
  const cashOptions = Array.from(new Set([amount, Math.ceil(amount / 500_00) * 500_00, Math.ceil(amount / 2000_00) * 2000_00, Math.ceil(amount / 2000_00) * 2000_00 + 2000_00])).filter((n) => n > 0).slice(0, 4);

  if (open <= 0) {
    return <div className="rounded-[16px] bg-ok-50 px-4 py-3 text-body font-semibold text-ok-700">{pending > 0 ? `${formatINR(pending)} is waiting to be checked in Payments.` : "Fully paid."}</div>;
  }

  const save = async () => {
    if (!amount || amount <= 0) { setError("Enter the amount"); return; }
    if (amount > open) { setError(`Only ${formatINR(open)} is still due`); return; }
    setBusy(true);
    setError(null);
    try {
      await api(`/api/bookings/${booking.id}/payments`, { method: "POST", body: { clientRef: ref, kind, method, amountPaise: amount, reference: null, note: null, verified } });
      toast(verified ? `${formatINR(amount)} received from ${booking.guest_name}` : `${formatINR(amount)} ${method === "upi" ? "UPI" : "bank"} payment is waiting to be checked`);
      refreshAll();
      onDone();
    } catch (e) {
      setError((e as ApiError).status === 0 ? "The connection dropped. Try again." : (e as ApiError).message);
      setBusy(false);
    }
  };

  const label = !verified ? `Save as waiting · ${formatINR(amount)}` : `${method === "cash" ? "Cash received" : method === "upi" ? "UPI received" : "Bank received"} · ${formatINR(amount)}`;
  return (
    <div className="space-y-5">
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div>
        <p className="text-meta font-semibold text-ink-3">Still to pay</p>
        <p className={cn("font-bold tracking-[-0.03em] text-ink tabular", compact ? "text-[2.25rem] leading-10" : "text-[3rem] leading-[3.25rem]")}>{formatINR(open)}</p>
        {pending > 0 ? <p className="text-xs text-ink-3">{formatINR(pending)} more is waiting to be checked.</p> : null}
      </div>
      <div>
        <p className="mb-2 text-body font-bold text-ink">How much now?</p>
        <div role="radiogroup" aria-label="How much now" className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <PickTile on={mode === "full"} onClick={() => setMode("full")} title="Full" line={formatINR(open)} />
          {open > 1000_00 ? <PickTile on={mode === "half"} onClick={() => setMode("half")} title="Half" line={formatINR(half)} /> : null}
          {open > 1000_00 ? <PickTile on={mode === "1000"} onClick={() => setMode("1000")} title="₹1,000" line="Advance" /> : null}
          <PickTile on={mode === "custom"} onClick={() => setMode("custom")} title="Other" line="Type amount" />
        </div>
        {mode === "custom" ? (
          <label className="mt-2.5 flex h-14 items-center gap-2 rounded-[14px] border-2 border-line-2 bg-surface px-4 focus-within:border-[#2563D9]">
            <span className="text-xl font-bold text-ink-3">₹</span>
            <input aria-label="Amount" inputMode="decimal" autoFocus value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^0-9.]/g, ""))} className="h-full min-w-0 flex-1 bg-transparent text-xl font-bold text-ink outline-none tabular" placeholder="0" />
          </label>
        ) : null}
      </div>
      <div>
        <p className="mb-2 text-body font-bold text-ink">How are they paying?</p>
        <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-3 gap-2.5">
          <PickTile on={method === "cash"} onClick={() => { setMethod("cash"); setSeen(false); }} icon={<Banknote />} title="Cash" label="Cash" />
          <PickTile on={method === "upi"} onClick={() => { setMethod("upi"); setSeen(false); }} icon={<QrCode />} title="UPI" label="UPI" />
          <PickTile on={method === "bank"} onClick={() => { setMethod("bank"); setSeen(false); }} icon={<Landmark />} title="Bank" label="Bank" />
        </div>
      </div>
      {method === "upi" ? (
        <div className="flex flex-col gap-4 rounded-[18px] border border-line bg-surface p-4 sm:flex-row sm:items-center">
          {pay?.qrFileId
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={`/api/files/${pay.qrFileId}`} alt="UPI QR code" className="h-40 w-40 shrink-0 rounded-[12px] border border-line bg-white object-contain p-1.5" />
            : <p className="text-meta text-ink-3">No UPI QR yet. The owner can add it in Business settings.</p>}
          <div className="min-w-0">
            <p className="text-lg font-bold text-ink tabular">{formatINR(amount)}</p>
            {pay?.upiId ? <p className="truncate text-meta text-ink-2">to {pay.upiId}</p> : null}
            <p className="mt-1 text-xs text-ink-3">Turn the screen to the guest. Check your UPI app before ticking below.</p>
          </div>
        </div>
      ) : null}
      {method === "cash" && amount > 0 ? (
        <div>
          <p className="mb-2 text-body font-bold text-ink">Cash given</p>
          <div role="radiogroup" aria-label="Cash given" className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {cashOptions.map((n) => <PickTile key={n} on={given === n} onClick={() => setGiven(n)} title={formatINR(n)} line={n === amount ? "Exact" : `Give back ${formatINR(n - amount)}`} />)}
          </div>
          {given && given > amount ? <p className="mt-2 text-lg font-bold text-[#A85400]">Give back {formatINR(given - amount)}</p> : null}
        </div>
      ) : null}
      {method !== "cash" ? (
        <label className="flex cursor-pointer items-start gap-3 rounded-[14px] bg-sunken px-4 py-3">
          <input type="checkbox" checked={seen} onChange={(e) => setSeen(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[#1A7F45]" />
          <span className="text-meta text-ink-2"><span className="font-semibold text-ink">I&apos;ve seen this money arrive.</span> Leave it unticked and it waits in Payments to be checked.</span>
        </label>
      ) : null}
      <BigButton tone="checkin" className="h-14 text-[1.0625rem]" onClick={save} disabled={busy || !online || amount <= 0}>
        {busy ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden /> : <ICheck />}{online ? label : "You're offline"}
      </BigButton>
      {!compact ? <p className="text-center text-xs text-ink-3">{paid > 0 ? `${formatINR(paid)} paid before. ` : ""}Booking {booking.code}</p> : null}
    </div>
  );
}

interface Detail {
  booking: { id: number; code: string; guest_name: string; status: string; room_number: string; check_in: string; check_out: string };
  summary: { paid: number; pending: number; balance: number };
}

/** Collect money for one booking. */
export function CollectSheet({ id, onClose }: { id: number; onClose: () => void }) {
  const q = useApi<Detail>(`/api/bookings/${id}`);
  const d = q.data;
  return (
    <Sheet open onOpenChange={(v) => !v && onClose()} label="Collect payment" title={d ? `Collect from ${d.booking.guest_name}` : "Collect payment"} subtitle={d ? `Room ${d.booking.room_number} · Booking ${d.booking.code}` : undefined}>
      {!d ? <div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
        : <PayPanel booking={d.booking} balance={d.summary.balance} pending={d.summary.pending} paid={d.summary.paid} onDone={onClose} />}
    </Sheet>
  );
}

export type PickKind = "checkin" | "collect" | "checkout";

/** "Who?" for the big buttons on Today: the guests that job applies to, as big rows. */
export function PickSheet({ kind, list, onClose, onPick }: { kind: PickKind; list: BookingListItem[]; onClose: () => void; onPick: (b: BookingListItem) => void }) {
  const canSeeMoney = useCan("payments", "view");
  const title = kind === "checkin" ? "Check in" : kind === "collect" ? "Collect payment" : "Check out";
  return (
    <Sheet open onOpenChange={(v) => !v && onClose()} label={`${title}: pick a guest`} title={title} subtitle="Who?">
      {list.length === 0 ? <p className="text-body text-ink-3">Nobody right now.</p> : (
        <ul className="space-y-2.5">
          {list.map((b) => {
            const owe = Math.max(0, dueOf(b) - b.paid_paise - (b.pending_paise ?? 0));
            const inner = (
              <>
                <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-full", kind === "checkin" ? "bg-ok-50 text-ok-700" : kind === "collect" ? "bg-warn-50 text-warn-700" : "bg-sunken text-ink")}>{kind === "checkin" ? <ICheckIn className="h-5 w-5" /> : kind === "checkout" ? <ICheckOut className="h-5 w-5" /> : <Banknote className="h-5 w-5" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[1.0625rem] font-bold text-ink">{b.guest_name}</span>
                  <span className="block truncate text-meta text-ink-3">Room {b.room_number}</span>
                </span>
                {canSeeMoney ? <span className={cn("shrink-0 text-[1.0625rem] font-bold tabular", owe ? "text-[#A85400]" : "text-ok-700")}>{owe ? formatINR(owe) : "Paid"}</span> : null}
                <IChevron className="h-5 w-5 shrink-0 text-ink-3" />
              </>
            );
            const cls = "press flex min-h-[68px] w-full items-center gap-3 rounded-[16px] border-2 border-line bg-surface px-3.5 py-2.5 text-left hover:border-line-2";
            return (
              <li key={b.id}>
                {kind === "checkout"
                  ? <Link href={`/bookings/${b.id}?action=checkout`} onClick={onClose} className={cls}>{inner}</Link>
                  : <button type="button" onClick={() => onPick(b)} className={cls}>{inner}</button>}
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}
