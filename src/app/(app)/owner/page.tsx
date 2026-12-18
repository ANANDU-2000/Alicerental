"use client";

import Link from "next/link";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { Skeleton, ErrorNote, EmptyState, cn } from "@/components/ui";
import { CachedNote } from "@/components/cached-note";
import { useCan } from "@/components/shell";
import { Cell, Panel, Row, KIND, kindOf } from "@/components/workspace";
import { useRoomMap } from "@/components/room-map/use-rooms";
import { useApi } from "@/lib/client/api";
import { formatINR } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/time";

interface Dash {
  today: string;
  rooms: { total: number; occupied: number; maintenance: number };
  money: { net: number; count: number; byMethod: { cash: number; upi: number; bank: number; other: number }; pendingVerify: { id: number; booking_id: number; code: string; guest_name: string; amount_paise: number; method: string }[] } | null;
  expenses: { total: number; count: number } | null;
  pending: { total: number; count: number; items: { id: number; code: string; guest_name: string; room_number: string; balance: number }[] } | null;
  activity: { id: number; at: string; detail: string; booking_id: number | null; user_name: string | null; staff_id: string | null; action: string }[];
}
interface Month {
  month: string;
  revenue: { total: number; stays: { count: number } };
  collections: { net: number; byMethod: { cash: number; upi: number; bank: number; other: number } };
  expenses: { total: number; count: number };
  net: number;
  occupancy: { nightsSold: number; nightsAvailable: number; percent: number };
  counts: { bookings: number; checkins: number };
}
interface Day {
  opening: number | null;
  cash: { expectedClosing: number | null };
  pendingVerification: number;
  closed: { at: string } | null;
}

/**
 * The owner's view: how the house is doing today and this month, what is waiting on a decision,
 * and what staff have done. Everything here is read only; each figure links to where it is managed.
 */
export default function OwnerPage() {
  const canReports = useCan("reports", "view");
  const canClosing = useCan("closing", "view");
  const canHistory = useCan("history", "view");
  const q = useApi<Dash>(canReports ? "/api/dashboard" : null);
  const m = useApi<Month>(canReports ? "/api/reports/monthly" : null);
  const day = useApi<Day>(canReports && canClosing && q.data ? `/api/closing?day=${q.data.today}` : null);
  const map = useRoomMap(canReports);

  if (!canReports) return <EmptyState title="Owner overview isn't available for your account">Ask the owner if you need to see the figures.</EmptyState>;

  const d = q.data;
  const mo = m.data;
  const noPrice = map.rooms.filter((r) => !r.rate_ac_paise && !r.rate_nonac_paise);
  const decisions: { key: string; text: string; href: string }[] = [];
  if (d?.money?.pendingVerify.length) decisions.push({ key: "verify", text: `${d.money.pendingVerify.length} payment${d.money.pendingVerify.length === 1 ? "" : "s"} waiting to be verified (${formatINR(d.money.pendingVerify.reduce((s, p) => s + p.amount_paise, 0))})`, href: "/payments" });
  if (noPrice.length) decisions.push({ key: "price", text: `${noPrice.length === map.rooms.length ? "No room has" : `${noPrice.length} room${noPrice.length === 1 ? " has" : "s have"}`} a price yet, so bills start at zero`, href: "/settings" });
  if (map.settings.data && !map.settings.data.stay.floorsConfirmed) decisions.push({ key: "floors", text: "Which rooms are on which floor hasn't been confirmed", href: "/settings" });
  if (day.data && !day.data.closed && day.data.opening === null) decisions.push({ key: "opening", text: "Today's opening cash hasn't been counted", href: "/reports" });

  const byStaff = new Map<string, number>();
  for (const a of d?.activity ?? []) {
    if (istDay(a.at) !== d!.today) continue;
    const who = a.user_name ?? "System";
    byStaff.set(who, (byStaff.get(who) ?? 0) + 1);
  }

  return (
    <div className="animate-rise space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div>
          <h1 className="font-display text-[2rem] leading-9 tracking-[-0.01em] text-ink">Owner overview</h1>
          <p className="text-meta text-ink-3">{d ? formatDate(d.today, { weekday: "long", day: "numeric", month: "long" }) : "\u00a0"}</p>
        </div>
        <nav className="flex gap-1 text-meta font-semibold" aria-label="Owner links">
          {canClosing ? <Link href="/reports" className="rounded-md px-2.5 py-1.5 text-brand-700 hover:bg-sand-100">Daily closing</Link> : null}
          <Link href="/reports?tab=monthly" className="rounded-md px-2.5 py-1.5 text-brand-700 hover:bg-sand-100">Monthly report</Link>
          <Link href="/staff" className="rounded-md px-2.5 py-1.5 text-brand-700 hover:bg-sand-100">Staff</Link>
        </nav>
      </header>
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}

      <section aria-label="Today" className="grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface sm:grid-cols-3 xl:grid-cols-6 [&>*]:border-line [&>*]:border-b xl:[&>*]:border-b-0 [&>*:not(:last-child)]:border-r">
        {!d ? Array.from({ length: 6 }).map((_, i) => <div key={i} className="p-3"><Skeleton className="h-11" /></div>) : (
          <>
            <Cell label="Collected today" value={formatINR(d.money?.net ?? 0)} sub={`${d.money?.count ?? 0} payment${d.money?.count === 1 ? "" : "s"}`} tone="ok" href="/payments" />
            <Cell label="Cash" value={formatINR(d.money?.byMethod.cash ?? 0)} sub={day.data?.cash.expectedClosing != null ? `Drawer should hold ${formatINR(day.data.cash.expectedClosing)}` : "Opening not counted"} href={canClosing ? "/reports" : undefined} />
            <Cell label="UPI and bank" value={formatINR((d.money?.byMethod.upi ?? 0) + (d.money?.byMethod.bank ?? 0))} sub={`UPI ${formatINR(d.money?.byMethod.upi ?? 0)}`} />
            <Cell label="To verify" value={d.money?.pendingVerify.length ?? 0} sub={d.money?.pendingVerify.length ? formatINR(d.money.pendingVerify.reduce((s, p) => s + p.amount_paise, 0)) : "Nothing waiting"} tone={d.money?.pendingVerify.length ? "warn" : undefined} href="/payments" />
            <Cell label="Owed by guests" value={formatINR(d.pending?.total ?? 0)} sub={d.pending?.count ? `${d.pending.count} guest${d.pending.count === 1 ? "" : "s"}` : "All settled"} tone={d.pending?.total ? "bad" : undefined} href="/payments" />
            <Cell label="Spent today" value={formatINR(d.expenses?.total ?? 0)} sub={`${d.expenses?.count ?? 0} expense${d.expenses?.count === 1 ? "" : "s"}`} href="/expenses" />
          </>
        )}
      </section>

      {decisions.length ? (
        <section aria-label="Waiting on you" className="space-y-1.5">
          <h2 className="text-meta font-semibold text-ink">Waiting on you</h2>
          <ul className="space-y-1.5">
            {decisions.map((x) => (
              <li key={x.key} className="flex items-center gap-3 rounded-md border border-warn-200 bg-warn-50 px-3 py-2 text-meta text-warn-800">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1">{x.text}</span>
                <Link href={x.href} className="inline-flex shrink-0 items-center font-semibold underline-offset-2 hover:underline">Open<ChevronRight className="h-3.5 w-3.5" /></Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title={mo ? `${formatDate(`${mo.month}-01`, { month: "long" })} so far` : "This month"} link={{ href: "/reports?tab=monthly", label: "Full report" }}>
          {!mo ? <Skeleton className="h-40" /> : m.error ? <ErrorNote onRetry={m.reload}>{m.error}</ErrorNote> : (
            <dl className="divide-y divide-line text-meta">
              <Row label="Billed for finished stays" value={formatINR(mo.revenue.total)} />
              <Row label="Money in, after refunds" value={formatINR(mo.collections.net)} />
              <Row label="Expenses" value={formatINR(mo.expenses.total)} />
              <Row label="Net cash flow" value={formatINR(mo.net)} strong />
              <Row label="Occupancy" value={`${mo.occupancy.percent}% · ${mo.occupancy.nightsSold} of ${mo.occupancy.nightsAvailable} nights`} />
              <Row label="Bookings made · check-ins" value={`${mo.counts.bookings} · ${mo.counts.checkins}`} />
            </dl>
          )}
        </Panel>

        <Panel title="Today's closing" link={canClosing ? { href: "/reports", label: "Open" } : undefined}>
          {!canClosing ? <p className="py-2 text-meta text-ink-3">Your account can't see the daily closing.</p> : !day.data ? <Skeleton className="h-28" /> : (
            <dl className="divide-y divide-line text-meta">
              <Row label="Status" value={day.data.closed ? `Closed ${formatDateTime(day.data.closed.at)}` : "Open"} />
              <Row label="Opening cash" value={day.data.opening === null ? "Not counted" : formatINR(day.data.opening)} />
              <Row label="Cash expected in drawer" value={day.data.cash.expectedClosing === null ? "—" : formatINR(day.data.cash.expectedClosing)} strong />
              <Row label="Waiting for verification" value={formatINR(day.data.pendingVerification)} />
            </dl>
          )}
          <p className="pb-1 pt-2 text-xs text-ink-3">{d ? `${d.rooms.occupied} of ${d.rooms.total} rooms occupied${d.rooms.maintenance ? ` · ${d.rooms.maintenance} out of service` : ""}` : ""}</p>
        </Panel>

        <Panel title="Staff activity today" link={canHistory ? { href: "/history?tab=activity", label: "All activity" } : undefined}>
          {!d ? <Skeleton className="h-40" /> : (
            <>
              {byStaff.size ? (
                <ul className="flex flex-wrap gap-1.5 py-1.5" aria-label="Actions by staff today">
                  {[...byStaff].map(([who, n]) => <li key={who} className="rounded-full bg-sand-100 px-2.5 py-0.5 text-xs text-ink-2"><span className="font-semibold text-ink">{who}</span> · {n}</li>)}
                </ul>
              ) : null}
              {d.activity.length ? (
                <ul className="divide-y divide-line text-meta">
                  {d.activity.slice(0, 6).map((a) => (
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
      </div>

      {d?.pending?.items.length ? (
        <Panel title="Largest balances" link={{ href: "/payments", label: "Payments" }}>
          <ul className="divide-y divide-line text-meta">
            {[...d.pending.items].sort((a, b) => b.balance - a.balance).map((b) => (
              <li key={b.id} className="flex items-center gap-3 py-2">
                <span className="tabular w-10 shrink-0 font-semibold text-ink">{b.room_number}</span>
                <Link href={`/bill?booking=${b.id}`} className="min-w-0 flex-1 truncate text-ink-2 hover:underline">{b.guest_name} <span className="text-ink-3">· {b.code}</span></Link>
                <span className="tabular shrink-0 font-semibold text-bad-700">{formatINR(b.balance)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}

const istDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
