"use client";

import Link from "next/link";
import { Skeleton, ErrorNote, EmptyState, cn } from "@/components/ui";
import { CachedNote } from "@/components/cached-note";
import { useCan } from "@/components/shell";
import { useSheets } from "@/components/front-desk/context";
import { IChevron } from "@/components/icons";
import { useRoomMap } from "@/components/room-map/use-rooms";
import { useApi } from "@/lib/client/api";
import { formatINR } from "@/lib/money";
import { formatDate } from "@/lib/time";

interface Dash {
  today: string;
  rooms: { total: number; maintenance: number };
  money: { net: number; byMethod: { cash: number; upi: number; bank: number; other: number }; pendingVerify: { id: number; booking_id: number; guest_name: string; amount_paise: number; method: string }[] } | null;
  expenses: { total: number; count: number } | null;
  arrivals: unknown[];
  departures: unknown[];
  inHouse: { id: number; check_out: string }[];
  pending: { total: number; count: number; items: { id: number; guest_name: string; room_number: string; balance: number }[] } | null;
  idMissing: { id: number; guest_name: string; room_number: string; reason: string | null }[];
  formC: { id: number; guest_name: string; room_number: string }[];
  week: { day: string; net: number }[] | null;
}
interface Month { occupancyToDate: { from: string; through: string; nightsStayed: number; nightsAvailable: number; percent: number } }
interface Day { opening: number | null; cash: { received: number; refunds: number; expenses: number; adjustments: number; expectedClosing: number | null }; closed: { at: string } | null }

type Attn = { key: string; text: string; href?: string; run?: () => void; label: string; high?: boolean };

/**
 * The owner's one screen: money in today, money owed, spending, what needs a decision,
 * tonight's rooms, the cash drawer and the last 7 days. UPI or bank money that nobody
 * has confirmed is never counted as collected.
 */
export default function OwnerPage() {
  const canReports = useCan("reports", "view");
  const canClosing = useCan("closing", "view");
  const q = useApi<Dash>(canReports ? "/api/dashboard" : null);
  const m = useApi<Month>(canReports ? "/api/reports/monthly" : null);
  const day = useApi<Day>(canReports && canClosing && q.data ? `/api/closing?day=${q.data.today}` : null);
  const map = useRoomMap(canReports);
  const sheets = useSheets();

  if (!canReports) return <EmptyState title="The overview isn't available for your account">Ask the owner if you need to see the figures.</EmptyState>;

  const d = q.data;
  const verify = d?.money?.pendingVerify ?? [];
  const verifyTotal = verify.reduce((s, p) => s + p.amount_paise, 0);
  const states = [...map.states.values()];
  const inHouse = states.filter((k) => k === "occupied" || k === "due_out").length;
  const staying = d ? d.inHouse.filter((b) => b.check_out > d.today).length : 0;
  const bookedTonight = staying + (d?.arrivals.length ?? 0);
  const closed = states.filter((k) => k === "out_of_service").length;
  const sellable = map.rooms.length - closed;
  const freeTonight = Math.max(0, sellable - bookedTonight);
  const noPrice = map.rooms.filter((r) => !r.rate_ac_paise && !r.rate_nonac_paise);

  const attention: Attn[] = [];
  for (const p of verify) attention.push({ key: `v${p.id}`, text: `Confirm ${formatINR(p.amount_paise)} ${p.method === "upi" ? "UPI" : "bank transfer"} from ${p.guest_name}`, href: "/payments", label: "Confirm" });
  for (const b of d?.idMissing ?? []) attention.push({ key: `i${b.id}`, text: `${b.guest_name}, room ${b.room_number}, checked in without ID${b.reason ? `: ${b.reason}` : ""}`, href: `/bookings/${b.id}`, label: "Add ID" });
  for (const b of d?.formC ?? []) attention.push({ key: `c${b.id}`, high: true, text: `File Form C for ${b.guest_name}, room ${b.room_number}, within 24 hours of check-in`, href: `/bookings/${b.id}`, label: "Open" });
  if (noPrice.length) attention.push({ key: "price", high: true, text: noPrice.length === map.rooms.length ? "No room has a price yet" : `${noPrice.length} room${noPrice.length === 1 ? " has" : "s have"} no price yet`, href: "/settings", label: "Set prices" });
  if (day.data && !day.data.closed && day.data.opening === null) attention.push({ key: "opening", text: "Opening cash for today hasn't been counted", href: "/reports", label: "Count" });
  if (map.settings.data && !map.settings.data.stay.floorsConfirmed) attention.push({ key: "floors", text: "Which rooms are on which floor isn't confirmed yet", href: "/settings", label: "Confirm" });

  const cash = day.data?.cash;
  const week = d?.week ?? [];
  const max = Math.max(1, ...week.map((w) => w.net));
  const occ = m.data?.occupancyToDate;

  return (
    <div className="animate-rise space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div>
          <h1 className="font-display text-page lg:text-page-lg text-ink">Overview</h1>
          <p className="text-meta text-ink-3">{d ? formatDate(d.today, { weekday: "long", day: "numeric", month: "long" }) : "\u00a0"}</p>
        </div>
        <nav className="flex gap-1 text-meta font-semibold" aria-label="Reports">
          <Link href="/reports" className="rounded-md px-2.5 py-1.5 text-brand-700 hover:bg-brand-50">Daily closing</Link>
          <Link href="/reports?tab=monthly" className="rounded-md px-2.5 py-1.5 text-brand-700 hover:bg-brand-50">Monthly report</Link>
        </nav>
      </header>
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}

      {/* Three numbers, big */}
      <section aria-label="Money today" className="border-b border-line pb-6">
        <div className="grid gap-6 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-line">
          <Big label="Collected today" value={d?.money ? formatINR(d.money.net) : null} sub={d?.money ? `Cash ${formatINR(d.money.byMethod.cash)} · UPI ${formatINR(d.money.byMethod.upi)} · Bank ${formatINR(d.money.byMethod.bank)}` : ""} href="/payments" />
          <Big label="Due from guests" value={d?.pending ? formatINR(d.pending.total) : null} tone={d?.pending?.total ? "bad" : undefined} sub={d?.pending ? (d.pending.count ? `${d.pending.count} guest${d.pending.count === 1 ? "" : "s"}: ${d.pending.items.slice(0, 3).map((b) => b.guest_name.split(" ")[0]).join(", ")}` : "Everyone has paid") : ""} href="/payments" />
          <Big label="Expenses today" value={d?.expenses ? formatINR(d.expenses.total) : null} sub={d?.expenses ? `${d.expenses.count} entr${d.expenses.count === 1 ? "y" : "ies"}` : ""} href="/expenses" />
        </div>
        {verifyTotal ? <p className="mt-4 text-meta font-medium text-warn-700">{formatINR(verifyTotal)} by UPI or bank is waiting for someone to confirm it arrived. It isn&apos;t counted in Collected yet.</p> : null}
      </section>

      {/* Needs attention: one line each, one button each */}
      {attention.length ? (
        <section aria-label="Needs attention">
          <h2 className="mb-1 text-section text-ink">Needs attention <span className="ml-1 text-meta font-medium text-ink-3">{attention.length}</span></h2>
          <ul className="divide-y divide-line">
            {attention.map((a) => (
              <li key={a.key} className="flex items-center justify-between gap-4 py-2.5">
                <span className="flex min-w-0 items-center gap-3 text-body text-ink"><span className={cn("h-2 w-2 shrink-0 rounded-full", a.high ? "bg-bad-500" : "bg-warn-500")} aria-hidden /><span className="min-w-0">{a.text}</span></span>
                {a.href ? <Link href={a.href} className="press inline-flex h-9 shrink-0 items-center rounded-[10px] border border-line-2 bg-surface px-3.5 text-meta font-semibold text-ink hover:bg-raised">{a.label}</Link> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-3 lg:gap-6">
        <Block title="Rooms tonight" link={{ href: "/rooms", label: "Rooms" }}>
          {!map.q.data || !d ? <Skeleton className="h-40" /> : (
            <Rows rows={[
              ["In house now", `${inHouse} of ${map.rooms.length}`],
              ["Arriving today", String(d.arrivals.length)],
              ["Free to sell tonight", String(freeTonight)],
              ["Out of service", String(closed)],
              ["Booked tonight", `${bookedTonight} of ${sellable}${sellable ? ` · ${Math.round((bookedTonight / sellable) * 100)}%` : ""}`, true],
            ]} />
          )}
          <button onClick={() => sheets.openBooking()} className="press mt-3 inline-flex h-9 items-center rounded-[10px] bg-brand-600 px-3.5 text-meta font-semibold text-white">Quick booking</button>
        </Block>

        <Block title="Cash drawer" link={canClosing ? { href: "/reports", label: "Close day" } : undefined}>
          {!canClosing ? <p className="text-meta text-ink-3">Daily closing isn&apos;t turned on for your account.</p> : !cash ? <Skeleton className="h-40" /> : (
            <Rows rows={[
              ["Opening cash", day.data?.opening === null || day.data?.opening === undefined ? "Not counted" : formatINR(day.data.opening)],
              ["+ Cash received", formatINR(cash.received)],
              ["− Cash refunds", formatINR(cash.refunds)],
              ["− Cash expenses", formatINR(cash.expenses)],
              ...(cash.adjustments ? [["± Adjustments", formatINR(cash.adjustments)] as [string, string]] : []),
              ["Should be in drawer", cash.expectedClosing === null ? "Count opening cash first" : formatINR(cash.expectedClosing), true],
            ]} />
          )}
        </Block>

        <Block title="Last 7 days" link={{ href: "/reports?tab=monthly", label: "Reports" }}>
          {!d ? <Skeleton className="h-40" /> : !week.length ? <p className="text-meta text-ink-3">No figures yet.</p> : (
            <figure>
              <div className="flex h-32 items-end gap-2" role="img" aria-label={`Money in over the last 7 days: ${week.map((w) => `${formatDate(w.day, { weekday: "short" })} ${formatINR(w.net)}`).join(", ")}`}>
                {week.map((w, i) => (
                  <div key={w.day} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                    <div className={cn("w-full max-w-9 rounded-[6px] transition-[height] duration-500 ease-out", i === week.length - 1 ? "bg-brand-600" : "bg-brand-200")} style={{ height: `${Math.max(3, (Math.max(0, w.net) / max) * 100)}%` }} title={formatINR(w.net)} />
                    <span className="text-[11px] text-ink-3">{formatDate(w.day, { weekday: "short" })}</span>
                  </div>
                ))}
              </div>
              <figcaption className="mt-3 space-y-0.5 text-xs text-ink-3">
                <p>Confirmed money in each day. Today {formatINR(week.at(-1)!.net)}.</p>
                {occ ? <p className="font-semibold text-ink-2">Rooms booked this month so far: {occ.percent}%</p> : null}
                {occ ? <p>{occ.nightsStayed} room-nights stayed ÷ {occ.nightsAvailable} available, {formatDate(occ.from, { day: "numeric", month: "short" })} to {formatDate(occ.through, { day: "numeric", month: "short" })}.</p> : null}
              </figcaption>
            </figure>
          )}
        </Block>
      </div>
    </div>
  );
}

function Big({ label, value, sub, tone, href }: { label: string; value: string | null; sub: string; tone?: "bad"; href: string }) {
  return (
    <Link href={href} className="group block sm:px-8 sm:first:pl-0">
      <p className="text-body text-ink-3">{label}</p>
      <p className={cn("mt-1 text-[2.5rem] font-semibold leading-[2.75rem] tracking-[-0.03em] tabular", tone === "bad" ? "text-bad-700" : "text-ink")}>{value ?? <Skeleton className="h-11 w-32" />}</p>
      <p className="mt-1 truncate text-meta text-ink-3 group-hover:text-ink-2">{sub}</p>
    </Link>
  );
}

function Block({ title, link, children }: { title: string; link?: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-section text-ink">{title}</h2>
        {link ? <Link href={link.href} className="inline-flex items-center text-meta font-semibold text-brand-700 hover:underline">{link.label}<IChevron className="h-4 w-4" /></Link> : null}
      </div>
      {children}
    </section>
  );
}

function Rows({ rows }: { rows: [string, string, boolean?][] }) {
  return (
    <dl className="divide-y divide-line border-t border-line">
      {rows.map(([l, v, strong]) => (
        <div key={l} className="flex items-baseline justify-between gap-3 py-2.5">
          <dt className={cn("text-body", strong ? "font-semibold text-ink" : "text-ink-2")}>{l}</dt>
          <dd className={cn("tabular text-body", strong ? "font-semibold text-ink" : "font-medium text-ink")}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
