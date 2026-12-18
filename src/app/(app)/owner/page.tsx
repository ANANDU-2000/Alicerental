"use client";

import Link from "next/link";
import { Info } from "lucide-react";
import { Skeleton, ErrorNote, EmptyState, cn } from "@/components/ui";
import { CachedNote } from "@/components/cached-note";
import { useCan } from "@/components/shell";
import { Cell, Panel, Row, KIND, kindOf, NeedsAttention, type AttentionItem } from "@/components/workspace";
import { useRoomMap } from "@/components/room-map/use-rooms";
import { useApi } from "@/lib/client/api";
import { formatINR } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/time";

interface Dash {
  today: string;
  rooms: { total: number; available: number; reserved: number; occupied: number; maintenance: number };
  money: { net: number; count: number; byMethod: { cash: number; upi: number; bank: number; other: number }; pendingVerify: { id: number; booking_id: number; code: string; guest_name: string; amount_paise: number; method: string }[] } | null;
  expenses: { total: number; count: number } | null;
  arrivals: unknown[];
  departures: unknown[];
  pending: { total: number; count: number; items: { id: number; code: string; guest_name: string; room_number: string; balance: number }[] } | null;
  activity: { id: number; at: string; detail: string; booking_id: number | null; user_name: string | null; staff_id: string | null; action: string }[];
}
interface Month {
  month: string;
  revenue: { total: number; stays: { count: number } };
  collections: { net: number; received: number; refunded: number };
  expenses: { total: number; count: number };
  net: number;
  occupancyToDate: { from: string; through: string; days: number; rooms: number; nightsStayed: number; nightsAvailable: number; percent: number };
  counts: { bookings: number; checkins: number };
}
interface Day {
  opening: number | null;
  cash: { received: number; refunds: number; expenses: number; adjustments: number; expectedClosing: number | null };
  pendingVerification: number;
  closed: { at: string } | null;
}

const short = (d: string) => formatDate(d, { day: "numeric", month: "short" });
const istDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

/**
 * The owner's workspace: confirmed money today, what waits on a decision, occupancy with its formula,
 * the cash drawer, the month so far and what staff have done. Read only; each figure links to where it is managed.
 * Every figure comes from the server's own report logic: payments waiting for verification are never counted as received.
 */
export default function OwnerPage() {
  const canReports = useCan("reports", "view");
  const canClosing = useCan("closing", "view");
  const canHistory = useCan("history", "view");
  const q = useApi<Dash>(canReports ? "/api/dashboard" : null);
  const m = useApi<Month>(canReports ? "/api/reports/monthly" : null);
  const day = useApi<Day>(canReports && canClosing && q.data ? `/api/closing?day=${q.data.today}` : null);
  const map = useRoomMap(canReports);

  if (!canReports) return <EmptyState title="The overview isn't available for your account">Ask the owner if you need to see the figures.</EmptyState>;

  const d = q.data;
  const mo = m.data;
  const verify = d?.money?.pendingVerify ?? [];
  const verifyTotal = verify.reduce((s, p) => s + p.amount_paise, 0);
  const noPrice = map.rooms.filter((r) => !r.rate_ac_paise && !r.rate_nonac_paise);
  const sellable = d ? d.rooms.total - d.rooms.maintenance : 0;
  // Same room states as Today's rack, so "ready" means the same thing on both pages.
  const readyNow = [...map.states.values()].filter((k) => k === "ready").length;

  const attention: AttentionItem[] = [];
  if (verify.length) attention.push({ key: "verify", text: <>{verify.length} UPI or bank payment{verify.length === 1 ? "" : "s"} ({formatINR(verifyTotal)}) entered but not yet confirmed</>, action: <Link href="/payments" className="hover:underline">Verify</Link> });
  if (noPrice.length) attention.push({ key: "price", high: true, text: noPrice.length === map.rooms.length ? "No room has a price yet, so new bills start at zero" : `${noPrice.length} room${noPrice.length === 1 ? " has" : "s have"} no price yet`, action: <Link href="/settings" className="hover:underline">Set prices</Link> });
  if (day.data && !day.data.closed && day.data.opening === null) attention.push({ key: "opening", text: "Opening cash for today hasn't been counted", action: <Link href="/reports" className="hover:underline">Count</Link> });
  if (map.settings.data && !map.settings.data.stay.floorsConfirmed) attention.push({ key: "floors", text: "Which rooms are on which floor isn't confirmed yet", action: <Link href="/settings" className="hover:underline">Confirm</Link> });

  const byStaff = new Map<string, number>();
  for (const a of d?.activity ?? []) {
    if (istDay(a.at) !== d!.today) continue;
    const who = a.user_name ?? "System";
    byStaff.set(who, (byStaff.get(who) ?? 0) + 1);
  }
  const todayActivity = (d?.activity ?? []).filter((a) => istDay(a.at) <= d!.today);

  return (
    <div className="animate-rise space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div>
          <h1 className="font-display text-[2rem] leading-9 tracking-[-0.01em] text-ink">Overview</h1>
          <p className="text-meta text-ink-3">{d ? formatDate(d.today, { weekday: "long", day: "numeric", month: "long" }) : "\u00a0"}</p>
        </div>
        <nav className="flex gap-1 text-meta font-semibold" aria-label="Owner links">
          {canClosing ? <Link href="/reports" className="rounded-md px-2.5 py-1.5 text-brand-700 hover:bg-sand-100">Daily closing</Link> : null}
          <Link href="/reports?tab=monthly" className="rounded-md px-2.5 py-1.5 text-brand-700 hover:bg-sand-100">Monthly report</Link>
        </nav>
      </header>
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}

      <section aria-label="Money today" className="grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface sm:grid-cols-4 xl:grid-cols-7 [&>*]:border-line [&>*]:border-b xl:[&>*]:border-b-0 [&>*:not(:last-child)]:border-r">
        {!d ? Array.from({ length: 7 }).map((_, i) => <div key={i} className="p-3"><Skeleton className="h-11" /></div>) : (
          <>
            <Cell label="Collected today" value={formatINR(d.money?.net ?? 0)} sub="Confirmed, net of refunds" tone="ok" href="/payments" />
            <Cell label="Cash received" value={formatINR(d.money?.byMethod.cash ?? 0)} sub="Confirmed cash" />
            <Cell label="UPI received" value={formatINR(d.money?.byMethod.upi ?? 0)} sub="Confirmed UPI" />
            <Cell label="Bank transfers" value={formatINR((d.money?.byMethod.bank ?? 0) + (d.money?.byMethod.other ?? 0))} sub="Confirmed bank" />
            <Cell label="Awaiting verification" value={formatINR(verifyTotal)} sub={verify.length ? `${verify.length} not counted yet` : "Nothing waiting"} tone={verify.length ? "warn" : undefined} href="/payments" />
            <Cell label="Outstanding balance" value={formatINR(d.pending?.total ?? 0)} sub={d.pending?.count ? `${d.pending.count} guest${d.pending.count === 1 ? "" : "s"} still owe` : "All settled"} href="/payments" />
            <Cell label="Expenses today" value={formatINR(d.expenses?.total ?? 0)} sub={`${d.expenses?.count ?? 0} recorded`} href="/expenses" />
          </>
        )}
      </section>

      <NeedsAttention items={attention} />

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Rooms and occupancy" link={{ href: "/rooms", label: "Rooms" }}>
          {!d ? <Skeleton className="h-40" /> : (
            <>
              <dl className="divide-y divide-line text-meta">
                <Row label="Occupied now" value={`${d.rooms.occupied} of ${sellable} rooms`} />
                <Row label="Reserved for tonight" value={String(d.rooms.reserved)} />
                <Row label="Free now" value={`${d.rooms.available} · ${readyNow} clean and ready`} />
                <Row label="Out of service" value={String(d.rooms.maintenance)} />
                <Row label="Arrivals · departures left" value={`${d.arrivals.length} · ${d.departures.length}`} />
                {mo ? <Row label={`Occupancy ${short(mo.occupancyToDate.from)} to ${short(mo.occupancyToDate.through)}`} value={`${mo.occupancyToDate.percent}%`} strong /> : null}
              </dl>
              {mo ? (
                <p className="flex gap-1.5 pb-1 pt-2 text-xs text-ink-3">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>{mo.occupancyToDate.nightsStayed} room-nights stayed ÷ {mo.occupancyToDate.nightsAvailable} available ({mo.occupancyToDate.rooms} rooms × {mo.occupancyToDate.days} nights). Rooms out of service are still counted as available, because closures aren&apos;t dated yet.</span>
                </p>
              ) : null}
            </>
          )}
        </Panel>

        <Panel title="Cash drawer today" link={canClosing ? { href: "/reports", label: "Daily closing" } : undefined}>
          {!canClosing ? <p className="py-2 text-meta text-ink-3">Your account can&apos;t see the daily closing.</p> : !day.data ? <Skeleton className="h-40" /> : (
            <>
              <dl className="divide-y divide-line text-meta">
                <Row label="Opening cash" value={day.data.opening === null ? "Not counted" : formatINR(day.data.opening)} />
                <Row label="+ Cash received" value={formatINR(day.data.cash.received)} />
                <Row label="− Cash refunds" value={formatINR(day.data.cash.refunds)} />
                <Row label="− Cash expenses" value={formatINR(day.data.cash.expenses)} />
                {day.data.cash.adjustments ? <Row label="± Adjustments" value={formatINR(day.data.cash.adjustments)} /> : null}
                <Row label="Expected in drawer" value={day.data.cash.expectedClosing === null ? "Count opening cash first" : formatINR(day.data.cash.expectedClosing)} strong={day.data.cash.expectedClosing !== null} />
              </dl>
              <p className="pb-1 pt-2 text-xs text-ink-3">{day.data.closed ? `Day closed ${formatDateTime(day.data.closed.at)}.` : "Day not closed yet."} Opening cash is not part of today&apos;s collections.</p>
            </>
          )}
        </Panel>

        <Panel title={mo ? `${formatDate(`${mo.month}-01`, { month: "long" })} so far` : "This month"} link={{ href: "/reports?tab=monthly", label: "Full report" }}>
          {m.error && !mo ? <ErrorNote onRetry={m.reload}>{m.error}</ErrorNote> : !mo ? <Skeleton className="h-40" /> : (
            <dl className="divide-y divide-line text-meta">
              <Row label="Billed for finished stays" value={formatINR(mo.revenue.total)} />
              <Row label="Confirmed money in" value={formatINR(mo.collections.received)} />
              <Row label="− Refunds paid" value={formatINR(mo.collections.refunded)} />
              <Row label="− Expenses" value={formatINR(mo.expenses.total)} />
              <Row label="Net cash flow" value={formatINR(mo.net)} strong />
              <Row label="Bookings made · check-ins" value={`${mo.counts.bookings} · ${mo.counts.checkins}`} />
            </dl>
          )}
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Staff activity today" link={canHistory ? { href: "/history?tab=activity", label: "All activity" } : undefined}>
          {!d ? <Skeleton className="h-40" /> : (
            <>
              {byStaff.size ? (
                <ul className="flex flex-wrap gap-1.5 py-1.5" aria-label="Actions by staff today">
                  {[...byStaff].map(([who, n]) => <li key={who} className="rounded-full bg-sand-100 px-2.5 py-0.5 text-xs text-ink-2"><span className="font-semibold text-ink">{who}</span> · {n}</li>)}
                </ul>
              ) : null}
              {todayActivity.length ? (
                <ul className="divide-y divide-line text-meta">
                  {todayActivity.slice(0, 6).map((a) => (
                    <li key={a.id} className="flex items-baseline gap-2 py-2">
                      <span className={cn("w-16 shrink-0 text-tiny font-semibold uppercase tracking-[0.06em]", KIND[kindOf(a.action)].cls)}>{KIND[kindOf(a.action)].label}</span>
                      <span className="min-w-0 flex-1 truncate text-ink-2">{a.detail}{a.user_name ? <span className="text-ink-3"> · {a.user_name}</span> : null}</span>
                      <span className="shrink-0 text-xs text-ink-3">{formatDateTime(a.at)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="py-2 text-meta text-ink-3">Nothing recorded yet.</p>}
            </>
          )}
        </Panel>

        <Panel title="Outstanding balances" link={{ href: "/payments", label: "Payments" }}>
          {!d ? <Skeleton className="h-40" /> : d.pending?.items.length ? (
            <ul className="divide-y divide-line text-meta">
              {[...d.pending.items].sort((a, b) => b.balance - a.balance).map((b) => (
                <li key={b.id} className="flex items-center gap-3 py-2">
                  <span className="tabular w-8 shrink-0 font-semibold text-ink">{b.room_number}</span>
                  <Link href={`/bill?booking=${b.id}`} className="min-w-0 flex-1 truncate text-ink-2 hover:underline">{b.guest_name} <span className="text-ink-3">· {b.code}</span></Link>
                  <span className="tabular shrink-0 font-semibold text-ink">{formatINR(b.balance)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="py-2 text-meta text-ink-3">No guest owes money.</p>}
        </Panel>
      </div>
    </div>
  );
}
