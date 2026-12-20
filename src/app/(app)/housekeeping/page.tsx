"use client";

import { useMemo, useState } from "react";
import { ArrowRight, Undo2, UserRound, CalendarClock, Wrench } from "lucide-react";
import { Skeleton, ErrorNote, EmptyState, Segmented, Button, useToast, cn } from "@/components/ui";
import { CachedNote } from "@/components/cached-note";
import { useCan } from "@/components/shell";
import { useApi, api, refreshAll, ApiError } from "@/lib/client/api";
import { formatDate, formatDateTime } from "@/lib/time";
import type { RoomView } from "@/app/api/rooms/route";

type Clean = RoomView["cleaning_status"];

const COLUMNS: { key: Clean; title: string; next?: { to: Clean; label: string }; back?: { to: Clean; label: string }; dot: string }[] = [
  { key: "needs_cleaning", title: "To clean", next: { to: "in_progress", label: "Start cleaning" }, dot: "bg-warn-500" },
  { key: "in_progress", title: "Cleaning", next: { to: "inspection", label: "Done, check it" }, back: { to: "needs_cleaning", label: "Not started" }, dot: "bg-plum-500" },
  { key: "inspection", title: "Check", next: { to: "ready", label: "Ready for guests" }, back: { to: "in_progress", label: "Needs more work" }, dot: "bg-info-500" },
  { key: "ready", title: "Ready", back: { to: "needs_cleaning", label: "Needs cleaning" }, dot: "bg-ok-500" },
];

/** What matters to whoever is cleaning: is someone arriving, is someone still inside. */
function situation(r: RoomView, today: string) {
  const o = r.occupant;
  if (r.status === "maintenance") return { text: r.maintenance_note ? `Out of service · ${r.maintenance_note}` : "Out of service", urgent: false, icon: Wrench, rank: 5 };
  if (o && o.status === "confirmed" && o.check_in <= today) return { text: `Guest arriving today${o.arrival_time ? ` at ${o.arrival_time}` : ""}`, urgent: true, icon: CalendarClock, rank: 0 };
  if (o && o.status === "checked_in" && o.check_out <= today) return { text: "Guest leaving today", urgent: false, icon: UserRound, rank: 1 };
  if (o && o.status === "checked_in") return { text: `Guest in room until ${formatDate(o.check_out, { day: "numeric", month: "short" })}`, urgent: false, icon: UserRound, rank: 2 };
  if (r.next_arrival) return { text: `Next guest ${formatDate(r.next_arrival.check_in, { weekday: "short", day: "numeric", month: "short" })}`, urgent: false, icon: CalendarClock, rank: 2 };
  return { text: "Empty, no guest booked", urgent: false, icon: null, rank: 4 };
}

export default function HousekeepingPage() {
  const canView = useCan("cleaning", "view");
  const canEdit = useCan("cleaning", "edit");
  const q = useApi<{ today: string; rooms: RoomView[] }>(canView ? "/api/rooms" : null);
  const [col, setCol] = useState<Clean>("needs_cleaning");
  const [busy, setBusy] = useState<number | null>(null);
  const toast = useToast();

  const today = q.data?.today ?? "";
  const grouped = useMemo(() => {
    const g = new Map<Clean, RoomView[]>(COLUMNS.map((c) => [c.key, []]));
    for (const r of q.data?.rooms ?? []) if (!r.archived) g.get(r.cleaning_status)!.push(r);
    for (const list of g.values()) list.sort((a, b) => situation(a, today).rank - situation(b, today).rank || a.number.localeCompare(b.number, undefined, { numeric: true }));
    return g;
  }, [q.data, today]);

  if (!canView) return <EmptyState title="Housekeeping isn't available for your account">Ask the owner to give you cleaning access.</EmptyState>;

  const move = async (r: RoomView, to: Clean) => {
    setBusy(r.id);
    try {
      await api(`/api/rooms/${r.id}/cleaning`, { method: "POST", body: { version: r.version, to } });
      toast(`Room ${r.number} moved to ${COLUMNS.find((c) => c.key === to)!.title}`);
      refreshAll();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Couldn't update the room. Try again.", "bad");
      q.reload();
    } finally {
      setBusy(null);
    }
  };

  const arrivingDirty = (q.data?.rooms ?? []).filter((r) => r.cleaning_status !== "ready" && situation(r, today).rank === 0);

  return (
    <div className="animate-rise space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div>
          <h1 className="font-display text-page lg:text-page-lg text-ink">Housekeeping</h1>
          <p className="text-meta text-ink-3">{today ? formatDate(today, { weekday: "long", day: "numeric", month: "long" }) : "\u00a0"}</p>
        </div>
        {q.data ? <p className="text-meta text-ink-2"><span className="tabular font-semibold text-ink">{grouped.get("ready")!.length}</span> of {q.data.rooms.filter((r) => !r.archived).length} rooms ready</p> : null}
      </header>
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !q.data ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      {arrivingDirty.length ? (
        <p className="flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-2 text-meta text-ink-2" role="status"><span className="h-2 w-2 shrink-0 rounded-full bg-bad-600" aria-hidden />
          Clean first: room{arrivingDirty.length === 1 ? "" : "s"} {arrivingDirty.map((r) => r.number).join(", ")} {arrivingDirty.length === 1 ? "has" : "have"} a guest arriving today.
        </p>
      ) : null}

      <div className="md:hidden">
        <Segmented ariaLabel="Cleaning column" value={col} onChange={setCol} className="w-full *:flex-1"
          options={COLUMNS.map((c) => ({ value: c.key, label: <span>{c.title} <span className="tabular text-ink-3">{grouped.get(c.key)!.length}</span></span> }))} />
      </div>

      <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((c) => {
          const list = grouped.get(c.key)!;
          return (
            <section key={c.key} aria-labelledby={`hk-${c.key}`} className={cn("min-w-0 rounded-lg border border-line bg-surface", col === c.key ? "block" : "hidden md:block")}>
              <h2 id={`hk-${c.key}`} className="flex items-center justify-between border-b border-line px-3 py-2 text-meta font-semibold text-ink"><span className="flex items-center gap-2"><span className={cn("h-2 w-2 rounded-full", c.dot)} aria-hidden />{c.title}</span><span className="tabular text-ink-3">{q.data ? list.length : ""}</span></h2>
              <ul className="space-y-2 p-2">
                {!q.data ? <li><Skeleton className="h-24" /></li> : list.length ? list.map((r) => {
                  const s = situation(r, today);
                  const Icon = s.icon;
                  return (
                    <li key={r.id} className={cn("rounded-md border bg-surface p-3", s.urgent ? "border-warn-500 shadow-[inset_3px_0_0_var(--color-warn-500)]" : "border-line")}>
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="tabular text-body font-semibold text-ink">Room {r.number}</p>
                        <p className="text-xs text-ink-3">{r.floor === 0 ? "Ground floor" : r.floor === 1 ? "First floor" : `Floor ${r.floor}`}</p>
                      </div>
                      <p className={cn("mt-0.5 flex items-center gap-1.5 text-meta", s.urgent ? "font-semibold text-warn-800" : "text-ink-2")}>
                        {Icon ? <Icon className="h-4 w-4 shrink-0" aria-hidden /> : null}{s.text}
                      </p>
                      {r.cleaning_at ? <p className="mt-0.5 text-xs text-ink-3">Updated {formatDateTime(r.cleaning_at)}{r.cleaning_by_name ? ` by ${r.cleaning_by_name}` : ""}</p> : null}
                      {canEdit ? (
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          {c.next ? <Button size="sm" className="flex-1" disabled={busy === r.id} onClick={() => move(r, c.next!.to)}>{c.next.label}<ArrowRight className="h-4 w-4" aria-hidden /></Button> : null}
                          {c.back ? <Button size="sm" variant="secondary" disabled={busy === r.id} onClick={() => move(r, c.back!.to)}><Undo2 className="h-4 w-4" aria-hidden />{c.back.label}</Button> : null}
                        </div>
                      ) : null}
                    </li>
                  );
                }) : <li className="px-1 py-1.5 text-meta text-ink-3">No rooms here.</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
