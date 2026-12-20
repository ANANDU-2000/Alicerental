"use client";

import Link from "next/link";
import { ChevronRight, Banknote, Smartphone, Landmark, CircleDollarSign, Undo2 } from "lucide-react";
import { Badge } from "./ui";
import { useCan } from "./shell";
import { formatINR } from "@/lib/money";
import { formatDate } from "@/lib/time";

export type BookingStatus = "confirmed" | "checked_in" | "checked_out" | "cancelled";

export interface BookingListItem {
  id: number;
  code: string;
  room_id: number;
  room_number: string;
  ac: boolean;
  guest_name: string;
  guest_phone: string | null;
  check_in: string;
  check_out: string;
  status: BookingStatus;
  total_paise: number;
  cancel_charge_paise: number;
  paid_paise: number;
  pending_paise?: number;
  adults: number;
  children: number;
  arrival_time: string | null;
  check_in_time: string;
  check_out_time: string;
  units: number;
  billing_mode: "nights" | "hours24";
}

export function StatusBadge({ status }: { status: BookingStatus }) {
  switch (status) {
    case "confirmed":
      return <Badge tone="info">Confirmed</Badge>;
    case "checked_in":
      return <Badge tone="brand">Checked in</Badge>;
    case "checked_out":
      return <Badge tone="neutral">Checked out</Badge>;
    case "cancelled":
      return <Badge tone="bad">Cancelled</Badge>;
  }
}

export function dueOf(b: { status: string; total_paise: number; cancel_charge_paise: number }) {
  return b.status === "cancelled" ? b.cancel_charge_paise : b.total_paise;
}

export function PayBadge({ due, paid, pending }: { due: number; paid: number; pending?: number }) {
  // Money stays out of view for people who can't see payments (for example cleaning staff).
  const canSeeMoney = useCan("payments", "view");
  if (!canSeeMoney) return null;
  const bal = due - paid;
  if (pending && bal > 0) return <Badge tone="info">UPI to verify</Badge>;
  if (bal === 0) return <Badge tone="ok">Paid</Badge>;
  if (bal < 0) return <Badge tone="warn">Refund {formatINR(-bal)}</Badge>;
  if (paid > 0) return <Badge tone="warn">Due {formatINR(bal)}</Badge>;
  return <Badge tone="warn">Unpaid {formatINR(bal)}</Badge>;
}

export const KIND_LABEL: Record<string, string> = { advance: "Advance", partial: "Part payment", final: "Final payment", refund: "Refund" };
export const METHOD_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank transfer", other: "Other" };
export const CLEAN_LABEL: Record<string, string> = { ready: "Clean / Ready", needs_cleaning: "Needs cleaning", in_progress: "Cleaning in progress", inspection: "Inspection required" };

export function CleaningBadge({ status }: { status: string }) {
  const tone = status === "ready" ? "ok" : status === "in_progress" ? "info" : "warn";
  return <Badge tone={tone}>{CLEAN_LABEL[status] ?? status}</Badge>;
}

export function unitLabel(mode: "nights" | "hours24", n: number) {
  return mode === "nights" ? `${n} night${n === 1 ? "" : "s"}` : `${n} day${n === 1 ? "" : "s"}`;
}

/** One booking as a tappable row. Used by lists on every page. */
export function BookingRow({ b, right }: { b: BookingListItem; right?: React.ReactNode }) {
  const canOpen = useCan("bookings", "view");
  const Row = canOpen ? Link : PlainRow;
  return (
    <li>
      <Row href={`/bookings/${b.id}`} className={`flex items-center gap-3 px-4 py-3 sm:px-5${canOpen ? " transition-colors hover:bg-canvas" : ""}`}>
        <span className="flex h-11 w-12 shrink-0 flex-col items-center justify-center rounded-md border border-line bg-canvas text-ink" aria-label={`Room ${b.room_number}`}>
          <span className="font-display text-[1.25rem] leading-none">{b.room_number}</span>
          <span className="mt-0.5 text-tiny leading-none text-ink-3">{b.ac ? "AC" : "Non-AC"}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate font-semibold text-ink">{b.guest_name}</span>
          </span>
          <span className="tabular mt-0.5 block truncate text-meta text-ink-3">
            {formatDate(b.check_in, { day: "numeric", month: "short" })} → {formatDate(b.check_out, { day: "numeric", month: "short" })}<span className="hidden sm:inline"> · {b.code}</span>
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {right ?? (
            <>
              <StatusBadge status={b.status} />
              <PayBadge due={dueOf(b)} paid={b.paid_paise} pending={b.pending_paise} />
            </>
          )}
        </span>
        <ChevronRight className="hidden h-4 w-4 shrink-0 text-ink-3 sm:block" aria-hidden />
      </Row>
    </li>
  );
}

/** A small tile showing how money moved: cash, UPI, bank, other, or a refund. */
export function MethodIcon({ method, refund }: { method: string; refund?: boolean }) {
  const Icon = refund ? Undo2 : method === "cash" ? Banknote : method === "upi" ? Smartphone : method === "bank" ? Landmark : CircleDollarSign;
  return (
    <span className={refund ? "flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-warn-50 text-warn-700" : "flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700"} aria-hidden>
      <Icon className="h-[18px] w-[18px]" />
    </span>
  );
}

function PlainRow({ className, children }: { href?: string; className?: string; children: React.ReactNode }) {
  return <div className={className}>{children}</div>;
}
