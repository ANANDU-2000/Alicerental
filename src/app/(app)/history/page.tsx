"use client";

import Link from "next/link";
import { Fragment, Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search, ChevronDown, ScrollText } from "lucide-react";
import { Card, PageHeader, Input, Field, Select, Skeleton, ErrorNote, EmptyState, Button, Segmented, cn } from "@/components/ui";
import { BookingRow, type BookingListItem } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { useCan } from "@/components/shell";
import { useApi } from "@/lib/client/api";
import { dateIST, formatDate, formatDateTime, todayIST } from "@/lib/time";
import type { RoomView } from "@/app/api/rooms/route";

function useDebounced(v: string) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v.trim()), 300);
    return () => clearTimeout(t);
  }, [v]);
  return d;
}

function HistoryInner() {
  const params = useSearchParams();
  const router = useRouter();
  const canAudit = useCan("history", "view");
  const tab = params.get("tab") === "activity" && canAudit ? "activity" : "bookings";
  return (
    <div className="animate-rise">
      <PageHeader title="History" subtitle="Every booking, and a log of every change made by staff." />
      {canAudit ? (
        <div className="mb-4">
          <Segmented ariaLabel="History view" value={tab} onChange={(t) => router.replace(`/history${t === "activity" ? "?tab=activity" : ""}`, { scroll: false })} options={[{ value: "bookings", label: "Bookings" }, { value: "activity", label: "Activity log" }]} />
        </div>
      ) : null}
      {tab === "activity" ? <ActivityLog /> : <BookingHistory canAudit={canAudit} />}
    </div>
  );
}

function BookingHistory({ canAudit }: { canAudit: boolean }) {
  const [q, setQ] = useState("");
  const debounced = useDebounced(q);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [room, setRoom] = useState("");
  const [pay, setPay] = useState("");
  const [staff, setStaff] = useState("");
  const [more, setMore] = useState(false);
  const rooms = useApi<{ rooms: RoomView[] }>("/api/rooms");
  const users = useApi<{ users: { id: number; name: string; staff_id: string | null }[] }>(canAudit && more ? "/api/audit?q=__none__" : null);

  const params = new URLSearchParams();
  if (debounced) params.set("q", debounced);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (status) params.set("status", status);
  if (room) params.set("room", room);
  if (pay) params.set("pay", pay);
  if (staff) params.set("staff", staff);
  const res = useApi<{ bookings: BookingListItem[] }>(`/api/history?${params.toString()}`);
  const list = res.data?.bookings;
  const filtered = !!(debounced || from || to || status || room || pay || staff);

  return (
    <>
      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr]">
          <Field label="Search" htmlFor="hq">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
              <Input id="hq" type="search" className="pl-9" placeholder="Guest, phone, booking ID, bill or receipt no." value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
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
              <option value="cancelled">Cancelled or no-show</option>
            </Select>
          </Field>
        </div>
        <button type="button" onClick={() => setMore((m) => !m)} className="mt-3 flex items-center gap-1 text-sm font-medium text-brand-700" aria-expanded={more}>
          <ChevronDown className={cn("h-4 w-4 transition-transform", more && "rotate-180")} /> More filters
        </button>
        {more ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field label="Room" htmlFor="hr">
              <Select id="hr" value={room} onChange={(e) => setRoom(e.target.value)}>
                <option value="">Any room</option>
                {rooms.data?.rooms.map((r) => <option key={r.id} value={r.id}>Room {r.number}</option>)}
              </Select>
            </Field>
            <Field label="Payment" htmlFor="hp">
              <Select id="hp" value={pay} onChange={(e) => setPay(e.target.value)}>
                <option value="">Any</option>
                <option value="due">Balance owed</option>
                <option value="paid">Fully paid</option>
                <option value="refund">Refund owed</option>
              </Select>
            </Field>
            {canAudit ? (
              <Field label="Booked by" htmlFor="hb">
                <Select id="hb" value={staff} onChange={(e) => setStaff(e.target.value)}>
                  <option value="">Anyone</option>
                  {users.data?.users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.staff_id ? ` (${u.staff_id})` : ""}</option>)}
                </Select>
              </Field>
            ) : null}
          </div>
        ) : null}
        {filtered ? (
          <Button variant="ghost" size="sm" className="mt-3" onClick={() => { setQ(""); setFrom(""); setTo(""); setStatus(""); setRoom(""); setPay(""); setStaff(""); }}>Clear filters</Button>
        ) : null}
      </Card>
      <CachedNote show={res.fromCache} at={res.cachedAt} updating={res.updating} />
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
    </>
  );
}

interface AuditItem { id: number; at: string; user_id: number | null; staff_id: string | null; user_name: string | null; action: string; entity: string; entity_id: string | null; booking_id: number | null; detail: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }

const ENTITIES: { value: string; label: string }[] = [
  { value: "", label: "Everything" },
  { value: "booking", label: "Bookings" },
  { value: "payment", label: "Payments" },
  { value: "bill", label: "Bills" },
  { value: "room", label: "Rooms" },
  { value: "expense", label: "Expenses" },
  { value: "day", label: "Daily closing" },
  { value: "user", label: "Staff" },
  { value: "settings", label: "Settings" },
];

function ActivityLog() {
  const [q, setQ] = useState("");
  const debounced = useDebounced(q);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [entity, setEntity] = useState("");
  const [user, setUser] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const params = new URLSearchParams();
  if (debounced) params.set("q", debounced);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (entity) params.set("entity", entity);
  if (user) params.set("user", user);
  const res = useApi<{ items: AuditItem[]; users: { id: number; name: string; staff_id: string | null }[] }>(`/api/audit?${params.toString()}`);
  const items = res.data?.items;

  return (
    <>
      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Search" htmlFor="aq" className="lg:col-span-2">
            <Input id="aq" type="search" placeholder="Guest, room, amount, receipt…" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
          </Field>
          <Field label="What" htmlFor="ae">
            <Select id="ae" value={entity} onChange={(e) => setEntity(e.target.value)}>
              {ENTITIES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </Select>
          </Field>
          <Field label="Staff" htmlFor="au">
            <Select id="au" value={user} onChange={(e) => setUser(e.target.value)}>
              <option value="">Anyone</option>
              {res.data?.users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.staff_id ? ` (${u.staff_id})` : ""}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="From" htmlFor="af"><Input id="af" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="To" htmlFor="at"><Input id="at" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          </div>
        </div>
      </Card>
      {res.error && !items ? <ErrorNote onRetry={res.reload}>{res.error}</ErrorNote> : null}
      <Card>
        {!items ? (
          <div className="space-y-3 p-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : items.length ? (
          <>
            <p className="border-b border-line px-4 py-2.5 text-xs text-ink-3 sm:px-5">{items.length === 300 ? "Showing the latest 300 entries. Narrow the filters to see older ones." : `${items.length} entr${items.length === 1 ? "y" : "ies"}`} · The log can't be edited or deleted.</p>
            <ul className="divide-y divide-line">
              {items.map((a, i) => {
                const hasDiff = !!(a.before || a.after);
                const day = dateIST(a.at);
                const newDay = i === 0 || dateIST(items[i - 1].at) !== day;
                return (
                  <Fragment key={a.id}>
                  {newDay ? (
                    <li className="bg-raised px-4 pb-1.5 pt-3 sm:px-5">
                      <p className="font-display text-[1.125rem] leading-6 text-ink">{day === todayIST() ? "Today" : formatDate(day, { weekday: "long", day: "numeric", month: "long" })}</p>
                    </li>
                  ) : null}
                  <li className="px-4 py-3 text-sm sm:px-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-ink">{a.booking_id ? <Link href={`/bookings/${a.booking_id}`} className="hover:underline">{a.detail}</Link> : a.detail}</p>
                        <p className="mt-0.5 text-xs text-ink-3">{formatDateTime(a.at)} · {a.user_name ?? "System"}{a.staff_id ? ` (${a.staff_id})` : ""}</p>
                      </div>
                      {hasDiff ? (
                        <button type="button" className="shrink-0 text-xs font-medium text-brand-700" onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>
                          {open === a.id ? "Hide" : "Details"}
                        </button>
                      ) : null}
                    </div>
                    {open === a.id && hasDiff ? <DiffTable before={a.before} after={a.after} /> : null}
                  </li>
                  </Fragment>
                );
              })}
            </ul>
          </>
        ) : (
          <EmptyState icon={<ScrollText className="h-5 w-5" />} title="No activity matches" />
        )}
      </Card>
    </>
  );
}

function show(v: unknown) {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function DiffTable({ before, after }: { before: Record<string, unknown> | null; after: Record<string, unknown> | null }) {
  const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]));
  return (
    <div className="mt-2 overflow-x-auto rounded-md border border-line">
      <table className="w-full text-xs">
        <thead className="bg-canvas text-left text-ink-3">
          <tr><th className="px-3 py-1.5 font-medium">Field</th><th className="px-3 py-1.5 font-medium">Before</th><th className="px-3 py-1.5 font-medium">After</th></tr>
        </thead>
        <tbody className="divide-y divide-line">
          {keys.map((k) => (
            <tr key={k}>
              <td className="px-3 py-1.5 text-ink-3">{k.replace(/_/g, " ")}</td>
              <td className="break-all px-3 py-1.5">{show(before?.[k])}</td>
              <td className="break-all px-3 py-1.5 font-medium">{show(after?.[k])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function HistoryPage() {
  return (
    <Suspense>
      <HistoryInner />
    </Suspense>
  );
}
