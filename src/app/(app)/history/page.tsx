"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Card, PageHeader, Input, Field, Select, Skeleton, ErrorNote, EmptyState, Button } from "@/components/ui";
import { BookingRow, type BookingListItem } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { useApi } from "@/lib/client/api";

export default function HistoryPage() {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const params = new URLSearchParams();
  if (debounced) params.set("q", debounced);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (status) params.set("status", status);
  const res = useApi<{ bookings: BookingListItem[] }>(`/api/history?${params.toString()}`);
  const list = res.data?.bookings;
  const filtered = !!(debounced || from || to || status);

  return (
    <div className="animate-fade-in">
      <PageHeader title="History" subtitle="Every booking, including checked-out and cancelled ones." />
      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr]">
          <Field label="Search" htmlFor="hq">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
              <Input id="hq" type="search" className="pl-9" placeholder="Guest, phone, room or booking ID" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
            </div>
          </Field>
          <Field label="Stay from" htmlFor="hf"><Input id="hf" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Stay to" htmlFor="ht"><Input id="ht" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label="Status" htmlFor="hs">
            <Select id="hs" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Any</option>
              <option value="confirmed">Confirmed</option>
              <option value="checked_in">Checked in</option>
              <option value="checked_out">Checked out</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </Field>
        </div>
        {filtered ? (
          <Button variant="ghost" size="sm" className="mt-3" onClick={() => { setQ(""); setFrom(""); setTo(""); setStatus(""); }}>Clear filters</Button>
        ) : null}
      </Card>
      <CachedNote show={res.fromCache} at={res.cachedAt} />
      {res.error && !list ? <ErrorNote onRetry={res.reload}>{res.error}</ErrorNote> : null}
      <Card>
        {!list ? (
          <div className="space-y-3 p-4">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : list.length ? (
          <>
            <p className="border-b border-line px-4 py-2.5 text-xs text-ink-3 sm:px-5">{list.length === 300 ? "Showing the latest 300 matches. Narrow the search to see older ones." : `${list.length} booking${list.length === 1 ? "" : "s"}`}</p>
            <ul className="divide-y divide-line">{list.map((b) => <BookingRow key={b.id} b={b} />)}</ul>
          </>
        ) : (
          <EmptyState icon={<Search className="h-5 w-5" />} title={filtered ? "No bookings match" : "No bookings yet"}>{filtered ? "Try a shorter name, the last digits of the phone number, or a wider date range." : undefined}</EmptyState>
        )}
      </Card>
    </div>
  );
}
