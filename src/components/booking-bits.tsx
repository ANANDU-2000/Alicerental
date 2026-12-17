"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Badge } from "./ui";
import { formatINR } from "@/lib/money";
import { formatDate } from "@/lib/time";

export type BookingStatus = "confirmed" | "checked_in" | "checked_out" | "cancelled";

export interface BookingListItem {
  id: number;
  code: string;
  room_number: string;
  room_type: "AC" | "NON_AC";
  guest_name: string;
  guest_phone: string | null;
  check_in: string;
  check_out: string;
  status: BookingStatus;
  total_paise: number;
  cancel_charge_paise: number;
  paid_paise: number;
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

export function PayBadge({ due, paid }: { due: number; paid: number }) {
  const bal = due - paid;
  if (bal === 0) return <Badge tone="ok">Paid</Badge>;
  if (bal < 0) return <Badge tone="warn">Refund {formatINR(-bal)}</Badge>;
  if (paid > 0) return <Badge tone="warn">Due {formatINR(bal)}</Badge>;
  return <Badge tone="neutral">Unpaid {formatINR(bal)}</Badge>;
}

export function RoomType({ type }: { type: "AC" | "NON_AC" | string }) {
  return <span>{type === "AC" ? "AC" : "Non-AC"}</span>;
}

export function unitLabel(mode: "nights" | "hours24", n: number) {
  return mode === "nights" ? `${n} night${n === 1 ? "" : "s"}` : `${n} day${n === 1 ? "" : "s"}`;
}

/** One booking as a tappable row. Used by lists on every page. */
export function BookingRow({ b, right }: { b: BookingListItem; right?: React.ReactNode }) {
  return (
    <li>
      <Link href={`/bookings/${b.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-canvas sm:px-5">
        <span className="flex h-10 w-12 shrink-0 flex-col items-center justify-center rounded-lg bg-canvas text-ink" aria-label={`Room ${b.room_number}`}>
          <span className="text-sm font-semibold leading-none">{b.room_number}</span>
          <span className="mt-0.5 text-[10px] leading-none text-ink-3">{b.room_type === "AC" ? "AC" : "Non-AC"}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate font-medium text-ink">{b.guest_name}</span>
          </span>
          <span className="mt-0.5 block truncate text-sm text-ink-3">
            {formatDate(b.check_in, { day: "numeric", month: "short" })} → {formatDate(b.check_out, { day: "numeric", month: "short" })} · {b.code}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {right ?? (
            <>
              <StatusBadge status={b.status} />
              <PayBadge due={dueOf(b)} paid={b.paid_paise} />
            </>
          )}
        </span>
        <ChevronRight className="hidden h-4 w-4 shrink-0 text-ink-3 sm:block" aria-hidden />
      </Link>
    </li>
  );
}
