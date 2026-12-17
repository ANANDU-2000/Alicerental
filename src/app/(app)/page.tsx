"use client";

import Link from "next/link";
import { Plus, LogIn, LogOut, CalendarClock, Activity, Wallet } from "lucide-react";
import { Card, CardHeader, Stat, Skeleton, ErrorNote, EmptyState, PageHeader } from "@/components/ui";
import { BookingRow, type BookingListItem } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { useApi } from "@/lib/client/api";
import { formatINR } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/time";

interface Dashboard {
  today: string;
  rooms: { total: number; occupied: number; maintenance: number; available: number };
  income: { collected: number; refunded: number; net: number; count: number };
  arrivals: BookingListItem[];
  departures: BookingListItem[];
  inHouse: BookingListItem[];
  upcoming: BookingListItem[];
  pending: { total: number; count: number; items: { id: number; code: string; guest_name: string; room_number: string; status: string; balance: number }[] };
  expectedFromUpcoming: number;
  activity: { id: number; at: string; detail: string; booking_id: number | null; user_name: string | null }[];
}

export default function DashboardPage() {
  const q = useApi<Dashboard>("/api/dashboard");
  const d = q.data;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Today"
        subtitle={d ? formatDate(d.today, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "\u00a0"}
        actions={
          <Link href="/bookings/new" className="inline-flex h-11 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
            <Plus className="h-4 w-4" /> New booking
          </Link>
        }
      />
      <CachedNote show={q.fromCache} at={q.cachedAt} />
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}

      {!d ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[84px] rounded-[14px]" />)}
        </div>
      ) : (
        <>
          <section aria-label="Summary" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label="Available rooms" value={`${d.rooms.available} of ${d.rooms.total}`} sub={d.rooms.maintenance ? `${d.rooms.maintenance} under maintenance` : "Ready to book"} />
            <Stat label="Occupied" value={d.rooms.occupied} sub="Guests checked in" />
            <Stat label="Arrivals today" value={d.arrivals.length} sub={d.arrivals.length ? "Waiting to check in" : "None due"} />
            <Stat label="Departures today" value={d.departures.length} sub={d.departures.length ? "Due to check out" : "None due"} />
            <Stat label="Collected today" value={formatINR(d.income.net)} sub={`${d.income.count} payment${d.income.count === 1 ? "" : "s"}${d.income.refunded ? ` · ${formatINR(d.income.refunded)} refunded` : ""}`} tone="ok" />
            <Stat label="Pending payments" value={formatINR(d.pending.total)} sub={d.pending.count ? `${d.pending.count} guest${d.pending.count === 1 ? "" : "s"} owe money` : "All settled"} tone={d.pending.total > 0 ? "bad" : undefined} />
          </section>

          <div className="mt-5 grid gap-5 lg:grid-cols-5">
            <div className="space-y-5 lg:col-span-3">
              <Card>
                <CardHeader title="Arrivals today" subtitle="Confirmed guests due to check in" />
                {d.arrivals.length ? (
                  <ul className="divide-y divide-line border-t border-line">{d.arrivals.map((b) => <BookingRow key={b.id} b={b} />)}</ul>
                ) : (
                  <EmptyState icon={<LogIn className="h-5 w-5" />} title="No arrivals left today" />
                )}
              </Card>
              <Card>
                <CardHeader title="Departures today" subtitle="Checked-in guests due to leave" />
                {d.departures.length ? (
                  <ul className="divide-y divide-line border-t border-line">{d.departures.map((b) => <BookingRow key={b.id} b={b} />)}</ul>
                ) : (
                  <EmptyState icon={<LogOut className="h-5 w-5" />} title="No departures due" />
                )}
              </Card>
              <Card>
                <CardHeader title="In house" subtitle={`${d.inHouse.length} guest${d.inHouse.length === 1 ? "" : "s"} checked in`} action={<Link href="/rooms" className="text-sm font-medium text-brand-700 hover:underline">Rooms</Link>} />
                {d.inHouse.length ? (
                  <ul className="divide-y divide-line border-t border-line">{d.inHouse.map((b) => <BookingRow key={b.id} b={b} />)}</ul>
                ) : (
                  <EmptyState title="No guests checked in" />
                )}
              </Card>
            </div>

            <div className="space-y-5 lg:col-span-2">
              <Card>
                <CardHeader title="Upcoming arrivals" subtitle="Next 7 days" action={<Link href="/bookings?view=upcoming" className="text-sm font-medium text-brand-700 hover:underline">All</Link>} />
                {d.upcoming.length ? (
                  <ul className="divide-y divide-line border-t border-line">{d.upcoming.map((b) => <BookingRow key={b.id} b={b} />)}</ul>
                ) : (
                  <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="Nothing booked this week" />
                )}
              </Card>
              <Card>
                <CardHeader title="Pending payments" subtitle="Guests who arrived or left with money owed" action={<Link href="/payments" className="text-sm font-medium text-brand-700 hover:underline">Payments</Link>} />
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
              <Card>
                <CardHeader title="Recent activity" />
                {d.activity.length ? (
                  <ol className="space-y-3 border-t border-line px-4 py-4 sm:px-5">
                    {d.activity.map((a) => (
                      <li key={a.id} className="text-sm">
                        {a.booking_id ? (
                          <Link href={`/bookings/${a.booking_id}`} className="text-ink hover:underline">{a.detail}</Link>
                        ) : (
                          <span className="text-ink">{a.detail}</span>
                        )}
                        <span className="mt-0.5 block text-xs text-ink-3">{formatDateTime(a.at)}{a.user_name ? ` · ${a.user_name}` : ""}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <EmptyState icon={<Activity className="h-5 w-5" />} title="No activity yet" />
                )}
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
