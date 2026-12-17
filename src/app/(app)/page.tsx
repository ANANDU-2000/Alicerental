"use client";

import Link from "next/link";
import { Plus, LogIn, LogOut, CalendarClock, Activity, Wallet, Receipt, BedDouble, Sparkles, IndianRupee, Phone, Clock } from "lucide-react";
import { Card, CardHeader, Stat, Skeleton, ErrorNote, EmptyState, PageHeader, Badge, cn } from "@/components/ui";
import { BookingRow, PayBadge, dueOf, type BookingListItem, CLEAN_LABEL } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { useCan } from "@/components/shell";
import { useApi } from "@/lib/client/api";
import { formatINR } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/time";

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

const STATE_STYLE: Record<string, string> = {
  available: "border-ok-700/25 bg-ok-50 text-ok-700",
  reserved: "border-info-700/25 bg-info-50 text-info-700",
  occupied: "border-brand-600/30 bg-brand-50 text-brand-700",
  maintenance: "border-warn-700/25 bg-warn-50 text-warn-700",
};
const STATE_LABEL: Record<string, string> = { available: "Available", reserved: "Reserved", occupied: "Occupied", maintenance: "Maintenance" };

export default function DashboardPage() {
  const q = useApi<Dashboard>("/api/dashboard");
  const d = q.data;
  const canBook = useCan("bookings", "create");
  const canExpense = useCan("expenses", "create");
  const canPay = useCan("payments", "create");

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Today at Alico Haven"
        subtitle={d ? formatDate(d.today, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "\u00a0"}
        actions={
          canBook ? (
            <Link href="/bookings/new" className="inline-flex h-11 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
              <Plus className="h-4 w-4" /> New booking
            </Link>
          ) : null
        }
      />
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}

      {/* Shortcuts */}
      <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {canPay ? <Shortcut href="/payments?record=1" icon={<IndianRupee className="h-4 w-4" />} label="Record payment" /> : null}
        {canExpense ? <Shortcut href="/expenses?new=1" icon={<Receipt className="h-4 w-4" />} label="Add expense" /> : null}
        <Shortcut href="/rooms" icon={<BedDouble className="h-4 w-4" />} label="View rooms" />
        <Shortcut href="/bookings?view=calendar" icon={<CalendarClock className="h-4 w-4" />} label="Booking calendar" />
      </div>

      {!d ? (
        q.error ? null : <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[84px] rounded-[14px]" />)}</div>
      ) : (
        <div className="space-y-5">
          {/* Rooms */}
          <Card>
            <CardHeader
              title="Rooms right now"
              subtitle={`${d.rooms.available} available · ${d.rooms.reserved} reserved · ${d.rooms.occupied} occupied${d.rooms.maintenance ? ` · ${d.rooms.maintenance} maintenance` : ""}`}
              action={<Link href="/rooms" className="text-sm font-medium text-brand-700 hover:underline">Rooms</Link>}
            />
            <div className="grid grid-cols-4 gap-2 border-t border-line p-4 sm:grid-cols-7 sm:px-5">
              {d.rooms.list.map((r) => (
                <Link key={r.id} href="/rooms" className={cn("relative flex flex-col items-center justify-center rounded-xl border px-1 py-2.5 text-center", STATE_STYLE[r.state])} title={`${STATE_LABEL[r.state]} · ${CLEAN_LABEL[r.cleaning_status]}`}>
                  <span className="text-base font-semibold leading-none">{r.number}</span>
                  <span className="mt-1 text-[10.5px] font-medium leading-none">{STATE_LABEL[r.state]}</span>
                  {r.cleaning_status !== "ready" ? <span className="mt-1 text-[10px] leading-none text-warn-700">{r.cleaning_status === "in_progress" ? "Cleaning" : "To clean"}</span> : null}
                </Link>
              ))}
            </div>
            {d.rooms.needsCleaning ? (
              <p className="flex items-center gap-2 border-t border-line px-4 py-2.5 text-sm text-warn-700 sm:px-5">
                <Sparkles className="h-4 w-4" /> {d.rooms.needsCleaning} {d.rooms.needsCleaning === 1 ? "room needs" : "rooms need"} cleaning · {d.rooms.readyForGuests} ready for guests
              </p>
            ) : null}
          </Card>

          {/* Money */}
          {d.money ? (
            <section aria-label="Money today" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <Stat label="Collected today" value={formatINR(d.money.net)} sub={`${d.money.count} payment${d.money.count === 1 ? "" : "s"}${d.money.refunded ? ` · ${formatINR(d.money.refunded)} refunded` : ""}`} tone="ok" />
              <Stat label="Cash" value={formatINR(d.money.byMethod.cash)} />
              <Stat label="UPI" value={formatINR(d.money.byMethod.upi)} />
              <Stat label="Bank transfer" value={formatINR(d.money.byMethod.bank + d.money.byMethod.other)} sub={d.money.byMethod.other ? `incl. ${formatINR(d.money.byMethod.other)} other` : undefined} />
              <Stat label="Pending payments" value={formatINR(d.pending?.total ?? 0)} sub={d.pending?.count ? `${d.pending.count} ${d.pending.count === 1 ? "guest owes" : "guests owe"}` : "All settled"} tone={d.pending && d.pending.total > 0 ? "bad" : undefined} />
              <Stat label="Expenses today" value={d.expenses ? formatINR(d.expenses.total) : "—"} sub={d.expenses ? `${d.expenses.count} entr${d.expenses.count === 1 ? "y" : "ies"}` : undefined} />
            </section>
          ) : null}
          {d.money?.pendingVerify.length ? (
            <Link href="/payments" className="flex items-center justify-between gap-3 rounded-[14px] border border-info-700/20 bg-info-50 px-4 py-3 text-sm text-info-700">
              <span><strong>{d.money.pendingVerify.length}</strong> UPI/bank payment{d.money.pendingVerify.length === 1 ? "" : "s"} waiting for you to check they arrived ({formatINR(d.money.pendingVerify.reduce((s, p) => s + p.amount_paise, 0))})</span>
              <span className="font-medium">Verify</span>
            </Link>
          ) : null}

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title={`Arrivals today (${d.arrivals.length})`} subtitle="Confirmed guests due to check in" />
              {d.arrivals.length ? (
                <ul className="divide-y divide-line border-t border-line">
                  {d.arrivals.map((b) => (
                    <li key={b.id}>
                      <Link href={`/bookings/${b.id}`} className="block px-4 py-3 hover:bg-canvas sm:px-5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate font-medium">{b.guest_name}</p>
                            <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-ink-3">
                              <span>Room {b.room_number} · {b.ac ? "AC" : "Non-AC"}</span>
                              <span>{b.adults + b.children} guest{b.adults + b.children === 1 ? "" : "s"}</span>
                              {b.arrival_time ? <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{b.arrival_time}</span> : null}
                              {b.guest_phone ? <span className="inline-flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{b.guest_phone}</span> : null}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <Badge tone="info">Check in</Badge>
                            <PayBadge due={dueOf(b)} paid={b.paid_paise} pending={b.pending_paise} />
                          </div>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={<LogIn className="h-5 w-5" />} title="No arrivals left today" />
              )}
            </Card>
            <Card>
              <CardHeader title={`Departures today (${d.departures.length})`} subtitle="Checked-in guests due to leave" />
              {d.departures.length ? (
                <ul className="divide-y divide-line border-t border-line">
                  {d.departures.map((b) => {
                    const bal = dueOf(b) - b.paid_paise;
                    return (
                      <li key={b.id}>
                        <Link href={`/bookings/${b.id}`} className="block px-4 py-3 hover:bg-canvas sm:px-5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate font-medium">{b.guest_name}</p>
                              <p className="mt-0.5 text-sm text-ink-3">Room {b.room_number} · out by {b.check_out_time}</p>
                              <p className="tabular mt-0.5 text-sm text-ink-3">Total {formatINR(dueOf(b))} · Paid {formatINR(b.paid_paise)}</p>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1">
                              <Badge tone="brand">Check out</Badge>
                              {bal > 0 ? <span className="tabular text-sm font-semibold text-bad-700">{formatINR(bal)} due</span> : <Badge tone="ok">Paid</Badge>}
                            </div>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <EmptyState icon={<LogOut className="h-5 w-5" />} title="No departures due" />
              )}
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-5">
            <div className="space-y-5 lg:col-span-3">
              <Card>
                <CardHeader title={`In house (${d.inHouse.length})`} subtitle="Guests checked in now" />
                {d.inHouse.length ? <ul className="divide-y divide-line border-t border-line">{d.inHouse.map((b) => <BookingRow key={b.id} b={b} />)}</ul> : <EmptyState title="No guests checked in" />}
              </Card>
              <Card>
                <CardHeader title="Upcoming arrivals" subtitle="Next 7 days" action={<Link href="/bookings?view=upcoming" className="text-sm font-medium text-brand-700 hover:underline">All</Link>} />
                {d.upcoming.length ? <ul className="divide-y divide-line border-t border-line">{d.upcoming.map((b) => <BookingRow key={b.id} b={b} />)}</ul> : <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="Nothing booked this week" />}
              </Card>
            </div>
            <div className="space-y-5 lg:col-span-2">
              {d.pending ? (
                <Card>
                  <CardHeader title="Pending payments" subtitle="Arrived or left with money owed" />
                  {d.pending.items.length ? (
                    <ul className="divide-y divide-line border-t border-line">
                      {d.pending.items.map((p) => (
                        <li key={p.id}>
                          <Link href={`/bookings/${p.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-canvas sm:px-5">
                            <span className="min-w-0">
                              <span className="block truncate font-medium">{p.guest_name}</span>
                              <span className="block text-sm text-ink-3">Room {p.room_number} · {p.code}</span>
                            </span>
                            <span className="tabular shrink-0 font-semibold text-bad-700">{formatINR(p.balance)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <EmptyState icon={<Wallet className="h-5 w-5" />} title="No money pending" />
                  )}
                </Card>
              ) : null}
              {d.activity.length ? (
                <Card>
                  <CardHeader title="Recent activity" action={<Link href="/history?tab=activity" className="text-sm font-medium text-brand-700 hover:underline">All</Link>} />
                  <ol className="space-y-3 border-t border-line px-4 py-4 sm:px-5">
                    {d.activity.map((a) => (
                      <li key={a.id} className="text-sm">
                        {a.booking_id ? <Link href={`/bookings/${a.booking_id}`} className="text-ink hover:underline">{a.detail}</Link> : <span className="text-ink">{a.detail}</span>}
                        <span className="mt-0.5 block text-xs text-ink-3">{formatDateTime(a.at)}{a.user_name ? ` · ${a.user_name}${a.staff_id ? ` (${a.staff_id})` : ""}` : ""}</span>
                      </li>
                    ))}
                  </ol>
                </Card>
              ) : (
                <Card><EmptyState icon={<Activity className="h-5 w-5" />} title="No recent activity to show" /></Card>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Shortcut({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <Link href={href} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-line-2 bg-surface px-3 text-sm font-medium text-ink shadow-sm hover:bg-canvas">
      {icon} {label}
    </Link>
  );
}
