"use client";

import Link from "next/link";
import { useState } from "react";
import { X } from "lucide-react";
import { cn, Button, Skeleton, useToast } from "@/components/ui";
import { useCan } from "@/components/shell";
import { PaymentDialog } from "@/components/payment-dialog";
import { useApi, api, refreshAll, ApiError, useOnline } from "@/lib/client/api";
import { formatINR } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/time";
import { waLink, reminderText } from "@/lib/whatsapp";
import type { Settings } from "@/lib/settings";
import { ICONS } from "@/lib/icons";
import { ROOM_STATE, type RoomStateKey } from "@/lib/room-state";
import { STATE_ICON } from "./RoomMap";
import { useSheets } from "@/components/front-desk/context";
import type { RoomView } from "@/app/api/rooms/route";

type Cleaning = RoomView["cleaning_status"];
const CLEAN_WORD: Record<Cleaning, string> = { ready: "Ready", needs_cleaning: "Needs cleaning", in_progress: "Cleaning in progress", inspection: "Waiting for inspection" };

export const STATE_BADGE: Record<RoomStateKey, string> = {
  ready: "bg-ok-50 text-ok-700",
  arriving: "bg-plum-50 text-plum-700",
  occupied: "bg-info-50 text-info-700",
  due_out: "bg-info-50 text-info-700 ring-1 ring-inset ring-info-200",
  needs_cleaning: "bg-warn-50 text-warn-700",
  cleaning: "bg-warn-50 text-warn-700",
  inspection: "bg-warn-50 text-warn-700 ring-1 ring-inset ring-warn-200",
  out_of_service: "bg-sunken text-ink-2",
  needs_you: "bg-bad-600 text-white",
};

export function RoomStateBadge({ state, className }: { state: RoomStateKey; className?: string }) {
  const Icon = STATE_ICON[state];
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-semibold", STATE_BADGE[state], className)}>
      <Icon className="h-3.5 w-3.5" aria-hidden /> {ROOM_STATE[state].label}
    </span>
  );
}

interface BookingDetail { summary: { paid: number; pending: number; balance: number }; due: number; booking: { id: number; code: string; guest_name: string; status: string } }

const FLOOR = ["Ground floor", "First floor"];

/** Everything about one room, with the one action its state calls for. */
export function RoomPanel({ room: r, state, today, onClose, onEdit, onAction, hideTitle, className }: { room: RoomView; state: RoomStateKey; today: string; onClose?: () => void; onEdit?: () => void; onAction?: () => void; hideTitle?: boolean; className?: string }) {
  const occ = r.occupant;
  const sheets = useSheets();
  const canCheck = useCan("checkin", "edit");
  const canBook = useCan("bookings", "create");
  const canSeeBookings = useCan("bookings", "view");
  const canSeeMoney = useCan("payments", "view");
  const canPay = useCan("payments", "create");
  const canClean = useCan("cleaning", "edit");
  const canEditRoom = useCan("rooms", "edit");
  const online = useOnline();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const settings = useApi<Settings>("/api/settings");
  const detail = useApi<BookingDetail>(occ && canSeeBookings && canSeeMoney ? `/api/bookings/${occ.booking_id}` : null);

  const clean = async (to: Cleaning) => {
    setBusy(to);
    try {
      await api(`/api/rooms/${r.id}/cleaning`, { method: "POST", body: { version: r.version, to } });
      toast(`Room ${r.number}: ${CLEAN_WORD[to]}`);
    } catch (e) {
      toast((e as ApiError).message, "bad");
    } finally {
      refreshAll();
      setBusy(null);
    }
  };

  const bookingHref = occ ? `/bookings/${occ.booking_id}` : "#";
  type Act = { label: string; href?: string; run?: () => void; key: string; icon?: React.ComponentType<{ className?: string }> };
  const primary: Act[] = [];
  const secondary: Act[] = [];
  const cleanAct = (to: Cleaning, label: string): Act | null => (canClean ? { key: to, label, run: () => clean(to) } : null);
  const push = (list: Act[], a: Act | null | false | undefined) => { if (a) list.push(a); };

  switch (state) {
    case "ready":
      push(primary, canBook && r.status === "active" && { key: "book", label: "New booking", run: () => { onAction?.(); sheets.openBooking({ roomId: r.id, from: today }); }, icon: ICONS.newBooking });
      push(secondary, cleanAct("needs_cleaning", "Needs cleaning"));
      break;
    case "arriving":
      push(primary, canCheck && !!occ && { key: "in", label: "Check in", run: () => { onAction?.(); sheets.openCheckIn(occ!.booking_id); }, icon: ICONS.checkIn });
      push(secondary, canPay && !!detail.data && { key: "pay", label: "Record advance", run: () => setPaying(true) });
      break;
    case "needs_you":
      push(primary, cleanAct(r.cleaning_status === "in_progress" ? "ready" : "in_progress", r.cleaning_status === "in_progress" ? "Mark ready" : "Start cleaning"));
      push(secondary, canSeeBookings && { key: "open", label: "Open booking", href: bookingHref });
      break;
    case "occupied":
      push(primary, canPay && !!detail.data && { key: "pay", label: "Record payment", run: () => setPaying(true), icon: ICONS.recordPayment });
      push(secondary, canSeeBookings && { key: "open", label: "Open booking", href: bookingHref });
      break;
    case "due_out":
      push(primary, canSeeBookings && { key: "out", label: "Check out", href: occ ? `${bookingHref}?action=checkout` : bookingHref, icon: ICONS.checkOut });
      push(secondary, canPay && !!detail.data && { key: "pay", label: "Record payment", run: () => setPaying(true) });
      break;
    case "needs_cleaning":
      push(primary, cleanAct("in_progress", "Start cleaning"));
      push(secondary, cleanAct("ready", "Mark ready"));
      break;
    case "cleaning":
      push(primary, cleanAct("ready", "Mark ready"));
      push(secondary, cleanAct("inspection", "Needs inspection"));
      break;
    case "inspection":
      push(primary, cleanAct("ready", "Mark ready"));
      push(secondary, cleanAct("needs_cleaning", "Back to cleaning"));
      break;
    case "out_of_service":
      push(primary, canEditRoom && onEdit && { key: "edit", label: "Back in service", run: onEdit });
      break;
  }
  if (canEditRoom && onEdit && state !== "out_of_service") push(secondary, { key: "edit", label: "Room details", run: onEdit });

  const actBtn = (a: Act, main: boolean) => {
    const Icon = a.icon;
    const cls = cn("inline-flex h-11 w-full items-center justify-center gap-2 rounded-md px-4 text-button transition-colors lg:h-9", main ? (state === "needs_you" ? "bg-terra-600 text-white hover:bg-terra-700" : "bg-brand-600 text-white hover:bg-brand-700") : "border border-line-2 bg-surface text-ink hover:bg-raised");
    return a.href ? (
      <Link key={a.key} href={a.href} className={cls}>{Icon ? <Icon className="h-4 w-4" /> : null}{a.label}</Link>
    ) : (
      <Button key={a.key} variant={main ? "primary" : "secondary"} onClick={a.run} loading={busy === a.key} disabled={!online || !!busy} className={cn("w-full", main && state === "needs_you" && "bg-terra-600 hover:bg-terra-700")}>
        {Icon ? <Icon className="h-4 w-4" /> : null}{a.label}
      </Button>
    );
  };

  const guests = occ ? `${occ.adults} adult${occ.adults === 1 ? "" : "s"}${occ.children ? `, ${occ.children} child${occ.children === 1 ? "" : "ren"}` : ""}` : "";
  const d = detail.data;

  return (
    <section className={cn("flex flex-col", className)} aria-label={`Room ${r.number}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-overline uppercase tracking-[0.08em] text-ink-3">{FLOOR[r.floor]} · {occ ? (occ.ac ? "AC stay" : "Non-AC stay") : "AC and non-AC"}</p>
          {hideTitle ? null : <h2 className="mt-1 font-display text-display text-ink lg:text-display-lg">Room {r.number}</h2>}
        </div>
        {onClose ? (
          <button onClick={onClose} className="-mr-2 rounded-md p-2 text-ink-3 transition-colors hover:bg-sand-100 hover:text-ink" aria-label="Close room panel"><X className="h-5 w-5" /></button>
        ) : null}
      </div>
      <div className="mt-3"><RoomStateBadge state={state} /></div>

      {occ ? (
        <dl className="mt-5 grid grid-cols-2 gap-x-4">
          <div>
            <dt className="text-overline uppercase tracking-[0.08em] text-ink-3">{occ.status === "checked_in" ? "Checked in" : "Arrival"}</dt>
            <dd className="mt-1 font-display text-[1.75rem] leading-8 text-ink">{occ.status === "checked_in" ? formatDate(occ.check_in, { day: "numeric", month: "short" }) : occ.arrival_time ?? formatDate(occ.check_in, { day: "numeric", month: "short" })}</dd>
          </div>
          <div>
            <dt className="text-overline uppercase tracking-[0.08em] text-ink-3">Leaves</dt>
            <dd className="mt-1 font-display text-[1.75rem] leading-8 text-ink">{occ.check_out <= today ? "Today" : formatDate(occ.check_out, { day: "numeric", month: "short" })}</dd>
          </div>
        </dl>
      ) : r.next_arrival ? (
        <dl className="mt-5">
          <dt className="text-overline uppercase tracking-[0.08em] text-ink-3">Next arrival</dt>
          <dd className="mt-1 font-display text-[1.75rem] leading-8 text-ink">{formatDate(r.next_arrival.check_in, { weekday: "short", day: "numeric", month: "short" })}</dd>
          <dd className="text-meta text-ink-3">{r.next_arrival.guest_name}</dd>
        </dl>
      ) : null}

      <div className="mt-5 divide-y divide-line border-y border-line text-body">
        {occ ? (
          <div className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="truncate font-semibold text-ink">{occ.guest_name}</p>
              <p className="text-meta text-ink-3">{guests} · {occ.ac ? "AC" : "Non-AC"} · {occ.code}</p>
            </div>
            {occ.guest_phone ? (
              <div className="flex shrink-0 gap-1">
                <a href={`tel:${occ.guest_phone.replace(/\s/g, "")}`} aria-label={`Call ${occ.guest_name}`} className="flex h-10 w-10 items-center justify-center rounded-md text-ink-2 hover:bg-sand-100 lg:h-9 lg:w-9"><ICONS.call className="h-[18px] w-[18px]" /></a>
                <a href={waLink(occ.guest_phone, detail.data && detail.data.summary.balance > 0 && settings.data ? reminderText(settings.data.property.name, occ.guest_name, r.number, detail.data.summary.balance, settings.data.payments?.upiId) : "")} title={detail.data && detail.data.summary.balance > 0 ? "Send a payment reminder on WhatsApp" : "WhatsApp"} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${occ.guest_name}`} className="flex h-10 w-10 items-center justify-center rounded-md text-ink-2 hover:bg-sand-100 lg:h-9 lg:w-9"><ICONS.whatsapp className="h-[18px] w-[18px]" /></a>
              </div>
            ) : null}
          </div>
        ) : null}
        {occ && canSeeMoney && canSeeBookings ? (
          d ? (
            <dl className="grid grid-cols-3 gap-2 py-3">
              <div><dt className="text-xs text-ink-3">Bill</dt><dd className="tabular font-semibold text-ink">{formatINR(d.due)}</dd></div>
              <div><dt className="text-xs text-ink-3">Received</dt><dd className="tabular font-semibold text-ink">{formatINR(d.summary.paid)}</dd></div>
              <div><dt className="text-xs text-ink-3">Balance</dt><dd className={cn("tabular font-semibold", d.summary.balance > 0 ? "text-bad-700" : "text-ok-700")}>{d.summary.balance > 0 ? formatINR(d.summary.balance) : "Paid"}</dd></div>
              {d.summary.pending > 0 ? <p className="col-span-3 text-xs text-info-700">{formatINR(d.summary.pending)} by UPI or bank waiting to be checked</p> : null}
            </dl>
          ) : <div className="py-3"><Skeleton className="h-10" /></div>
        ) : null}
        {!occ ? (
          <dl className="grid grid-cols-2 gap-2 py-3">
            <div><dt className="flex items-center gap-1 text-xs text-ink-3"><ICONS.ac className="h-3.5 w-3.5" aria-hidden /> AC per night</dt><dd className="tabular font-semibold text-ink">{formatINR(r.rate_ac_paise)}</dd></div>
            <div><dt className="flex items-center gap-1 text-xs text-ink-3"><ICONS.nonAc className="h-3.5 w-3.5" aria-hidden /> Non-AC per night</dt><dd className="tabular font-semibold text-ink">{formatINR(r.rate_nonac_paise)}</dd></div>
          </dl>
        ) : null}
        <div className="py-3">
          <p className="text-xs text-ink-3">Cleaning</p>
          <p className="text-ink">{CLEAN_WORD[r.cleaning_status]}{r.cleaning_by_name && r.cleaning_at ? <span className="text-ink-3"> · {r.cleaning_by_name}, {formatDateTime(r.cleaning_at)}</span> : null}</p>
        </div>
        {r.status === "maintenance" && r.maintenance_note ? (
          <div className="py-3"><p className="text-xs text-ink-3">Out of service</p><p className="text-ink">{r.maintenance_note}</p></div>
        ) : r.description ? (
          <div className="py-3"><p className="text-meta text-ink-3">{r.description}</p></div>
        ) : null}
      </div>

      {primary.length || secondary.length ? (
        <div className="mt-5 grid gap-2">
          {primary.map((a) => actBtn(a, true))}
          {secondary.length ? <div className={cn("grid gap-2", secondary.length > 1 && "grid-cols-2")}>{secondary.slice(0, 2).map((a) => actBtn(a, false))}</div> : null}
        </div>
      ) : null}

      {paying && d ? (
        <PaymentDialog b={d.booking} balance={d.summary.balance} paid={d.summary.paid} pending={d.summary.pending} onClose={() => setPaying(false)} onSaved={() => { setPaying(false); detail.reload(); }} />
      ) : null}
    </section>
  );
}
