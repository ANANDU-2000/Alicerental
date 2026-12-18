"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Skeleton, ErrorNote, PageHeader, Segmented, Dialog, cn } from "@/components/ui";
import { dueOf, type BookingListItem } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { useCan } from "@/components/shell";
import { useApi } from "@/lib/client/api";
import { formatINR } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/time";
import { ICONS } from "@/lib/icons";
import { ROOM_STATE } from "@/lib/room-state";
import { RoomMap } from "@/components/room-map/RoomMap";
import { RoomPanel, RoomStateBadge } from "@/components/room-map/RoomPanel";
import { useRoomMap, useWide } from "@/components/room-map/use-rooms";

interface Dashboard {
  today: string;
  rooms: {
    total: number; available: number; reserved: number; occupied: number; maintenance: number; needsCleaning: number; readyForGuests: number;
    list: { id: number; number: string; state: "available" | "reserved" | "occupied" | "maintenance"; cleaning_status: string }[];
  };
  money: { collected: number; refunded: number; net: number; count: number; byMethod: { cash: number; upi: number; bank: number; other: number }; pendingVerify: { id: number; booking_id: number; code: string; guest_name: string; amount_paise: number; method: string }[] } | null;
  expenses: { total: number; count: number } | null;
  arrivals: BookingListItem[];
  departures: BookingListItem[];
  inHouse: BookingListItem[];
  upcoming: BookingListItem[];
  pending: { total: number; count: number; items: { id: number; code: string; guest_name: string; room_number: string; balance: number }[] } | null;
  activity: { id: number; at: string; detail: string; booking_id: number | null; user_name: string | null; staff_id: string | null; action: string }[];
}

type Need = { key: string; tone: "urgent" | "normal"; title: string; detail: string; action: string; href?: string; roomId?: number };

export default function TodayPage() {
  const q = useApi<Dashboard>("/api/dashboard");
  const d = q.data;
  const canSeeRooms = useCan("rooms", "view");
  const canSeeBookings = useCan("bookings", "view");
  const canEditRoom = useCan("rooms", "edit");
  const map = useRoomMap(canSeeRooms);
  const wide = useWide("(min-width: 1280px)");
  const [selected, setSelected] = useState<number | null>(null);
  const [floor, setFloor] = useState<"both" | "0" | "1">("both");
  const selectedRoom = map.rooms.find((r) => r.id === selected) ?? null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || t.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      if (e.key === "Escape") setSelected(null);
      if (/^[1-9]$/.test(e.key)) { const r = map.rooms.find((x) => Number(x.number) === Number(e.key)); if (r) setSelected(r.id); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [map.rooms]);

  // The Needs-you queue: arrivals, departures, rooms to clean before a guest, payments to check, guests who owe.
  const needs: Need[] = [];
  if (d) {
    for (const b of d.arrivals) {
      const st = map.states.get(b.room_id);
      needs.push(st === "needs_you"
        ? { key: `c${b.id}`, tone: "urgent", title: `Room ${b.room_number} isn't ready`, detail: `${b.guest_name} arrives today${b.arrival_time ? ` at ${b.arrival_time.slice(0, 5)}` : ""}`, action: "Open room", roomId: b.room_id }
        : { key: `a${b.id}`, tone: "normal", title: `${b.guest_name} arrives`, detail: `Room ${b.room_number} · ${b.arrival_time ? b.arrival_time.slice(0, 5) : "time not set"}`, action: "Check in", href: canSeeBookings ? `/bookings/${b.id}` : undefined, roomId: b.room_id });
    }
    for (const b of d.departures) needs.push({ key: `d${b.id}`, tone: b.check_out < d.today ? "urgent" : "normal", title: `${b.guest_name} checks out`, detail: `Room ${b.room_number}${b.check_out < d.today ? ` · was due ${formatDate(b.check_out, { day: "numeric", month: "short" })}` : ` · by ${b.check_out_time.slice(0, 5)}`}`, action: "Check out", href: canSeeBookings ? `/bookings/${b.id}?action=checkout` : undefined, roomId: b.room_id });
    for (const r of map.rooms) {
      const st = map.states.get(r.id);
      if (st === "needs_cleaning") needs.push({ key: `n${r.id}`, tone: "normal", title: `Room ${r.number} needs cleaning`, detail: r.next_arrival ? `Next guest ${formatDate(r.next_arrival.check_in, { day: "numeric", month: "short" })}` : "No guest waiting", action: "Open room", roomId: r.id });
    }
    if (d.money?.pendingVerify.length) {
      const n = d.money.pendingVerify.length;
      needs.push({ key: "verify", tone: "normal", title: `${n} UPI or bank payment${n === 1 ? "" : "s"} to check`, detail: `${formatINR(d.money.pendingVerify.reduce((s, p) => s + p.amount_paise, 0))} waiting to be confirmed`, action: "Verify", href: "/payments" });
    }
    for (const b of d.pending?.items.slice(0, 4) ?? []) needs.push({ key: `o${b.id}`, tone: "normal", title: `${b.guest_name} owes ${formatINR(b.balance)}`, detail: `Room ${b.room_number} · ${b.code}`, action: "Open", href: `/bookings/${b.id}` });
  }

  const movements = d ? [
    ...d.arrivals.map((b) => ({ b, kind: "in" as const, time: b.arrival_time?.slice(0, 5) ?? b.check_in_time.slice(0, 5) })),
    ...d.departures.map((b) => ({ b, kind: "out" as const, time: b.check_out_time.slice(0, 5) })),
  ].sort((x, y) => x.time.localeCompare(y.time)) : [];

  const floors = floor === "both" ? (wide ? [1, 0] : [0]) : [Number(floor)];
  const pick: "both" | "0" | "1" = floor === "both" && !wide ? "0" : floor;
  const greeting = (() => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; })();

  return (
    <div className="animate-rise">
      <PageHeader title={greeting} subtitle={d ? `${formatDate(d.today, { weekday: "long", day: "numeric", month: "long" })} · ${needs.length ? `${needs.length} thing${needs.length === 1 ? "" : "s"} need${needs.length === 1 ? "s" : ""} you` : "nothing needs you right now"}` : "\u00a0"} />
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="order-2 min-w-0 space-y-6 xl:order-1">
          {canSeeRooms ? (
            <section className="rounded-xl border border-line bg-surface p-3 sm:p-5" aria-labelledby="map-h">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
                <div>
                  <h2 id="map-h" className="text-overline uppercase tracking-[0.08em] text-ink-3">Rooms right now</h2>
                  <p className="mt-1 text-meta text-ink-2">{map.rooms.length ? summary(map.states) : "\u00a0"}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Segmented ariaLabel="Floor" value={pick} onChange={setFloor} options={[...(wide ? [{ value: "both" as const, label: "Both" }] : []), { value: "0" as const, label: "Ground" }, { value: "1" as const, label: "First" }]} />
                  <Link href="/rooms" className="hidden h-9 items-center gap-1 rounded-md px-2 text-meta font-semibold text-brand-700 hover:bg-sand-100 sm:inline-flex">All rooms <ChevronRight className="h-3.5 w-3.5" /></Link>
                </div>
              </div>
              {map.q.data ? (
                <RoomMap rooms={map.mapRooms} layout={map.layout} floors={floors} selectedId={selected} onSelect={(id) => setSelected(id === selected && wide ? null : id)} compact={!wide} />
              ) : <Skeleton className="h-72" />}
            </section>
          ) : null}

          {d?.money || d?.expenses ? (
            <section aria-label="Money today" className="grid grid-cols-1 divide-y divide-line rounded-xl border border-line bg-surface sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {d.money ? (
                <Figure label="Collected today" value={formatINR(d.money.net)} tone="ok" sub={`Cash ${formatINR(d.money.byMethod.cash)} · UPI ${formatINR(d.money.byMethod.upi)} · Bank ${formatINR(d.money.byMethod.bank)}`} href="/payments" />
              ) : null}
              {d.pending ? <Figure label="Owed by guests" value={formatINR(d.pending.total)} tone={d.pending.total > 0 ? "bad" : undefined} sub={d.pending.count ? `${d.pending.count} guest${d.pending.count === 1 ? "" : "s"}` : "All settled"} href="/payments" /> : null}
              {d.expenses ? <Figure label="Expenses today" value={formatINR(d.expenses.total)} sub={`${d.expenses.count} entr${d.expenses.count === 1 ? "y" : "ies"}`} href="/expenses" /> : null}
            </section>
          ) : null}

          {d && canSeeBookings ? (
            <section className="rounded-xl border border-line bg-surface" aria-labelledby="mv-h">
              <div className="flex items-center justify-between px-5 pt-4 pb-2">
                <h2 id="mv-h" className="text-overline uppercase tracking-[0.08em] text-ink-3">Today&apos;s arrivals and departures</h2>
                <Link href="/bookings" className="text-meta font-semibold text-brand-700 hover:underline">Bookings</Link>
              </div>
              {movements.length ? (
                <table className="w-full text-body">
                  <thead className="sr-only"><tr><th>Time</th><th>Guest</th><th>Room</th><th>Money</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {movements.map(({ b, kind, time }) => {
                      const due = dueOf(b) - b.paid_paise;
                      return (
                        <tr key={`${kind}${b.id}`} className="hover:bg-raised">
                          <td className="w-20 py-3 pl-5 align-top"><span className="font-display text-[1.25rem] leading-6 text-ink">{time}</span></td>
                          <td className="py-3 align-top">
                            <Link href={`/bookings/${b.id}`} className="font-semibold text-ink hover:underline">{b.guest_name}</Link>
                            <p className="flex items-center gap-1.5 text-xs text-ink-3">{kind === "in" ? <ICONS.checkIn className="h-3.5 w-3.5" /> : <ICONS.checkOut className="h-3.5 w-3.5" />}{kind === "in" ? "Arriving" : "Leaving"} · {b.adults + b.children} guest{b.adults + b.children === 1 ? "" : "s"} · {b.ac ? "AC" : "Non-AC"}</p>
                          </td>
                          <td className="py-3 align-top"><span className="font-display text-[1.25rem] leading-6 text-ink">{b.room_number}</span></td>
                          <td className="py-3 pr-5 text-right align-top tabular text-meta">{due > 0 ? <span className="font-semibold text-bad-700">{formatINR(due)} due</span> : <span className="text-ok-700">Paid</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : <p className="px-5 pb-5 text-body text-ink-3">No arrivals or departures left today.</p>}
            </section>
          ) : null}

          {d?.activity.length ? (
            <section className="rounded-xl border border-line bg-surface" aria-labelledby="act-h">
              <div className="flex items-center justify-between px-5 pt-4 pb-2">
                <h2 id="act-h" className="text-overline uppercase tracking-[0.08em] text-ink-3">Recent activity</h2>
                <Link href="/history?tab=activity" className="text-meta font-semibold text-brand-700 hover:underline">History</Link>
              </div>
              <ul className="divide-y divide-line px-5 pb-2">
                {d.activity.slice(0, 6).map((a) => (
                  <li key={a.id} className="flex items-baseline justify-between gap-4 py-2.5 text-meta">
                    <span className="min-w-0 text-ink-2">{a.booking_id && canSeeBookings ? <Link href={`/bookings/${a.booking_id}`} className="hover:underline">{a.detail}</Link> : a.detail}</span>
                    <span className="shrink-0 text-xs text-ink-3">{formatDateTime(a.at)}{a.user_name ? ` · ${a.user_name}` : ""}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <aside className="order-1 xl:sticky xl:top-24 xl:order-2 xl:self-start">
          {wide && selectedRoom ? (
            <div key={selectedRoom.id} className="animate-fade-in rounded-xl border border-line bg-surface p-5 shadow-[var(--shadow-raise)]">
              <RoomPanel room={selectedRoom} state={map.states.get(selectedRoom.id)!} today={map.today} onClose={() => setSelected(null)} onEdit={canEditRoom ? () => { window.location.href = "/rooms"; } : undefined} />
            </div>
          ) : (
            <section className="rounded-xl border border-line bg-surface p-5" aria-labelledby="need-h">
              <h2 id="need-h" className="text-overline uppercase tracking-[0.08em] text-ink-3">Needs you</h2>
              {!d ? <Skeleton className="mt-3 h-40" /> : needs.length ? (
                <ul className="mt-2 divide-y divide-line">
                  {needs.map((n) => (
                    <li key={n.key} className="flex items-center gap-3 py-3">
                      <span className={cn("mt-1 h-2 w-2 shrink-0 self-start rounded-full", n.tone === "urgent" ? "bg-terra-600" : "bg-brand-500")} aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-body font-semibold text-ink">{n.title}</p>
                        <p className="truncate text-xs text-ink-3">{n.detail}</p>
                      </div>
                      {n.href ? (
                        <Link href={n.href} className={cn("inline-flex h-10 shrink-0 items-center rounded-md px-3 text-meta font-semibold lg:h-8", n.tone === "urgent" ? "bg-terra-600 text-white hover:bg-terra-700" : "border border-line-2 text-ink hover:bg-raised")}>{n.action}</Link>
                      ) : n.roomId ? (
                        <button onClick={() => setSelected(n.roomId!)} className={cn("inline-flex h-10 shrink-0 items-center rounded-md px-3 text-meta font-semibold lg:h-8", n.tone === "urgent" ? "bg-terra-600 text-white hover:bg-terra-700" : "border border-line-2 text-ink hover:bg-raised")}>{n.action}</button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-3 text-body text-ink-2">Nothing needs you right now.</p>}
            </section>
          )}
        </aside>
      </div>

      {!wide && selectedRoom ? (
        <Dialog open onOpenChange={(v) => !v && setSelected(null)} title={`Room ${selectedRoom.number}`}>
          <RoomPanel room={selectedRoom} state={map.states.get(selectedRoom.id)!} today={map.today} />
        </Dialog>
      ) : null}
    </div>
  );
}

function summary(states: Map<number, string>) {
  const c = (k: string) => [...states.values()].filter((v) => v === k).length;
  const parts = [`${c("ready")} ready`, `${c("occupied") + c("due_out")} occupied`];
  const arriving = c("arriving") + c("needs_you");
  if (arriving) parts.push(`${arriving} arriving`);
  const cleaning = c("needs_cleaning") + c("cleaning") + c("inspection");
  if (cleaning) parts.push(`${cleaning} being cleaned`);
  return parts.join(" · ");
}

function Figure({ label, value, sub, tone, href }: { label: string; value: string; sub?: string; tone?: "ok" | "bad"; href: string }) {
  return (
    <Link href={href} className="block px-5 py-4 transition-colors hover:bg-raised">
      <p className="text-overline uppercase tracking-[0.08em] text-ink-3">{label}</p>
      <p className={cn("tabular mt-2 text-figure tracking-[-0.02em]", tone === "ok" ? "text-ok-700" : tone === "bad" ? "text-bad-700" : "text-ink")}>{value}</p>
      {sub ? <p className="tabular mt-1 truncate text-xs text-ink-3">{sub}</p> : null}
    </Link>
  );
}
