"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button, Card, PageHeader, Skeleton, ErrorNote, EmptyState, Segmented, cn } from "@/components/ui";
import { BookingRow, type BookingListItem } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { useCan } from "@/components/shell";
import { useApi } from "@/lib/client/api";
import { addDays, daysBetween, formatDate, todayIST } from "@/lib/time";
import type { RoomView } from "@/app/api/rooms/route";
import { useWide } from "@/components/room-map/use-rooms";

type View = "today" | "inhouse" | "upcoming" | "all" | "calendar";
const VIEWS: { value: View; label: string; empty: string }[] = [
  { value: "today", label: "Today", empty: "No arrivals or departures due today" },
  { value: "inhouse", label: "In house", empty: "No guests are checked in" },
  { value: "upcoming", label: "Upcoming", empty: "No future bookings" },
  { value: "all", label: "All open", empty: "No open bookings" },
  { value: "calendar", label: "Calendar", empty: "" },
];

function BookingsInner() {
  const params = useSearchParams();
  const router = useRouter();
  const canCreate = useCan("bookings", "create");
  // Desktop opens on the calendar, phones on today's list; a chosen view in the address always wins
  const wide = useWide();
  const view = (VIEWS.find((v) => v.value === params.get("view"))?.value ?? (wide ? "calendar" : "today")) as View;

  return (
    <div className="animate-rise">
      <PageHeader
        title="Bookings"
        subtitle="Open bookings. Closed and cancelled ones are in History."
        actions={
          canCreate ? (
            <Link href="/bookings/new" className="inline-flex h-11 lg:hidden items-center gap-2 rounded-md bg-brand-600 px-4 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_1px_2px_rgba(13,52,41,0.3)] transition-colors hover:bg-brand-700">
              <Plus className="h-4 w-4" /> New booking
            </Link>
          ) : null
        }
      />
      <div className="mb-4 overflow-x-auto">
        <Segmented ariaLabel="Which bookings" className="min-w-full sm:min-w-0" value={view} onChange={(v) => router.replace(`/bookings?view=${v}`, { scroll: false })} options={VIEWS.map(({ value, label }) => ({ value, label }))} />
      </div>
      {view === "calendar" ? <BookingCalendar canCreate={canCreate} /> : <BookingList view={view} canCreate={canCreate} />}
    </div>
  );
}

function BookingList({ view, canCreate }: { view: View; canCreate: boolean }) {
  const q = useApi<{ bookings: BookingListItem[] }>(`/api/bookings?view=${view}`);
  const list = q.data?.bookings;
  return (
    <>
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !q.data ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      <Card>
        {!list ? (
          <div className="space-y-3 p-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : list.length ? (
          <ul className="divide-y divide-line">{list.map((b) => <BookingRow key={b.id} b={b} />)}</ul>
        ) : (
          <EmptyState
            icon={<CalendarDays className="h-5 w-5" />}
            title={VIEWS.find((v) => v.value === view)!.empty}
            action={canCreate ? <Link href="/bookings/new" className="text-sm font-semibold text-brand-700 hover:text-brand-800 hover:underline underline-offset-4">Create a booking</Link> : undefined}
          />
        )}
      </Card>
    </>
  );
}

const DAYS = 14;
const BAR: Record<string, string> = {
  confirmed: "bg-terra-50 text-terra-700 border-terra-100 border-l-terra-500",
  checked_in: "bg-brand-100 text-brand-800 border-brand-200 border-l-brand-600",
  checked_out: "bg-sunken text-ink-3 border-line border-l-line-2",
};

/** Rooms down the side, days across. Tap a booking to open it, or an empty day to book it. */
function BookingCalendar({ canCreate }: { canCreate: boolean }) {
  const today = todayIST();
  const [from, setFrom] = useState(addDays(today, -1));
  const to = addDays(from, DAYS);
  const rooms = useApi<{ rooms: RoomView[] }>("/api/rooms");
  const q = useApi<{ bookings: BookingListItem[] }>(`/api/bookings?view=calendar&from=${from}&to=${to}`);
  const days = Array.from({ length: DAYS }, (_, i) => addDays(from, i));
  const cols = `repeat(${DAYS}, minmax(46px, 1fr))`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-display text-[1.375rem] leading-7 text-ink">
          {formatDate(from, { day: "numeric", month: "short" })} to {formatDate(addDays(to, -1), { day: "numeric", month: "short", year: "numeric" })}
        </p>
        <div className="flex gap-2">
          <Button size="icon" variant="secondary" onClick={() => setFrom(addDays(from, -7))} aria-label="Earlier"><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="secondary" onClick={() => setFrom(addDays(today, -1))}>Today</Button>
          <Button size="icon" variant="secondary" onClick={() => setFrom(addDays(from, 7))} aria-label="Later"><ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !q.data ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      <Card className="overflow-x-auto">
        {!rooms.data || !q.data ? (
          <div className="space-y-3 p-4">{Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : (
          <div className="min-w-[760px]">
            <div className="flex border-b border-line">
              <div className="sticky left-0 z-20 w-14 shrink-0 border-r border-line bg-surface" />
              <div className="grid flex-1" style={{ gridTemplateColumns: cols }}>
                {days.map((d) => (
                  <div key={d} aria-current={d === today ? "date" : undefined} className={cn("px-1 py-2 text-center text-tiny uppercase leading-tight tracking-[0.06em]", d === today ? "text-terra-700" : "text-ink-3")}>
                    {formatDate(d, { weekday: "short" })}
                    <span className={cn("mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-sm normal-case tracking-normal tabular", d === today ? "bg-terra-500 font-semibold text-white" : "text-ink")}>{formatDate(d, { day: "numeric" })}</span>
                  </div>
                ))}
              </div>
            </div>
            {rooms.data.rooms.map((r) => {
              const mine = q.data!.bookings.filter((b) => b.room_id === r.id);
              return (
                <div key={r.id} className="flex border-b border-line last:border-0">
                  <div className="sticky left-0 z-20 flex w-14 shrink-0 flex-col justify-center border-r border-line bg-surface px-2">
                    <span className="font-display text-[1.375rem] leading-none text-ink">{r.number}</span>
                    {r.status === "maintenance" ? <span className="text-tiny font-normal text-bad-700">Maint.</span> : null}
                  </div>
                  <div className="grid h-14 flex-1" style={{ gridTemplateColumns: cols }}>
                    {days.map((d, i) =>
                      canCreate && d >= today && r.status === "active" ? (
                        <Link key={d} href={`/bookings/new?from=${d}&room=${r.id}`} aria-label={`Book room ${r.number} from ${formatDate(d)}`} className={cn("border-l border-line transition-colors hover:bg-brand-50", d === today && "bg-terra-50/50")} style={{ gridColumn: i + 1, gridRow: 1 }} />
                      ) : (
                        <div key={d} className={cn("border-l border-line", d < today && "bg-canvas/60")} style={{ gridColumn: i + 1, gridRow: 1 }} />
                      ),
                    )}
                    {mine.map((b) => {
                      const start = Math.max(0, daysBetween(from, b.check_in));
                      const end = Math.min(DAYS, daysBetween(from, b.check_out));
                      if (end <= start) return null;
                      return (
                        <Link
                          key={b.id}
                          href={`/bookings/${b.id}`}
                          title={`${b.guest_name} · ${b.code}`}
                          className={cn("z-10 m-1.5 flex min-w-0 items-center truncate rounded-md border border-l-[3px] px-2 text-xs font-medium transition-shadow hover:shadow-[0_2px_6px_rgba(36,41,35,0.12)]", BAR[b.status])}
                          style={{ gridColumn: `${start + 1} / ${end + 1}`, gridRow: 1 }}
                        >
                          <span className="truncate">{b.guest_name}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
      <div className="flex flex-wrap gap-4 text-xs text-ink-3">
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-l-[3px] border-terra-100 border-l-terra-500 bg-terra-50" />Booked</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-l-[3px] border-brand-200 border-l-brand-600 bg-brand-100" />Checked in</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-l-[3px] border-line border-l-line-2 bg-sunken" />Checked out</span>
        {canCreate ? <span>Tap an empty day to book it.</span> : null}
      </div>
    </div>
  );
}

export default function BookingsPage() {
  return (
    <Suspense>
      <BookingsInner />
    </Suspense>
  );
}
