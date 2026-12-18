"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Skeleton, ErrorNote, useToast, cn } from "@/components/ui";
import { dueOf, type BookingListItem } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { useCan, useUser } from "@/components/shell";
import { useSheets } from "@/components/front-desk/context";
import { ROOM_TONE, LEGEND } from "@/components/front-desk/tones";
import { ICheckIn, ICheckOut, IClean, IChevron } from "@/components/icons";
import { useApi, api, refreshAll, ApiError, useOnline } from "@/lib/client/api";
import { useRoomMap } from "@/components/room-map/use-rooms";
import { formatINR } from "@/lib/money";
import { formatDate, addDays, daysBetween } from "@/lib/time";
import type { RoomStateKey } from "@/lib/room-state";
import type { RoomView } from "@/app/api/rooms/route";
import type { Settings } from "@/lib/settings";
import { reminderText, waLink, waNumber } from "@/lib/whatsapp";

interface Dashboard {
  today: string;
  money: { net: number; byMethod: { cash: number; upi: number; bank: number; other: number }; pendingVerify: { id: number; amount_paise: number }[] } | null;
  arrivals: BookingListItem[];
  departures: BookingListItem[];
  inHouse: BookingListItem[];
  pending: { total: number; count: number } | null;
}
interface Payments { payments: { id: number; booking_id: number; guest_name: string; room_number: string; kind: string; method: string; amount_paise: number; status: string; voided: boolean }[] }

const owing = (b: BookingListItem) => Math.max(0, dueOf(b) - b.paid_paise);
const hm12 = (t: string | null | undefined) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
};
const shortName = (n: string) => { const p = n.trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : n; };
const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "Bank", other: "Other" };
const CLEANING: RoomStateKey[] = ["needs_cleaning", "cleaning", "inspection"];

/**
 * Today: the front desk on one screen. The room board is the main thing; next to it, the day's
 * check-ins, check-outs and rooms to clean, each with one button. Every action opens a side sheet,
 * so the board stays in view.
 */
export default function TodayPage() {
  const q = useApi<Dashboard>("/api/dashboard");
  const d = q.data;
  const map = useRoomMap(useCan("rooms", "view"));
  const canSeeMoney = useCan("payments", "view");
  const pays = useApi<Payments>(canSeeMoney ? "/api/payments" : null);
  const sheets = useSheets();
  const today = d?.today ?? map.today;

  // Keys 1 to 9 open a room.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || t.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      if (/^[1-9]$/.test(e.key)) { const r = map.rooms.find((x) => Number(x.number) === Number(e.key)); if (r) sheets.openRoom(r.id); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [map.rooms, sheets]);

  // Who owes what, by room, from the same booking lists the moves come from.
  const stayByRoom = useMemo(() => {
    const m = new Map<number, BookingListItem>();
    for (const b of [...(d?.inHouse ?? []), ...(d?.arrivals ?? [])]) m.set(b.room_id, b);
    return m;
  }, [d]);

  const states = [...map.states.entries()];
  const freeTonight = states.filter(([id, k]) => k === "due_out" || (!map.rooms.find((r) => r.id === id)?.occupant && k !== "out_of_service")).length;
  const inHouse = states.filter(([, k]) => k === "occupied" || k === "due_out").length;
  const toClean = map.rooms.filter((r) => CLEANING.includes(map.states.get(r.id)!) && !r.occupant);
  const loading = !d || !map.q.data;
  const pendingTotal = d?.money?.pendingVerify.reduce((s, p) => s + p.amount_paise, 0) ?? 0;

  return (
    <div className="animate-rise space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div>
          <h1 className="font-display text-[2rem] leading-9 text-ink">Today</h1>
          <p className="text-meta text-ink-3">{today ? formatDate(today, { weekday: "long", day: "numeric", month: "long" }) : "\u00a0"}</p>
        </div>
        <nav className="flex gap-1 text-meta font-semibold" aria-label="Other views">
          <Link href="/bookings?view=calendar" className="rounded-md px-2.5 py-1.5 text-brand-700 hover:bg-brand-50">Calendar</Link>
          <Link href="/rooms" className="rounded-md px-2.5 py-1.5 text-brand-700 hover:bg-brand-50">Floor map</Link>
        </nav>
      </header>
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}

      {map.q.data && map.rooms.length === 0 ? <FirstRun /> : null}

      {/* The four numbers reception asks first, and the money in one corner */}
      <section aria-label="At a glance" className="flex flex-wrap items-end justify-between gap-y-4 border-b border-line pb-5">
        <dl className="grid w-full grid-cols-4 sm:flex sm:w-auto sm:gap-0 sm:divide-x sm:divide-line">
          {[
            { n: freeTonight, l: "Free tonight", ok: true },
            { n: inHouse, l: "In house" },
            { n: d?.arrivals.length ?? 0, l: "Arriving" },
            { n: d?.departures.length ?? 0, l: "Leaving" },
          ].map((s) => (
            <div key={s.l} className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2.5 sm:px-6 sm:first:pl-0">
              <dt className="order-2 text-meta font-medium text-ink-3 sm:text-body">{s.l}</dt>
              <dd className={cn("order-1 text-[1.75rem] font-semibold leading-8 tracking-[-0.02em] tabular sm:text-[2rem]", s.ok && s.n ? "text-ok-700" : "text-ink")}>{loading ? <Skeleton className="h-8 w-8" /> : s.n}</dd>
            </div>
          ))}
        </dl>
        {d?.money ? (
          <dl className="flex gap-7 text-right">
            {d.pending ? (
              <Link href="/payments" className="group">
                <dt className="text-meta text-ink-3">Due from guests</dt>
                <dd className={cn("tabular text-xl font-semibold", d.pending.total ? "text-bad-700" : "text-ink")}>{formatINR(d.pending.total)}</dd>
              </Link>
            ) : null}
            <Link href="/payments" className="group">
              <dt className="text-meta text-ink-3">Collected today</dt>
              <dd className="tabular text-xl font-semibold text-ink">{formatINR(d.money.net)}</dd>
            </Link>
          </dl>
        ) : null}
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          {/* Phone: the next thing to do comes first */}
          <NextUp d={d} className="lg:hidden" />
          <RoomBoard rooms={map.rooms} states={map.states} today={today} stays={stayByRoom} loading={loading} showMoney={canSeeMoney} onOpen={sheets.openRoom} />
          {today ? <NextNights today={today} total={map.rooms.filter((r) => r.status === "active").length} /> : null}
          {canSeeMoney ? <PaymentsToday q={pays} pendingTotal={pendingTotal} /> : null}
        </div>
        <TodaysMoves d={d} toClean={toClean} states={map.states} loading={loading} />
      </div>
    </div>
  );
}

/* ---------- Room board ---------- */

function RoomBoard({ rooms, states, today, stays, loading, showMoney, onOpen }: { rooms: RoomView[]; states: Map<number, RoomStateKey>; today: string; stays: Map<number, BookingListItem>; loading: boolean; showMoney: boolean; onOpen: (id: number) => void }) {
  const floors = [...new Set(rooms.map((r) => r.floor))].sort();
  return (
    <section aria-label="Rooms">
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1">
        <h2 className="text-section text-ink">Rooms</h2>
        <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Colours">
          {LEGEND.map((l) => <li key={l.key} className="flex items-center gap-1.5 text-meta text-ink-3"><span className={cn("h-2 w-2 rounded-full", ROOM_TONE[l.key].dot)} aria-hidden />{l.word}</li>)}
        </ul>
      </div>
      {loading ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-7">{Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className="h-36 rounded-[16px]" />)}</div>
      ) : (
        <div className="flex flex-col gap-5 xl:flex-row xl:gap-4">
          {floors.map((f) => {
            const list = rooms.filter((r) => r.floor === f);
            return (
              <div key={f} className="min-w-0" style={{ flexGrow: list.length, flexBasis: 0 }}>
                <p className="mb-2 text-overline uppercase tracking-[0.08em] text-ink-3">{f === 0 ? "Ground floor" : f === 1 ? "First floor" : `Floor ${f}`}</p>
                <ul className={cn("grid gap-2.5", "grid-cols-2 sm:grid-cols-4", list.length <= 3 ? "xl:grid-cols-3" : "xl:grid-cols-4")}>
                  {list.map((r) => <li key={r.id}><RoomTile r={r} k={states.get(r.id)!} today={today} stay={stays.get(r.id)} showMoney={showMoney} onOpen={onOpen} /></li>)}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function RoomTile({ r, k, today, stay, showMoney, onOpen }: { r: RoomView; k: RoomStateKey; today: string; stay?: BookingListItem; showMoney: boolean; onOpen: (id: number) => void }) {
  const tone = ROOM_TONE[k];
  const occ = r.occupant;
  const due = showMoney && stay ? owing(stay) : 0;
  const name = occ ? shortName(occ.guest_name) : k === "out_of_service" ? "Closed" : CLEANING.includes(k) ? "No guest" : "Free";
  const line = occ
    ? occ.status === "checked_in"
      ? occ.check_out <= today ? "Leaves today" : `${daysBetween(today, occ.check_out)} night${daysBetween(today, occ.check_out) === 1 ? "" : "s"} left`
      : occ.arrival_time ? `Arrives ${hm12(occ.arrival_time)}` : "Arrives today"
    : k === "out_of_service" ? (r.maintenance_note || "Out of service")
    : k === "needs_cleaning" ? "Needs cleaning" : k === "cleaning" ? "Cleaning now" : k === "inspection" ? "To check"
    : r.next_arrival ? `Next ${formatDate(r.next_arrival.check_in, { day: "numeric", month: "short" })}` : "Clean · ready";
  return (
    <button onClick={() => onOpen(r.id)}
      className={cn("press group flex h-full min-h-[136px] w-full flex-col rounded-[16px] p-3.5 text-left transition-[box-shadow,transform] duration-200 hover:shadow-[var(--shadow-raise)] focus-visible:shadow-[var(--shadow-raise)]", tone.tile)}>
      <span className="flex items-start justify-between gap-2">
        <span className={cn("text-[1.625rem] font-semibold leading-7 tracking-[-0.03em] tabular", tone.text)}><span className="sr-only">Room </span>{r.number}</span>
        <span className={cn("mt-1 text-[11px] font-semibold", tone.text)}>{tone.word}</span>
      </span>
      <span className="mt-auto pt-3">
        <span className="block truncate text-body font-semibold text-ink">{name}</span>
        <span className="block truncate text-xs text-ink-2">{line}</span>
        <span className="mt-1.5 flex items-center justify-between text-xs">
          {due ? <span className="tabular font-semibold text-bad-700">{formatINR(due)}<span className="sr-only"> due</span></span> : <span aria-hidden />}
          {occ ? <span className={cn("text-[11px] font-semibold", tone.text)}>{occ.ac ? "AC" : "Non-AC"}</span> : null}
        </span>
      </span>
    </button>
  );
}

/* ---------- Next 7 nights ---------- */

function NextNights({ today, total }: { today: string; total: number }) {
  const to = addDays(today, 7);
  const q = useApi<{ bookings: BookingListItem[] }>(`/api/bookings?view=calendar&from=${today}&to=${to}`);
  const sheets = useSheets();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  return (
    <section aria-label="Free rooms, next 7 nights">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-meta font-semibold text-ink">Free rooms, next 7 nights</h2>
        <Link href="/bookings?view=calendar" className="inline-flex items-center text-meta font-semibold text-brand-700 hover:underline">Calendar<IChevron className="h-4 w-4" /></Link>
      </div>
      {!q.data ? <Skeleton className="h-14" /> : (
        <ol className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {days.map((day) => {
            const taken = new Set(q.data!.bookings.filter((b) => (b.status === "confirmed" || b.status === "checked_in") && b.check_in <= day && b.check_out > day).map((b) => b.room_id)).size;
            const free = Math.max(0, total - taken);
            return (
              <li key={day}>
                <button onClick={() => sheets.openBooking({ from: day })} disabled={!free} className={cn("press flex w-full flex-col items-center rounded-[12px] py-2 transition-colors disabled:cursor-default", free ? "bg-sunken hover:bg-line" : "bg-bad-50")}>
                  <span className="text-[11px] text-ink-3">{formatDate(day, { weekday: "short" })} {formatDate(day, { day: "numeric" })}</span>
                  <span className={cn("tabular text-body font-semibold", free ? "text-ink" : "text-bad-700")}>{free}<span className="sr-only"> of {total} rooms free</span></span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/* ---------- Payments today ---------- */

function PaymentsToday({ q, pendingTotal }: { q: ReturnType<typeof useApi<Payments>>; pendingTotal: number }) {
  const list = (q.data?.payments ?? []).filter((p) => !p.voided).slice(0, 5);
  return (
    <section aria-label="Payments today">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-meta font-semibold text-ink">Payments today</h2>
        <Link href="/payments" className="inline-flex items-center text-meta font-semibold text-brand-700 hover:underline">All payments<IChevron className="h-4 w-4" /></Link>
      </div>
      {!q.data ? <Skeleton className="h-24" /> : list.length === 0 ? <p className="border-t border-line py-3 text-meta text-ink-3">No payments yet today.</p> : (
        <ul className="divide-y divide-line border-t border-line">
          {list.map((p) => (
            <li key={p.id}>
              <Link href={`/bookings/${p.booking_id}`} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 py-2.5 hover:bg-black/[0.02] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]">
                <span className="truncate text-body font-semibold text-ink">{p.guest_name}</span>
                <span className="hidden truncate text-meta text-ink-3 sm:block">Room {p.room_number} · {METHOD[p.method] ?? p.method}{p.kind === "refund" ? " refund" : ""}</span>
                <span className={cn("text-meta", p.status === "pending" ? "font-medium text-warn-700" : "text-ink-3")}>{p.status === "pending" ? "Waiting for check" : "Confirmed"}</span>
                <span className={cn("tabular text-body font-semibold", p.kind === "refund" ? "text-ink-3" : "text-ink")}>{p.kind === "refund" ? "−" : ""}{formatINR(p.amount_paise)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {pendingTotal ? <p className="mt-2 text-xs text-ink-3">{formatINR(pendingTotal)} by UPI or bank isn&apos;t counted in Collected until someone confirms it arrived.</p> : null}
    </section>
  );
}

/* ---------- Today's moves ---------- */

function NextUp({ d, className }: { d?: Dashboard; className?: string }) {
  const sheets = useSheets();
  const canCheck = useCan("checkin", "edit");
  const b = d?.arrivals[0];
  if (!b || !canCheck) return null;
  return (
    <div className={cn("flex items-center justify-between gap-3 rounded-[16px] bg-plum-50 p-4", className)}>
      <div className="min-w-0">
        <p className="text-overline uppercase tracking-[0.08em] text-plum-700">Next</p>
        <p className="truncate text-body font-semibold text-ink">{b.guest_name} · Room {b.room_number}</p>
        <p className="text-meta text-ink-2">{b.arrival_time ? `Arrives ${hm12(b.arrival_time)}` : "Arrives today"}</p>
      </div>
      <button onClick={() => sheets.openCheckIn(b.id)} className="press h-10 shrink-0 rounded-[10px] bg-brand-600 px-4 text-button text-white">Check in</button>
    </div>
  );
}

function TodaysMoves({ d, toClean, states, loading }: { d?: Dashboard; toClean: RoomView[]; states: Map<number, RoomStateKey>; loading: boolean }) {
  const sheets = useSheets();
  const canCheck = useCan("checkin", "edit");
  const canClean = useCan("cleaning", "edit");
  const canSeeMoney = useCan("payments", "view");
  const online = useOnline();
  const toast = useToast();
  const [busy, setBusy] = useState<number | null>(null);
  const settings = useApi<Settings>("/api/settings");
  const remind = (b: BookingListItem) => {
    const s = settings.data;
    if (!s || !waNumber(b.guest_phone)) return null;
    return waLink(b.guest_phone, reminderText(s.property.name, b.guest_name, b.room_number, owing(b), s.payments?.upiId));
  };
  const markClean = async (r: RoomView) => {
    setBusy(r.id);
    try {
      await api(`/api/rooms/${r.id}/cleaning`, { method: "POST", body: { version: r.version, to: "ready" } });
      toast(`Room ${r.number} is clean and ready`);
    } catch (e) {
      toast((e as ApiError).message, "bad");
    } finally {
      refreshAll();
      setBusy(null);
    }
  };
  const arrived = d ? d.inHouse.filter((b) => b.check_in === d.today).length : 0;
  const empty = d && !d.arrivals.length && !d.departures.length && !toClean.length;

  return (
    <aside aria-label="Today's moves" className="h-fit rounded-[20px] border border-line bg-surface p-5 lg:sticky lg:top-24">
      <h2 className="text-section text-ink">Today&apos;s moves</h2>
      {loading ? <div className="mt-4 space-y-3"><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" /></div> : empty ? (
        <p className="mt-3 text-meta text-ink-3">Nothing to do right now.{arrived ? ` ${arrived} checked in today.` : ""}</p>
      ) : (
        <div className="mt-2 space-y-5">
          <Group id="arrivals" title="Arriving" count={d!.arrivals.length} icon={<ICheckIn className="h-4 w-4" />}>
            {d!.arrivals.map((b) => (
              <MoveRow key={b.id} name={b.guest_name} sub={`Room ${b.room_number}${b.arrival_time ? ` · ${hm12(b.arrival_time)}` : ""}`}
                warn={states.get(b.room_id) === "needs_you" ? "Room not clean yet" : null}
                action={canCheck ? <button onClick={() => sheets.openCheckIn(b.id)} className="press h-9 rounded-[10px] bg-brand-600 px-3.5 text-meta font-semibold text-white">Check in</button> : null} />
            ))}
          </Group>
          <Group id="departures" title="Leaving" count={d!.departures.length} icon={<ICheckOut className="h-4 w-4" />}>
            {d!.departures.map((b) => (
              <MoveRow key={b.id} name={b.guest_name} sub={`Room ${b.room_number}${b.check_out_time ? ` · by ${hm12(b.check_out_time)}` : ""}`}
                warn={canSeeMoney && owing(b) ? `${formatINR(owing(b))} to settle` : b.check_out < d!.today ? `Was due ${formatDate(b.check_out, { day: "numeric", month: "short" })}` : null}
                action={<span className="flex items-center gap-1.5">
                  {canSeeMoney && owing(b) && remind(b) ? <a href={remind(b)!} target="_blank" rel="noopener noreferrer" aria-label={`Send ${b.guest_name} a payment reminder on WhatsApp`} title="Payment reminder on WhatsApp" className="press flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#e8f8ee] text-[#128c4a]"><WhatsAppIcon /></a> : null}
                  <Link href={`/bookings/${b.id}?action=checkout`} className="press inline-flex h-9 items-center rounded-[10px] bg-brand-600 px-3.5 text-meta font-semibold text-white">Check out</Link>
                </span>} />
            ))}
          </Group>
          <Group title="To clean" count={toClean.length} icon={<IClean className="h-4 w-4" />}>
            {toClean.map((r) => (
              <MoveRow key={r.id} name={`Room ${r.number}`} sub={r.cleaning_status === "in_progress" ? "Cleaning now" : r.cleaning_status === "inspection" ? "Waiting for a check" : "Needs cleaning"}
                action={canClean ? <button onClick={() => markClean(r)} disabled={!online || busy === r.id} className="press h-9 rounded-[10px] border border-line-2 bg-surface px-3.5 text-meta font-semibold text-ink hover:bg-raised disabled:opacity-50">{busy === r.id ? "Saving…" : "Mark clean"}</button> : null} />
            ))}
          </Group>
          {arrived ? <p className="text-xs text-ink-3">{arrived} guest{arrived === 1 ? "" : "s"} checked in today.</p> : null}
        </div>
      )}
    </aside>
  );
}

function Group({ id, title, count, icon, children }: { id?: string; title: string; count: number; icon: React.ReactNode; children: React.ReactNode }) {
  if (!count) return null;
  return (
    <section id={id} aria-label={title}>
      <h3 className="mb-1 flex items-center gap-1.5 text-overline uppercase tracking-[0.08em] text-ink-3">{icon}{title} · {count}</h3>
      <ul className="divide-y divide-line">{children}</ul>
    </section>
  );
}

function MoveRow({ name, sub, warn, action }: { name: string; sub: string; warn?: string | null; action: React.ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-body font-semibold text-ink">{name}</p>
        <p className="truncate text-meta text-ink-3">{sub}</p>
        {warn ? <p className="text-xs font-semibold text-bad-700">{warn}</p> : null}
      </div>
      <div className="shrink-0">{action}</div>
    </li>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden fill="currentColor">
      <path d="M12 2.5a9.4 9.4 0 0 0-8.1 14.2L2.6 21.4l4.8-1.3A9.4 9.4 0 1 0 12 2.5zm0 17.2a7.8 7.8 0 0 1-4-1.1l-.3-.2-2.8.8.8-2.8-.2-.3A7.8 7.8 0 1 1 12 19.7zm4.3-5.8c-.2-.1-1.4-.7-1.6-.8-.2-.1-.4-.1-.5.1l-.7.9c-.1.2-.3.2-.5.1a6.4 6.4 0 0 1-3.2-2.8c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.7-1.7c-.2-.4-.4-.4-.5-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 4.9 4.9 0 0 0 1 2.6 11.2 11.2 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6a2.6 2.6 0 0 0 1.7-1.2 2.1 2.1 0 0 0 .1-1.2c0-.1-.2-.2-.4-.3z" />
    </svg>
  );
}

/** Shown when the property has no rooms yet, right after first-time setup. */
function FirstRun() {
  const isOwner = useUser()?.role === "owner";
  const steps = [
    { n: 1, t: "Add your rooms", s: "Room number, floor and AC / Non-AC price for each room.", href: "/rooms", cta: "Add rooms" },
    { n: 2, t: "Set your details and UPI", s: "Property name, phone, check-in times and your UPI ID for bills.", href: "/settings", cta: "Open settings" },
    { n: 3, t: "Add your staff", s: "Reception and housekeeping logins, each with their own password.", href: "/staff", cta: "Add staff" },
  ];
  return (
    <section aria-label="Getting started" className="rounded-card border border-line bg-surface p-5 shadow-card">
      <h2 className="text-card text-ink">Welcome to Alico Haven</h2>
      {isOwner ? (
        <ol className="mt-4 grid gap-3 md:grid-cols-3">
          {steps.map((x) => (
            <li key={x.n} className="flex flex-col rounded-lg bg-raised p-4">
              <span className="text-meta font-semibold text-ink-3">Step {x.n}</span>
              <span className="mt-1 text-body font-semibold text-ink">{x.t}</span>
              <span className="mt-1 flex-1 text-meta text-ink-2">{x.s}</span>
              <Link href={x.href} className="press mt-3 inline-flex h-9 w-fit items-center rounded-md bg-brand-600 px-3 text-button text-white hover:bg-brand-700">{x.cta}</Link>
            </li>
          ))}
        </ol>
      ) : <p className="mt-1 text-meta text-ink-2">The owner hasn&apos;t added any rooms yet.</p>}
    </section>
  );
}
