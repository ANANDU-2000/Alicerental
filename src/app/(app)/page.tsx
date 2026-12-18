"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight, AlertTriangle } from "lucide-react";
import { Skeleton, ErrorNote, Segmented, Dialog, Button, Notice, useToast, cn } from "@/components/ui";
import { dueOf, type BookingListItem } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { PaymentDialog } from "@/components/payment-dialog";
import { useCan } from "@/components/shell";
import { useApi, api, refreshAll, ApiError, useOnline } from "@/lib/client/api";
import { formatINR } from "@/lib/money";
import { formatDate, formatDateTime, addDays } from "@/lib/time";
import { ICONS } from "@/lib/icons";
import { ROOM_STATE, type RoomStateKey } from "@/lib/room-state";
import { STATE_ICON } from "@/components/room-map/RoomMap";
import { RoomPanel, STATE_BADGE } from "@/components/room-map/RoomPanel";
import { useRoomMap } from "@/components/room-map/use-rooms";
import type { RoomView } from "@/app/api/rooms/route";

interface Dashboard {
  today: string;
  rooms: { total: number; available: number; reserved: number; occupied: number; maintenance: number; needsCleaning: number; readyForGuests: number };
  money: { collected: number; refunded: number; net: number; count: number; byMethod: { cash: number; upi: number; bank: number; other: number }; pendingVerify: { id: number; booking_id: number; code: string; guest_name: string; amount_paise: number; method: string }[] } | null;
  expenses: { total: number; count: number } | null;
  arrivals: BookingListItem[];
  departures: BookingListItem[];
  inHouse: BookingListItem[];
  upcoming: BookingListItem[];
  pending: { total: number; count: number; items: { id: number; code: string; guest_name: string; room_number: string; balance: number }[] } | null;
  activity: { id: number; at: string; detail: string; booking_id: number | null; user_name: string | null; staff_id: string | null; action: string }[];
}

const owing = (b: BookingListItem) => Math.max(0, dueOf(b) - b.paid_paise);
const hm = (t: string | null | undefined) => (t ? t.slice(0, 5) : "");
const short = (d: string) => formatDate(d, { day: "numeric", month: "short" });

/**
 * Today is built around the five things reception asks first: which rooms are free, who arrives,
 * who leaves, who owes money and which rooms need cleaning. The room rack supports those answers;
 * the full floor map lives on Rooms.
 */
export default function TodayPage() {
  const q = useApi<Dashboard>("/api/dashboard");
  const d = q.data;
  const canSeeRooms = useCan("rooms", "view");
  const canSeeBookings = useCan("bookings", "view");
  const canCheck = useCan("checkin", "edit");
  const canEditRoom = useCan("rooms", "edit");
  const map = useRoomMap(canSeeRooms);
  const [selected, setSelected] = useState<number | null>(null);
  const [checkingIn, setCheckingIn] = useState<BookingListItem | null>(null);
  const selectedRoom = map.rooms.find((r) => r.id === selected) ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || t.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      if (/^[1-9]$/.test(e.key)) { const r = map.rooms.find((x) => Number(x.number) === Number(e.key)); if (r) setSelected(r.id); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [map.rooms]);

  // Counts from the same room states the rack shows, so the numbers and the tiles always agree.
  const count = (...keys: RoomStateKey[]) => [...map.states.values()].filter((k) => keys.includes(k)).length;
  const today = d?.today ?? map.today;
  const arrivedToday = d ? d.inHouse.filter((b) => b.check_in === d.today) : [];
  const leftToday = useLeftToday(d?.today);

  // Things that block a guest or the money, beyond the arrival and departure lists themselves.
  const attention: { key: string; urgent: boolean; text: string; href?: string; roomId?: number }[] = [];
  if (d) {
    for (const b of d.arrivals) if (map.states.get(b.room_id) === "needs_you") attention.push({ key: `r${b.id}`, urgent: true, text: `Room ${b.room_number} isn't clean and ${b.guest_name} arrives today`, roomId: b.room_id });
    for (const b of d.departures) if (b.check_out < d.today) attention.push({ key: `o${b.id}`, urgent: true, text: `${b.guest_name} was due out on ${short(b.check_out)}`, href: `/bookings/${b.id}?action=checkout` });
    if (d.money?.pendingVerify.length) attention.push({ key: "v", urgent: false, text: `${d.money.pendingVerify.length} UPI or bank payment${d.money.pendingVerify.length === 1 ? "" : "s"} to verify`, href: "/payments" });
  }

  return (
    <div className="animate-rise space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div>
          <h1 className="font-display text-[2rem] leading-9 tracking-[-0.01em] text-ink">Today</h1>
          <p className="text-meta text-ink-3">{today ? formatDate(today, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "\u00a0"}</p>
        </div>
        {canSeeBookings ? (
          <nav className="flex gap-1 text-meta font-semibold" aria-label="Booking views">
            <Link href="/bookings?view=calendar" className="rounded-md px-2.5 py-1.5 text-brand-700 hover:bg-sand-100">Calendar</Link>
            <Link href="/rooms" className="rounded-md px-2.5 py-1.5 text-brand-700 hover:bg-sand-100">Floor map</Link>
          </nav>
        ) : null}
      </header>
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}

      {/* 1. The whole house in one line */}
      <section aria-label="At a glance" className="grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface sm:grid-cols-4 xl:grid-cols-8 [&>*]:border-line [&>*]:border-b xl:[&>*]:border-b-0 [&>*:not(:last-child)]:border-r">
        {!d || !map.q.data ? Array.from({ length: 8 }).map((_, i) => <div key={i} className="p-3"><Skeleton className="h-11" /></div>) : (
          <>
            <Cell label="Free to sell" value={count("ready")} sub={`of ${map.rooms.length} rooms`} tone={count("ready") ? "ok" : undefined} href="/rooms" />
            <Cell label="Occupied" value={count("occupied", "due_out")} sub={count("due_out") ? `${count("due_out")} leaving today` : "In house"} />
            <Cell label="Arriving" value={d.arrivals.length + arrivedToday.length} sub={arrivedToday.length ? `${arrivedToday.length} checked in` : d.arrivals.length ? "None in yet" : "No arrivals"} tone={count("needs_you") ? "bad" : undefined} />
            <Cell label="Departing" value={d.departures.length + leftToday} sub={leftToday ? `${leftToday} checked out` : d.departures.length ? "None out yet" : "No departures"} />
            <Cell label="To clean" value={count("needs_cleaning", "needs_you", "cleaning", "inspection")} sub={count("cleaning", "inspection") ? `${count("cleaning", "inspection")} in progress` : "Housekeeping"} tone={count("needs_you") ? "bad" : undefined} />
            {d.money ? <Cell label="Collected" value={formatINR(d.money.net)} sub={`Cash ${formatINR(d.money.byMethod.cash)} · UPI ${formatINR(d.money.byMethod.upi)}`} tone="ok" href="/payments" /> : <Cell label="Closed" value={count("out_of_service")} sub="Out of service" />}
            {d.pending ? <Cell label="Owed" value={formatINR(d.pending.total)} sub={d.pending.count ? `${d.pending.count} guest${d.pending.count === 1 ? "" : "s"}` : "All settled"} tone={d.pending.total ? "bad" : undefined} href="/payments" /> : <Cell label="In progress" value={count("cleaning", "inspection")} sub="Being cleaned" />}
            {d.money ? <Cell label="To verify" value={d.money.pendingVerify.length} sub={d.money.pendingVerify.length ? formatINR(d.money.pendingVerify.reduce((s, p) => s + p.amount_paise, 0)) : "Nothing waiting"} tone={d.money.pendingVerify.length ? "warn" : undefined} href="/payments" /> : <Cell label="Next 7 days" value={d.upcoming.length} sub="Arrivals booked" />}
          </>
        )}
      </section>

      {attention.length ? (
        <ul className="space-y-1.5" aria-label="Needs attention">
          {attention.map((a) => (
            <li key={a.key} className={cn("flex items-center gap-3 rounded-md border px-3 py-2 text-meta", a.urgent ? "border-terra-200 bg-terra-50 text-terra-800" : "border-warn-200 bg-warn-50 text-warn-800")}>
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">{a.text}</span>
              {a.href ? <Link href={a.href} className="shrink-0 font-semibold underline-offset-2 hover:underline">Open</Link> : a.roomId ? <button onClick={() => setSelected(a.roomId!)} className="shrink-0 font-semibold underline-offset-2 hover:underline">Open room</button> : null}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* 2. Arrivals and departures: on phones these come first */}
        <div className="order-1 space-y-5 xl:order-2">
          {canSeeBookings ? (
            <>
              <Movement
                id="arrivals" title="Arrivals" icon={ICONS.checkIn} loading={!d}
                done={arrivedToday.length}
                empty="No arrivals today."
                rows={(d?.arrivals ?? []).map((b) => ({
                  b, time: hm(b.arrival_time) || `from ${hm(b.check_in_time)}`,
                  warn: map.states.get(b.room_id) === "needs_you" ? "Room not clean yet" : b.check_in < (d?.today ?? "") ? `Due ${short(b.check_in)}` : null,
                  action: canCheck ? { label: "Check in", run: () => setCheckingIn(b) } : undefined,
                }))}
                showMoney={!!d?.money}
              />
              <Movement
                id="departures" title="Departures" icon={ICONS.checkOut} loading={!d}
                done={leftToday}
                empty="No departures today."
                rows={(d?.departures ?? []).map((b) => ({
                  b, time: `by ${hm(b.check_out_time)}`,
                  warn: b.check_out < (d?.today ?? "") ? `Was due ${short(b.check_out)}` : null,
                  action: canCheck ? { label: "Check out", href: `/bookings/${b.id}?action=checkout` } : undefined,
                }))}
                showMoney={!!d?.money}
              />
            </>
          ) : null}
        </div>

        {/* 3. Room rack: every room, its guest, its cleaning and its next step */}
        <div className="order-2 min-w-0 space-y-5 xl:order-1">
          {canSeeRooms ? (
            <RoomRack
              rooms={map.rooms} states={map.states} today={today} loading={!map.q.data}
              floorsConfirmed={map.settings.data?.stay.floorsConfirmed}
              stays={new Map([...(d?.inHouse ?? []), ...(d?.arrivals ?? [])].map((b) => [b.room_id, b]))}
              showMoney={!!d?.money}
              onOpen={setSelected}
            />
          ) : null}
          {canSeeBookings ? <NextDays today={today} total={map.rooms.filter((r) => r.status === "active").length} /> : null}
        </div>
      </div>

      {/* 4. Money and what happened */}
      <div className="grid gap-5 lg:grid-cols-3">
        {d?.money || d?.expenses ? (
          <Panel title="Money today" link={{ href: "/reports", label: "Daily closing" }}>
            <dl className="divide-y divide-line text-meta">
              {d.money ? (
                <>
                  <Row label="Cash" value={formatINR(d.money.byMethod.cash)} />
                  <Row label="UPI" value={formatINR(d.money.byMethod.upi)} />
                  <Row label="Bank and other" value={formatINR(d.money.byMethod.bank + d.money.byMethod.other)} />
                  {d.money.refunded ? <Row label="Refunds paid" value={`− ${formatINR(d.money.refunded)}`} /> : null}
                </>
              ) : null}
              {d.expenses ? <Row label={`Expenses (${d.expenses.count})`} value={d.expenses.total ? `− ${formatINR(d.expenses.total)}` : formatINR(0)} href="/expenses" /> : null}
              {d.money ? <Row label="Collected, verified" value={formatINR(d.money.net)} strong /> : null}
            </dl>
          </Panel>
        ) : null}

        {d?.pending ? (
          <Panel title="Unpaid" link={{ href: "/payments", label: "Payments" }}>
            {d.pending.items.length || d.money?.pendingVerify.length ? (
              <ul className="divide-y divide-line text-meta">
                {d.money?.pendingVerify.map((p) => (
                  <li key={`v${p.id}`}><Link href="/payments" className="flex items-center justify-between gap-3 py-2 hover:bg-raised"><span className="min-w-0 truncate"><span className="font-semibold text-ink">{p.guest_name}</span> <span className="text-ink-3">· {p.method.toUpperCase()} to verify</span></span><span className="tabular shrink-0 text-warn-700">{formatINR(p.amount_paise)}</span></Link></li>
                ))}
                {d.pending.items.map((b) => (
                  <li key={b.id}><Link href={`/bookings/${b.id}?action=pay`} className="flex items-center justify-between gap-3 py-2 hover:bg-raised"><span className="min-w-0 truncate"><span className="font-semibold text-ink">{b.guest_name}</span> <span className="text-ink-3">· Room {b.room_number}</span></span><span className="tabular shrink-0 font-semibold text-bad-700">{formatINR(b.balance)}</span></Link></li>
                ))}
              </ul>
            ) : <p className="py-2 text-meta text-ink-3">Every guest who has arrived has paid in full.</p>}
          </Panel>
        ) : null}

        {d ? (
          <Panel title="Recent activity" link={{ href: "/history?tab=activity", label: "History" }} className={!d.money && !d.pending ? "lg:col-span-3" : undefined}>
            {d.activity.length ? (
              <ul className="divide-y divide-line text-meta">
                {d.activity.slice(0, 7).map((a) => (
                  <li key={a.id} className="flex items-baseline gap-2 py-2">
                    <span className={cn("w-16 shrink-0 text-tiny font-semibold uppercase tracking-[0.06em]", KIND[kindOf(a.action)].cls)}>{KIND[kindOf(a.action)].label}</span>
                    <span className="min-w-0 flex-1 truncate text-ink-2">{a.booking_id && canSeeBookings ? <Link href={`/bookings/${a.booking_id}`} className="hover:underline">{a.detail}</Link> : a.detail}</span>
                    <span className="shrink-0 text-xs text-ink-3">{formatDateTime(a.at)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="py-2 text-meta text-ink-3">Nothing recorded yet.</p>}
          </Panel>
        ) : null}
      </div>

      {selectedRoom ? (
        <Dialog open onOpenChange={(v) => !v && setSelected(null)} title={`Room ${selectedRoom.number}`}>
          <RoomPanel room={selectedRoom} state={map.states.get(selectedRoom.id)!} today={map.today} onEdit={canEditRoom ? () => { window.location.href = "/rooms"; } : undefined} />
        </Dialog>
      ) : null}
      {checkingIn ? <QuickCheckIn b={checkingIn} onClose={() => setCheckingIn(null)} /> : null}
    </div>
  );
}

/** Guests who checked out today, counted from the activity log of today's bookings list. */
function useLeftToday(today: string | undefined) {
  const q = useApi<{ bookings: BookingListItem[] }>(today ? "/api/bookings?view=today" : null);
  return (q.data?.bookings ?? []).filter((b) => b.status === "checked_out" && b.check_out === today).length;
}

function Cell({ label, value, sub, tone, href }: { label: string; value: React.ReactNode; sub: string; tone?: "ok" | "bad" | "warn"; href?: string }) {
  const inner = (
    <>
      <p className="text-tiny font-semibold uppercase tracking-[0.08em] text-ink-3">{label}</p>
      <p className={cn("tabular mt-0.5 text-[1.375rem] font-semibold leading-7 tracking-[-0.01em]", tone === "ok" ? "text-ok-700" : tone === "bad" ? "text-bad-700" : tone === "warn" ? "text-warn-700" : "text-ink")}>{value}</p>
      <p className="truncate text-xs text-ink-3">{sub}</p>
    </>
  );
  return href ? <Link href={href} className="block min-w-0 px-3.5 py-2.5 transition-colors hover:bg-raised">{inner}</Link> : <div className="min-w-0 px-3.5 py-2.5">{inner}</div>;
}

function Panel({ title, link, children, className }: { title: string; link?: { href: string; label: string }; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 rounded-lg border border-line bg-surface px-4 pb-2 pt-3", className)} aria-label={title}>
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-meta font-semibold text-ink">{title}</h2>
        {link ? <Link href={link.href} className="inline-flex items-center text-xs font-semibold text-brand-700 hover:underline">{link.label}<ChevronRight className="h-3.5 w-3.5" /></Link> : null}
      </div>
      {children}
    </section>
  );
}

function Row({ label, value, strong, href }: { label: string; value: string; strong?: boolean; href?: string }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <dt className={cn(strong ? "font-semibold text-ink" : "text-ink-2")}>{href ? <Link href={href} className="hover:underline">{label}</Link> : label}</dt>
      <dd className={cn("tabular", strong ? "font-semibold text-ok-700" : "text-ink")}>{value}</dd>
    </div>
  );
}

type MoveRow = { b: BookingListItem; time: string; warn: string | null; action?: { label: string; href?: string; run?: () => void } };

function Movement({ id, title, icon: Icon, rows, done, empty, loading, showMoney }: { id?: string; title: string; icon: React.ComponentType<{ className?: string }>; rows: MoveRow[]; done: number; empty: string; loading: boolean; showMoney: boolean }) {
  return (
    <section id={id} className="scroll-mt-20 rounded-lg border border-line bg-surface" aria-label={title}>
      <div className="flex items-center justify-between px-4 pb-1 pt-3">
        <h2 className="flex items-center gap-2 text-meta font-semibold text-ink"><Icon className="h-4 w-4 text-ink-3" />{title}<span className="tabular text-ink-3">{rows.length + done}</span></h2>
        <span className="text-xs text-ink-3">{done ? `${done} done · ${rows.length} to go` : rows.length ? `${rows.length} to go` : ""}</span>
      </div>
      {loading ? <div className="p-4"><Skeleton className="h-16" /></div> : rows.length ? (
        <ul className="divide-y divide-line">
          {rows.map(({ b, time, warn, action }) => {
            const owed = owing(b);
            return (
              <li key={b.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-10 shrink-0 text-center font-display text-[1.375rem] leading-none text-ink">{b.room_number}</span>
                <div className="min-w-0 flex-1">
                  <Link href={`/bookings/${b.id}`} className="block truncate text-body font-semibold text-ink hover:underline">{b.guest_name}</Link>
                  <p className="truncate text-xs text-ink-3">
                    {time} · {b.adults + b.children} guest{b.adults + b.children === 1 ? "" : "s"} · {b.ac ? "AC" : "Non-AC"}
                    {showMoney ? <> · {owed ? <span className="font-semibold text-bad-700">{formatINR(owed)} due</span> : <span className="text-ok-700">Paid</span>}</> : null}
                  </p>
                  {warn ? <p className="text-xs font-semibold text-terra-700">{warn}</p> : null}
                </div>
                {action ? (action.href
                  ? <Link href={action.href} className="inline-flex h-10 shrink-0 items-center rounded-md bg-brand-600 px-3 text-meta font-semibold text-white hover:bg-brand-700 lg:h-8">{action.label}</Link>
                  : <button onClick={action.run} className="inline-flex h-10 shrink-0 items-center rounded-md bg-brand-600 px-3 text-meta font-semibold text-white hover:bg-brand-700 lg:h-8">{action.label}</button>) : null}
              </li>
            );
          })}
        </ul>
      ) : <p className="px-4 pb-3 text-meta text-ink-3">{done ? `All ${done} done.` : empty}</p>}
    </section>
  );
}

const STRIPE: Record<RoomStateKey, string> = {
  ready: "bg-ok-600", arriving: "bg-info-600", occupied: "bg-sand-600", due_out: "bg-warn-600",
  needs_cleaning: "bg-bad-600", cleaning: "bg-plum-600", inspection: "bg-plum-600", out_of_service: "bg-ink-3", needs_you: "bg-terra-600",
};

function RoomRack({ rooms, states, today, stays, loading, floorsConfirmed, showMoney, onOpen }: {
  rooms: RoomView[]; states: Map<number, RoomStateKey>; today: string; stays: Map<number, BookingListItem>; loading: boolean;
  floorsConfirmed: boolean | undefined; showMoney: boolean; onOpen: (id: number) => void;
}) {
  const floors = useMemo(() => [...new Set(rooms.map((r) => r.floor))].sort((a, b) => b - a), [rooms]);
  const [floor, setFloor] = useState<"all" | string>("all");
  const shown = floor === "all" ? floors : [Number(floor)];
  return (
    <section className="rounded-lg border border-line bg-surface" aria-labelledby="rack-h">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2 pt-3">
        <div>
          <h2 id="rack-h" className="text-meta font-semibold text-ink">Rooms</h2>
          {floorsConfirmed === false ? <p className="text-xs text-warn-700">Floors as entered on each room, not yet confirmed by the owner. <Link href="/settings" className="font-semibold underline-offset-2 hover:underline">Confirm</Link></p> : null}
        </div>
        {floors.length > 1 ? (
          <Segmented ariaLabel="Floor" value={floor} onChange={setFloor} options={[{ value: "all", label: "All" }, ...floors.map((f) => ({ value: String(f), label: f === 0 ? "Ground" : f === 1 ? "First" : `Floor ${f}` }))]} />
        ) : null}
      </div>
      {loading ? <div className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div> : (
        <div className="space-y-3 px-4 pb-4">
          {shown.map((f) => (
            <div key={f}>
              {shown.length > 1 ? <p className="mb-1.5 text-tiny font-semibold uppercase tracking-[0.08em] text-ink-3">{f === 0 ? "Ground floor" : f === 1 ? "First floor" : `Floor ${f}`}</p> : null}
              <ul className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2 lg:grid-cols-4">
                {rooms.filter((r) => r.floor === f).map((r) => {
                  const st = states.get(r.id)!;
                  const stay = stays.get(r.id);
                  const Icon = STATE_ICON[st];
                  const guest = r.occupant?.guest_name ?? null;
                  const owed = stay ? owing(stay) : 0;
                  const line2 = r.occupant
                    ? `${short(r.occupant.check_in)} → ${short(r.occupant.check_out)}`
                    : r.next_arrival ? `Next: ${r.next_arrival.guest_name}, ${short(r.next_arrival.check_in)}` : st === "out_of_service" ? (r.maintenance_note || "Out of service") : "No booking ahead";
                  return (
                    <li key={r.id}>
                      <button onClick={() => onOpen(r.id)} aria-label={`Room ${r.number}, ${ROOM_STATE[st].label}${guest ? `, ${guest}` : ""}`} className="group relative flex h-full w-full flex-col overflow-hidden rounded-md border border-line bg-canvas/40 py-2 pl-3.5 pr-2.5 text-left transition-colors hover:border-line-control hover:bg-surface">
                        <span className={cn("absolute inset-y-0 left-0 w-1", STRIPE[st])} aria-hidden />
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-display text-[1.5rem] leading-7 text-ink">{r.number}</span>
                          <span className={cn("inline-flex h-5 items-center gap-1 rounded-full px-2 text-tiny font-semibold", STATE_BADGE[st])}><Icon className="h-3 w-3" aria-hidden />{ROOM_STATE[st].short}</span>
                        </span>
                        <span className="mt-0.5 truncate text-meta font-semibold text-ink">{guest ?? (st === "ready" ? "Free" : st === "out_of_service" ? "Closed" : "Empty")}</span>
                        <span className="truncate text-xs text-ink-3">{line2}</span>
                        <span className="mt-1 flex items-center justify-between gap-2 text-xs">
                          <span className="text-ink-3">{r.cleaning_status === "ready" ? "Clean" : r.cleaning_status === "in_progress" ? "Cleaning now" : r.cleaning_status === "inspection" ? "To inspect" : "Needs cleaning"}</span>
                          {showMoney && stay ? <span className={cn("tabular font-semibold", owed ? "text-bad-700" : "text-ok-700")}>{owed ? `${formatINR(owed)} due` : "Paid"}</span> : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <p className="text-xs text-ink-3">Tap a room for its guest, money and cleaning. Keys 1 to 7 open a room.</p>
        </div>
      )}
    </section>
  );
}

/** Free rooms for the next 7 nights, so reception can answer "do you have a room on Saturday?" at a glance. */
function NextDays({ today, total }: { today: string; total: number }) {
  const to = today ? addDays(today, 7) : "";
  const q = useApi<{ bookings: BookingListItem[] }>(today ? `/api/bookings?view=calendar&from=${today}&to=${to}` : null);
  if (!today) return null;
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  return (
    <section className="rounded-lg border border-line bg-surface px-4 pb-3 pt-3" aria-label="Free rooms, next 7 nights">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-meta font-semibold text-ink">Free rooms, next 7 nights</h2>
        <Link href="/bookings?view=calendar" className="inline-flex items-center text-xs font-semibold text-brand-700 hover:underline">Calendar<ChevronRight className="h-3.5 w-3.5" /></Link>
      </div>
      {!q.data ? <Skeleton className="h-12" /> : (
        <ol className="grid grid-cols-7 gap-1.5">
          {days.map((day) => {
            const taken = new Set(q.data!.bookings.filter((b) => (b.status === "confirmed" || b.status === "checked_in") && b.check_in <= day && b.check_out > day).map((b) => b.room_id)).size;
            const free = Math.max(0, total - taken);
            return (
              <li key={day}>
                <Link href={`/bookings/new?from=${day}`} className={cn("flex flex-col items-center rounded-md border py-1.5 transition-colors hover:border-line-control", free === 0 ? "border-bad-200 bg-bad-50" : "border-line")} aria-label={`${formatDate(day, { weekday: "long", day: "numeric", month: "short" })}: ${free} of ${total} rooms free`}>
                  <span className="text-tiny uppercase tracking-[0.06em] text-ink-3">{formatDate(day, { weekday: "short" })} {formatDate(day, { day: "numeric" })}</span>
                  <span className={cn("tabular text-body font-semibold", free === 0 ? "text-bad-700" : "text-ink")}>{free}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

interface Detail { booking: { id: number; code: string; guest_name: string; status: string; version: number; room_number: string; room_status: string; room_cleaning: string; check_in: string }; summary: { paid: number; pending: number; balance: number } }

/** Check a guest in from Today, with the money and the room's cleaning in view first. */
function QuickCheckIn({ b, onClose }: { b: BookingListItem; onClose: () => void }) {
  const q = useApi<Detail>(`/api/bookings/${b.id}`);
  const canPay = useCan("payments", "create");
  const canSeeMoney = useCan("payments", "view");
  const online = useOnline();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const d = q.data;
  const notClean = d && d.booking.room_cleaning !== "ready";
  const closed = d && d.booking.room_status !== "active";

  const go = async () => {
    if (!d) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/bookings/${b.id}/checkin`, { method: "POST", body: { version: d.booking.version } });
      toast(`${b.guest_name} checked in to room ${b.room_number}`);
      refreshAll();
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      q.reload();
    } finally {
      setBusy(false);
    }
  };

  if (paying && d) return <PaymentDialog b={d.booking} balance={d.summary.balance} paid={d.summary.paid} pending={d.summary.pending} onClose={() => { setPaying(false); q.reload(); }} />;

  return (
    <Dialog
      open onOpenChange={(v) => !v && onClose()}
      title={`Check in ${b.guest_name}`}
      description={`Room ${b.room_number} · ${short(b.check_in)} to ${short(b.check_out)} · ${b.code}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Not now</Button>
          {canPay && d && d.summary.balance > 0 ? <Button variant="secondary" onClick={() => setPaying(true)} disabled={!online}>Record advance</Button> : null}
          <Button onClick={go} loading={busy} disabled={!d || !!notClean || !!closed || !online}>Check in</Button>
        </>
      }
    >
      {!d ? <Skeleton className="h-20" /> : (
        <div className="space-y-3 text-body">
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          {closed ? <Notice tone="bad">Room {b.room_number} is out of service. Move the booking to another room first.</Notice>
            : notClean ? <Notice tone="warn">Room {b.room_number} isn&apos;t marked clean yet. Mark it ready from the room first.</Notice>
            : <Notice tone="ok">Room {b.room_number} is clean and ready.</Notice>}
          {canSeeMoney ? (
            <dl className="divide-y divide-line text-meta">
              <Row label="Paid so far" value={formatINR(d.summary.paid)} />
              {d.summary.pending ? <Row label="Waiting for verification" value={formatINR(d.summary.pending)} /> : null}
              <div className="flex items-center justify-between py-1.5"><dt className="font-semibold text-ink">Balance</dt><dd className={cn("tabular font-semibold", d.summary.balance > 0 ? "text-bad-700" : "text-ok-700")}>{d.summary.balance > 0 ? formatINR(d.summary.balance) : "Paid"}</dd></div>
            </dl>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}

const KIND = {
  booking: { label: "Booking", cls: "text-info-700" },
  payment: { label: "Payment", cls: "text-ok-700" },
  cancel: { label: "Cancel", cls: "text-bad-700" },
  stay: { label: "Stay", cls: "text-brand-700" },
  room: { label: "Room", cls: "text-plum-700" },
  money: { label: "Money", cls: "text-warn-700" },
  staff: { label: "Staff", cls: "text-ink-3" },
} as const;

function kindOf(action: string): keyof typeof KIND {
  if (action === "booking.cancelled" || action === "booking.no_show" || action === "payment.voided") return "cancel";
  if (action === "booking.checked_in" || action === "booking.checked_out") return "stay";
  if (action.startsWith("booking.")) return "booking";
  if (action.startsWith("payment.")) return "payment";
  if (action.startsWith("room.")) return "room";
  if (action.startsWith("expense.") || action.startsWith("closing.")) return "money";
  return "staff";
}
