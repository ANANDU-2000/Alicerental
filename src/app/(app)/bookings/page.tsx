"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, CalendarDays } from "lucide-react";
import { Card, PageHeader, Skeleton, ErrorNote, EmptyState, Segmented } from "@/components/ui";
import { BookingRow, type BookingListItem } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { useApi } from "@/lib/client/api";

type View = "today" | "inhouse" | "upcoming" | "all";
const VIEWS: { value: View; label: string; empty: string }[] = [
  { value: "today", label: "Today", empty: "No arrivals or departures due today" },
  { value: "inhouse", label: "In house", empty: "No guests are checked in" },
  { value: "upcoming", label: "Upcoming", empty: "No future bookings" },
  { value: "all", label: "All open", empty: "No open bookings" },
];

function BookingsInner() {
  const params = useSearchParams();
  const router = useRouter();
  const view = (VIEWS.find((v) => v.value === params.get("view"))?.value ?? "today") as View;
  const q = useApi<{ bookings: BookingListItem[] }>(`/api/bookings?view=${view}`);
  const list = q.data?.bookings;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Bookings"
        subtitle="Open bookings. Closed and cancelled ones are in History."
        actions={
          <Link href="/bookings/new" className="inline-flex h-11 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
            <Plus className="h-4 w-4" /> New booking
          </Link>
        }
      />
      <div className="mb-4 overflow-x-auto">
        <Segmented ariaLabel="Which bookings" className="min-w-full sm:min-w-0" value={view} onChange={(v) => router.replace(`/bookings?view=${v}`, { scroll: false })} options={VIEWS.map(({ value, label }) => ({ value, label }))} />
      </div>
      <CachedNote show={q.fromCache} at={q.cachedAt} />
      {q.error && !q.data ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      <Card>
        {!list ? (
          <div className="space-y-3 p-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : list.length ? (
          <ul className="divide-y divide-line">{list.map((b) => <BookingRow key={b.id} b={b} />)}</ul>
        ) : (
          <EmptyState icon={<CalendarDays className="h-5 w-5" />} title={VIEWS.find((v) => v.value === view)!.empty} action={<Link href="/bookings/new" className="text-sm font-medium text-brand-700 hover:underline">Create a booking</Link>} />
        )}
      </Card>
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
