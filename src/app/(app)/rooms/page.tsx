"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Pencil, Wrench, Plus, Sparkles, ImagePlus, Trash2, Archive, LayoutGrid, ChevronLeft, ChevronRight } from "lucide-react";
import { cn, Card, Badge, Button, Dialog, Field, Input, Select, MoneyInput, Textarea, PageHeader, Skeleton, ErrorNote, Notice, useToast, Segmented, Checkbox } from "@/components/ui";
import { CleaningBadge, CLEAN_LABEL } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { useCan } from "@/components/shell";
import { useApi, api, refreshAll, ApiError, useOnline } from "@/lib/client/api";
import { formatINR, rupees, toPaise } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/time";
import type { RoomView } from "@/app/api/rooms/route";
import type { Settings, RoomLayout } from "@/lib/settings";
import { roomState, needsAction, ROOM_STATE, type RoomStateKey } from "@/lib/room-state";
import { type MapRoom } from "@/components/room-map/RoomMap";
import { FloorPlan, floorName } from "@/components/room-map/FloorPlan";
import { RoomPanel, RoomStateBadge } from "@/components/room-map/RoomPanel";
import { effectiveLayout } from "@/components/room-map/geometry";
import { roomAriaLabel } from "@/components/room-map/use-rooms";

type Cleaning = RoomView["cleaning_status"];

type View = "map" | "list";
type FloorPick = string; // "both" or a floor number

function useWide() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 1280px)");
    const on = () => setWide(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

export default function RoomsPage() {
  const [showArchived, setShowArchived] = useState(false);
  const q = useApi<{ today: string; rooms: RoomView[] }>(`/api/rooms${showArchived ? "?archived=1" : ""}`);
  const settings = useApi<Settings>("/api/settings");
  const canEdit = useCan("rooms", "edit");
  const canCreateRoom = useCan("rooms", "create");
  const canPriceRooms = useCan("pricing", "edit");
  const canLayout = useCan("settings", "edit");
  const canCreate = canCreateRoom && canPriceRooms;
  const [editing, setEditing] = useState<RoomView | null>(null);
  const [adding, setAdding] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [view, setView] = useState<View>("map");
  const [floorPick, setFloorPick] = useState<FloorPick>("both");
  const [filter, setFilter] = useState<RoomStateKey | "all">("all");
  const [selected, setSelected] = useState<number | null>(null);
  const wide = useWide();
  const rooms = q.data?.rooms ?? [];
  const active = rooms.filter((r) => !r.archived);
  const today = q.data?.today ?? "";
  const states = useMemo(() => new Map(active.map((r) => [r.id, roomState(r, today)])), [active, today]);
  const counts = useMemo(() => {
    const c = new Map<RoomStateKey, number>();
    states.forEach((k) => c.set(k, (c.get(k) ?? 0) + 1));
    return c;
  }, [states]);
  const needYou = [...states.values()].filter(needsAction).length;
  const layout = useMemo(() => effectiveLayout(active, settings.data?.layout), [active, settings.data?.layout]);
  const allFloors = [...new Set(active.map((r) => r.floor))].sort((a, b) => b - a);
  const floors = floorPick === "both" || !allFloors.includes(Number(floorPick)) ? allFloors : [Number(floorPick)];
  const effectivePick: FloorPick = floors.length > 1 ? "both" : (String(floors[0] ?? 0) as FloorPick);
  const dimmed = useMemo(() => new Set(filter === "all" ? [] : active.filter((r) => states.get(r.id) !== filter).map((r) => r.id)), [filter, active, states]);
  const selectedRoom = active.find((r) => r.id === selected) ?? null;

  // Keys 1 to 9 select that room on the map; Escape closes the panel. Not while typing or in a dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || t.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      if (e.key === "Escape") setSelected(null);
      if (/^[1-9]$/.test(e.key)) {
        const r = active.find((x) => Number(x.number) === Number(e.key));
        if (r) { setSelected(r.id); setView("map"); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, wide]);

  const mapRooms: MapRoom[] = active.map((r) => {
    const k = states.get(r.id)!;
    const sub = r.occupant ? r.occupant.guest_name : r.next_arrival ? `Next ${formatDate(r.next_arrival.check_in, { day: "numeric", month: "short" })}` : null;
    return { id: r.id, number: r.number, floor: r.floor, state: k, ariaLabel: roomAriaLabel(r, k), sub };
  });
  const shownFloors = floors.filter((f) => active.some((r) => r.floor === f));
  const floorLine = shownFloors.map((f) => {
    const list = active.filter((r) => r.floor === f);
    const n = list.filter((r) => needsAction(states.get(r.id)!)).length;
    return `${f === 0 ? "Ground" : "First"} floor, ${list.length} room${list.length === 1 ? "" : "s"}${n ? `, ${n} need${n === 1 ? "s" : ""} you` : ""}`;
  }).join(" · ");
  const floorSub = (f: number) => {
    const list = active.filter((r) => r.floor === f);
    const n = list.filter((r) => needsAction(states.get(r.id)!)).length;
    return `${list.length} room${list.length === 1 ? "" : "s"}${n ? ` · ${n} need${n === 1 ? "s" : ""} you` : ""}`;
  };

  return (
    <div className="animate-rise">
      <PageHeader
        title="Rooms"
        subtitle={q.data ? `${active.length} rooms · ${needYou ? `${needYou} need${needYou === 1 ? "s" : ""} you today` : "nothing needs you right now"}` : "\u00a0"}
        actions={
          <>
            <Segmented ariaLabel="View" value={view} onChange={setView} options={[{ value: "map", label: "Floor plan" }, { value: "list", label: "List" }]} />
            {canLayout && view === "map" ? <Button variant="secondary" onClick={() => setLayoutOpen(true)}><LayoutGrid className="h-4 w-4" /> Edit layout</Button> : null}
            {canCreate ? <Button variant="secondary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add room</Button> : null}
          </>
        }
      />
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !q.data ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      {!q.data ? (
        <Skeleton className="h-[420px] rounded-lg" />
      ) : view === "map" ? (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="-mx-4 flex min-w-0 basis-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:basis-0 sm:flex-1 sm:px-0 [&::-webkit-scrollbar]:hidden" role="radiogroup" aria-label="Show rooms">
              <Chip active={filter === "all"} onClick={() => setFilter("all")} label="All" count={active.length} />
              {(Object.keys(ROOM_STATE) as RoomStateKey[]).filter((k) => counts.get(k)).sort((x, y) => ROOM_STATE[x].order - ROOM_STATE[y].order).map((k) => (
                <Chip key={k} active={filter === k} onClick={() => setFilter(filter === k ? "all" : k)} label={ROOM_STATE[k].short} count={counts.get(k)!} urgent={k === "needs_you"} />
              ))}
            </div>
            {allFloors.length > 1 ? <Segmented ariaLabel="Floor" value={effectivePick} onChange={setFloorPick} options={[{ value: "both" as FloorPick, label: "All floors" }, ...[...allFloors].reverse().map((f) => ({ value: String(f) as FloorPick, label: floorName(f).replace(" floor", "") }))]} /> : null}
          </div>
          <div className="grid gap-4 *:min-w-0 xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="rounded-lg border border-line bg-surface p-2.5 sm:p-4">
              <FloorPlan rooms={mapRooms} layout={layout} floors={floors} selectedId={selected} onSelect={(id) => setSelected(id === selected && wide ? null : id)} dimmed={dimmed} compact={!wide} subtitle={floorSub} />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <p className="sr-only">{floorLine}</p>
                {!settings.data?.layout.confirmed ? (
                  <p className="text-meta text-ink-3">Layout not confirmed yet: rooms sit in number order.{canLayout ? <> <button onClick={() => setLayoutOpen(true)} className="font-semibold text-brand-700 underline-offset-2 hover:underline">Edit layout</button></> : null}</p>
                ) : null}
              </div>
              {!wide ? (
                <ul className="mt-2 divide-y divide-line">
                  {active.filter((r) => floors.includes(r.floor)).sort((a, b) => ROOM_STATE[states.get(a.id)!].order - ROOM_STATE[states.get(b.id)!].order).map((r) => (
                    <li key={r.id}>
                      <button onClick={() => setSelected(r.id)} className="flex min-h-14 w-full items-center gap-3 py-2 text-left">
                        <span className="w-9 text-[1.0625rem] font-semibold tabular text-ink">{r.number}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-body font-medium text-ink">{r.occupant ? r.occupant.guest_name : r.next_arrival ? `Next: ${r.next_arrival.guest_name}` : "No guest"}</span>
                          <span className="block text-xs text-ink-3">{r.occupant ? `Leaves ${r.occupant.check_out <= today ? "today" : formatDate(r.occupant.check_out, { day: "numeric", month: "short" })}` : r.next_arrival ? formatDate(r.next_arrival.check_in, { day: "numeric", month: "short" }) : CLEAN_LABEL[r.cleaning_status]}</span>
                        </span>
                        <RoomStateBadge state={states.get(r.id)!} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            {wide ? (
              <aside className="xl:sticky xl:top-[76px] xl:self-start">
                {selectedRoom ? (
                  <div key={selectedRoom.id} className="animate-side-in rounded-lg border border-line bg-surface p-5 shadow-[var(--shadow-raise)]">
                    <RoomPanel room={selectedRoom} state={states.get(selectedRoom.id)!} today={today} onClose={() => setSelected(null)} onEdit={canEdit ? () => setEditing(selectedRoom) : undefined} />
                  </div>
                ) : (
                  <NeedsList rooms={active} states={states} today={today} onPick={setSelected} />
                )}
              </aside>
            ) : null}
          </div>
          {!wide && selectedRoom ? (
            <Dialog open onOpenChange={(v) => !v && setSelected(null)} title={`Room ${selectedRoom.number}`}>
              <RoomPanel room={selectedRoom} state={states.get(selectedRoom.id)!} today={today} onEdit={canEdit ? () => { setEditing(selectedRoom); setSelected(null); } : undefined} />
            </Dialog>
          ) : null}
        </>
      ) : (
        <div className="space-y-7">
          {settings.data && !settings.data.stay.floorsConfirmed ? (
            <Notice tone="warn">Room numbers, floors and prices are starting values. The owner can confirm them in Admin &amp; settings once they match the building.</Notice>
          ) : null}
          {[...allFloors].reverse().map((floor) => {
            const list = active.filter((r) => r.floor === floor);
            if (!list.length) return null;
            return (
              <section key={floor} aria-labelledby={`floor-${floor}`}>
                <h2 id={`floor-${floor}`} className="mb-3 flex items-center gap-3 text-xs font-semibold text-ink-3">{floorName(floor)} <span className="font-medium normal-case tracking-normal text-ink-3">{list.length} rooms</span><span className="h-px flex-1 bg-line" aria-hidden /></h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {list.map((r) => <RoomCard key={r.id} room={r} today={today} canEdit={canEdit} onEdit={() => setEditing(r)} />)}
                </div>
              </section>
            );
          })}
          {showArchived && rooms.some((r) => r.archived) ? (
            <section>
              <h2 className="mb-3 text-sm font-semibold text-ink-2">Archived rooms</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {rooms.filter((r) => r.archived).map((r) => <RoomCard key={r.id} room={r} today={today} canEdit={canEdit} onEdit={() => setEditing(r)} />)}
              </div>
            </section>
          ) : null}
          {canEdit ? <Checkbox id="arch" checked={showArchived} onChange={setShowArchived} label="Show archived rooms" /> : null}
        </div>
      )}
      {editing ? <RoomDialog room={editing} onClose={() => setEditing(null)} /> : null}
      {adding ? <AddRoom onClose={() => setAdding(false)} /> : null}
      {layoutOpen && settings.data ? <LayoutDialog rooms={active} layout={layout} confirmed={settings.data.layout.confirmed} onClose={() => setLayoutOpen(false)} onSaved={settings.reload} /> : null}
    </div>
  );
}

function Chip({ active, onClick, label, count, urgent }: { active: boolean; onClick: () => void; label: string; count: number; urgent?: boolean }) {
  return (
    <button role="radio" aria-checked={active} onClick={onClick} className={cn("inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-meta font-semibold transition-colors", active ? "border-brand-600 bg-brand-600 text-white" : "border-line-2 bg-surface text-ink-2 hover:bg-raised")}>
      {label}
      <span className={cn("tabular min-w-5 rounded-full px-1.5 text-center text-xs", active ? "bg-white/20 text-white" : urgent ? "bg-terra-600 text-white" : "bg-sand-200 text-sand-700")}>{count}</span>
    </button>
  );
}

/** Right rail when no room is picked: the rooms that need someone today, most urgent first. */
function NeedsList({ rooms, states, today, onPick }: { rooms: RoomView[]; states: Map<number, RoomStateKey>; today: string; onPick: (id: number) => void }) {
  const list = rooms.filter((r) => needsAction(states.get(r.id)!)).sort((a, b) => ROOM_STATE[states.get(a.id)!].order - ROOM_STATE[states.get(b.id)!].order);
  return (
    <div className="rounded-xl border border-line bg-surface p-5">
      <p className="text-xs font-semibold text-ink-3">Rooms that need you</p>
      {list.length ? (
        <ul className="mt-3 divide-y divide-line">
          {list.map((r) => (
            <li key={r.id}>
              <button onClick={() => onPick(r.id)} className="flex w-full items-center gap-3 py-3 text-left hover:bg-raised">
                <span className="font-display w-9 text-[1.5rem] leading-none text-ink">{r.number}</span>
                <span className="min-w-0 flex-1 text-meta text-ink-2">{r.occupant ? r.occupant.guest_name : CLEAN_LABEL[r.cleaning_status]}{r.occupant && r.occupant.check_out <= today && r.occupant.status === "checked_in" ? " · leaves today" : ""}</span>
                <RoomStateBadge state={states.get(r.id)!} />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-body text-ink-2">Nothing needs you in the rooms right now.</p>}
      <p className="mt-4 text-xs text-ink-3">Pick a room on the map to see its guest, money and cleaning. Keys 1 to 7 pick a room; arrow keys move between rooms.</p>
    </div>
  );
}

/** Where each room sits on the map. Saved as one setting; nothing about bookings changes. */
function LayoutDialog({ rooms, layout, confirmed, onClose, onSaved }: { rooms: RoomView[]; layout: Record<string, RoomLayout>; confirmed: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState<Record<string, RoomLayout>>(() => JSON.parse(JSON.stringify(layout)));
  const [ok, setOk] = useState(confirmed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (id: number, patch: Partial<RoomLayout>) => setDraft((d) => ({ ...d, [id]: { ...d[id]!, ...patch } }));
  const move = (r: RoomView, delta: number) => {
    const l = draft[r.id]!;
    const peers = rooms.filter((x) => x.floor === r.floor && draft[x.id]!.side === l.side).sort((a, b) => draft[a.id]!.order - draft[b.id]!.order);
    const i = peers.findIndex((x) => x.id === r.id);
    const other = peers.at(i + delta);
    if (!other || i + delta < 0) return;
    const next = { ...draft };
    peers.forEach((x, j) => { next[x.id] = { ...next[x.id]!, order: j }; });
    next[r.id] = { ...next[r.id]!, order: i + delta };
    next[other.id] = { ...next[other.id]!, order: i };
    setDraft(next);
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/settings", { method: "PUT", body: { layout: { confirmed: ok, rooms: draft } } });
      toast("Room map layout saved");
      onSaved();
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Edit room map layout" description="Place each room as it is in the building. This only changes the picture; bookings and prices stay the same. To move a room to another floor, use its room details." wide
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save layout</Button></>}>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {[1, 0].map((floor) => {
        const list = rooms.filter((r) => r.floor === floor).sort((a, b) => (draft[a.id]!.side === draft[b.id]!.side ? draft[a.id]!.order - draft[b.id]!.order : draft[a.id]!.side === "back" ? -1 : 1));
        if (!list.length) return null;
        return (
          <section key={floor} className="mb-5">
            <h3 className="mb-2 text-xs font-semibold text-ink-3">{floor === 0 ? "Ground floor" : "First floor"}</h3>
            <ul className="divide-y divide-line rounded-lg border border-line">
              {list.map((r) => {
                const l = draft[r.id]!;
                return (
                  <li key={r.id} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 p-3 sm:grid-cols-[auto_auto_1fr_1fr_1fr]">
                    <span className="font-display w-10 text-[1.5rem] leading-none text-ink">{r.number}</span>
                    <span className="flex gap-1">
                      <Button size="icon" variant="ghost" aria-label={`Move room ${r.number} left`} onClick={() => move(r, -1)}><ChevronLeft className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" aria-label={`Move room ${r.number} right`} onClick={() => move(r, 1)}><ChevronRight className="h-4 w-4" /></Button>
                    </span>
                    <Select aria-label={`Room ${r.number} side of corridor`} value={l.side} onChange={(e) => set(r.id, { side: e.target.value as RoomLayout["side"], order: 99 })}>
                      <option value="back">Back row</option>
                      <option value="front">Front row, across the corridor</option>
                    </Select>
                    <Select aria-label={`Room ${r.number} size`} value={String(l.size)} onChange={(e) => set(r.id, { size: Number(e.target.value) as 1 | 2 })}>
                      <option value="1">Standard size</option>
                      <option value="2">Large</option>
                    </Select>
                    <Select aria-label={`Room ${r.number} beds`} value={l.bed} onChange={(e) => set(r.id, { bed: e.target.value as RoomLayout["bed"] })}>
                      <option value="double">Double bed</option>
                      <option value="twin">Twin beds</option>
                      <option value="family">Family (double and single)</option>
                    </Select>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <Checkbox id="layout-ok" checked={ok} onChange={setOk} label="This matches the building" description="Hides the 'layout not confirmed' note on the map." />
    </Dialog>
  );
}

const NEXT_CLEAN: Record<Cleaning, { to: Cleaning; label: string }[]> = {
  needs_cleaning: [{ to: "in_progress", label: "Start cleaning" }, { to: "ready", label: "Mark ready" }],
  in_progress: [{ to: "ready", label: "Mark ready" }, { to: "inspection", label: "Needs inspection" }],
  inspection: [{ to: "ready", label: "Mark ready" }, { to: "needs_cleaning", label: "Needs cleaning" }],
  ready: [{ to: "needs_cleaning", label: "Needs cleaning" }],
};

const ROOM_TILE: Record<string, string> = {
  ok: "bg-ok-50 text-ok-700",
  brand: "bg-brand-600 text-white",
  info: "bg-info-50 text-info-700",
  warn: "bg-warn-50 text-warn-700",
  neutral: "bg-sunken text-ink-2",
};

function RoomCard({ room: r, today, canEdit, onEdit }: { room: RoomView; today: string; canEdit: boolean; onEdit: () => void }) {
  const occ = r.occupant;
  const canClean = useCan("cleaning", "edit");
  const canBook = useCan("bookings", "create");
  const canSeeBookings = useCan("bookings", "view");
  const online = useOnline();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  let state: { label: string; tone: "ok" | "brand" | "info" | "warn" | "neutral" };
  if (r.archived) state = { label: "Archived", tone: "neutral" };
  else if (r.status === "maintenance") state = { label: "Maintenance", tone: "warn" };
  else if (occ?.status === "checked_in") state = { label: "Occupied", tone: "brand" };
  else if (occ) state = { label: "Reserved today", tone: "info" };
  else state = { label: "Available", tone: "ok" };

  const clean = async (to: Cleaning) => {
    setBusy(to);
    try {
      await api(`/api/rooms/${r.id}/cleaning`, { method: "POST", body: { version: r.version, to } });
      toast(`Room ${r.number}: ${CLEAN_LABEL[to]}`);
      refreshAll();
    } catch (e) {
      toast((e as ApiError).message, "bad");
      refreshAll();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="flex flex-col overflow-hidden transition-shadow hover:shadow-[var(--shadow-raise)]">
      <div className="flex items-start gap-3 p-4 pb-3">
        <span className={cn("flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg font-semibold", ROOM_TILE[state.tone])} aria-hidden>
          <span className="text-tiny font-semibold uppercase tracking-wide opacity-70">Room</span>
          <span className="tabular text-lg leading-5">{r.number}</span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="sr-only">Room {r.number}</p>
            <RoomStateBadge state={roomState(r, today)} />
          </div>
          <div className="mt-1.5"><CleaningBadge status={r.cleaning_status} /></div>
        </div>
      </div>
      <dl className="mx-4 grid grid-cols-2 overflow-hidden rounded-md border border-line text-center">
        <div className="px-2 py-2"><dt className="text-tiny font-semibold text-ink-3">AC</dt><dd className="tabular text-sm font-semibold text-ink">{formatINR(r.rate_ac_paise)}</dd></div>
        <div className="border-l border-line px-2 py-2"><dt className="text-tiny font-semibold text-ink-3">Non-AC</dt><dd className="tabular text-sm font-semibold text-ink">{formatINR(r.rate_nonac_paise)}</dd></div>
      </dl>
      <div className="mt-3 min-h-[44px] flex-1 px-4 text-sm">
        {occ ? (
          <Link href={canSeeBookings ? `/bookings/${occ.booking_id}` : "#"} onClick={canSeeBookings ? undefined : (e) => e.preventDefault()} aria-disabled={!canSeeBookings || undefined} className={cn("block rounded-md bg-brand-50/70 px-3 py-2 transition-colors", canSeeBookings ? "hover:bg-brand-50" : "cursor-default")}>
            <span className="block truncate font-medium">{occ.guest_name} <span className="font-normal text-ink-3">· {occ.ac ? "AC" : "Non-AC"}</span></span>
            <span className="block text-xs text-ink-3">{occ.status === "checked_in" ? "Leaves" : "Arriving, booked till"} {formatDate(occ.check_out, { day: "numeric", month: "short" })} · {occ.code}</span>
          </Link>
        ) : r.status === "maintenance" ? (
          <p className="flex items-center gap-1.5 text-warn-700"><Wrench className="h-4 w-4 shrink-0" /> {r.maintenance_note || "Not available for booking"}</p>
        ) : r.next_arrival ? (
          <p className="px-0.5 text-ink-3">Next: {r.next_arrival.guest_name}, {formatDate(r.next_arrival.check_in, { day: "numeric", month: "short" })}</p>
        ) : (
          <p className="text-ink-3">{r.description || "No upcoming bookings"}</p>
        )}
        {r.cleaning_by_name && r.cleaning_at ? <p className="mt-1.5 text-xs text-ink-3">Cleaning updated {formatDateTime(r.cleaning_at)} by {r.cleaning_by_name}</p> : null}
      </div>
      <div className="mt-4 space-y-2 border-t border-line bg-canvas/50 p-3">
      {canClean && !r.archived ? (
        <div className="grid grid-cols-2 gap-2 [&>*:only-child]:col-span-2">
          {NEXT_CLEAN[r.cleaning_status].map((n) => (
            <Button key={n.to} size="sm" className="w-full min-w-0" variant={n.to === "ready" ? "subtle" : "secondary"} onClick={() => clean(n.to)} loading={busy === n.to} disabled={!online || !!busy}>
              {n.to === "ready" ? <Sparkles className="h-3.5 w-3.5" /> : null} {n.label}
            </Button>
          ))}
        </div>
      ) : null}
      <div className="flex gap-2 empty:hidden">
        {canBook && r.status === "active" && !r.archived && !occ ? (
          <Link href={`/bookings/new?room=${r.id}&from=${today}`} className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-sm bg-brand-600 px-3 text-meta font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition-colors hover:bg-brand-700"><Plus className="h-3.5 w-3.5 stroke-[2.25]" /> Book</Link>
        ) : null}
        {canEdit ? (
          <Button size="sm" variant="secondary" onClick={onEdit} className="flex-1"><Pencil className="h-3.5 w-3.5" /> Details</Button>
        ) : null}
      </div>
      </div>
    </Card>
  );
}

function RoomDialog({ room, onClose }: { room: RoomView; onClose: () => void }) {
  const toast = useToast();
  const canPrice = useCan("pricing", "edit");
  const canArchive = useCan("rooms", "delete");
  const [tab, setTab] = useState<"details" | "photos" | "cleaning">("details");
  const [f, setF] = useState({
    number: room.number, floor: String(room.floor), description: room.description ?? "", ac: rupees(room.rate_ac_paise), nonac: rupees(room.rate_nonac_paise),
    status: room.status, note: room.maintenance_note ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const log = useApi<{ log: { id: number; from_status: string; to_status: string; reason: string | null; at: string; by_name: string | null; staff_id: string | null }[] }>(tab === "cleaning" ? `/api/rooms/${room.id}/cleaning` : null);

  const save = async () => {
    const ac = toPaise(f.ac), nonac = toPaise(f.nonac);
    if (!f.number.trim()) return setError("Enter a room number");
    if (!ac || ac < 100 || !nonac || nonac < 100) return setError("Enter both prices");
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ warning: string | null }>(`/api/rooms/${room.id}`, { method: "PATCH", body: { version: room.version, number: f.number.trim(), floor: Number(f.floor), description: f.description, rateAcPaise: ac, rateNonAcPaise: nonac, status: f.status, maintenanceNote: f.note } });
      toast(`Room ${f.number} saved`);
      refreshAll();
      if (r.warning) {
        setWarning(r.warning);
        setBusy(false);
      } else onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };

  const archive = async (archived: boolean) => {
    setBusy(true);
    try {
      await api(`/api/rooms/${room.id}/archive`, { method: "POST", body: { archived } });
      toast(archived ? `Room ${room.number} archived` : `Room ${room.number} restored`);
      refreshAll();
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={`Room ${room.number}`}
      description="Price changes apply to new bookings only. Existing bookings and bills keep their price."
      wide
      footer={
        tab === "details" ? (
          <>
            {canArchive ? <Button variant="danger" onClick={() => archive(!room.archived)} disabled={busy} className="sm:mr-auto"><Archive className="h-4 w-4" /> {room.archived ? "Restore room" : "Archive room"}</Button> : null}
            <Button variant="secondary" onClick={onClose}>Close</Button>
            <Button onClick={save} loading={busy}>Save room</Button>
          </>
        ) : <Button variant="secondary" onClick={onClose}>Close</Button>
      }
    >
      <Segmented ariaLabel="Section" className="mb-4 w-full" value={tab} onChange={setTab} options={[{ value: "details", label: "Details" }, { value: "photos", label: "Photos" }, { value: "cleaning", label: "Cleaning history" }]} />
      {tab === "details" ? (
        <div className="space-y-4">
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          {warning ? <Notice tone="warn">{warning}</Notice> : null}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Room number" htmlFor="rn" required><Input id="rn" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} maxLength={10} /></Field>
            <Field label="Floor" htmlFor="fl">
              <Select id="fl" value={f.floor} onChange={(e) => setF({ ...f, floor: e.target.value })}>
                <option value="0">Ground floor</option>
                <option value="1">First floor</option>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="AC price per night" htmlFor="rac" required hint={!canPrice ? "Only staff allowed to change prices can edit this" : undefined}><MoneyInput id="rac" value={f.ac} onChange={(v) => setF({ ...f, ac: v })} disabled={!canPrice} /></Field>
            <Field label="Non-AC price per night" htmlFor="rnac" required><MoneyInput id="rnac" value={f.nonac} onChange={(v) => setF({ ...f, nonac: v })} disabled={!canPrice} /></Field>
          </div>
          <Field label="Description" htmlFor="rd"><Input id="rd" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={300} placeholder="Optional, for example: double bed, balcony" /></Field>
          <Field label="Availability">
            <Segmented ariaLabel="Status" className="w-full" value={f.status} onChange={(v) => setF({ ...f, status: v })} options={[{ value: "active", label: "In service" }, { value: "maintenance", label: "Maintenance" }]} />
          </Field>
          {f.status === "maintenance" ? (
            <Field label="Maintenance note" htmlFor="mn"><Textarea id="mn" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={300} rows={2} placeholder="What needs fixing" /></Field>
          ) : null}
        </div>
      ) : tab === "photos" ? (
        <Photos room={room} />
      ) : (
        <div>
          {!log.data ? <Skeleton className="h-24" /> : log.data.log.length ? (
            <ol className="space-y-3">
              {log.data.log.map((l) => (
                <li key={l.id} className="text-sm">
                  <span>{CLEAN_LABEL[l.from_status]} → <strong>{CLEAN_LABEL[l.to_status]}</strong>{l.reason ? ` · ${l.reason}` : ""}</span>
                  <span className="block text-xs text-ink-3">{formatDateTime(l.at)}{l.by_name ? ` · ${l.by_name}${l.staff_id ? ` (${l.staff_id})` : ""}` : ""}</span>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-ink-3">No cleaning changes recorded yet.</p>}
        </div>
      )}
    </Dialog>
  );
}

function Photos({ room }: { room: RoomView }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("kind", "room_photo");
      fd.set("refId", String(room.id));
      fd.set("file", file);
      const res = await fetch("/api/files", { method: "POST", body: fd, credentials: "same-origin" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Upload failed");
      toast("Photo added");
      refreshAll();
    } catch (e) {
      toast((e as Error).message, "bad");
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    try {
      await api(`/api/files/${id}`, { method: "DELETE" });
      toast("Photo removed");
      refreshAll();
    } catch (e) {
      toast((e as ApiError).message, "bad");
    }
  };
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {room.photos.map((id) => (
          <div key={id} className="relative overflow-hidden rounded-md border border-line">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/files/${id}`} alt={`Room ${room.number}`} className="aspect-[4/3] w-full object-cover" />
            <button onClick={() => remove(id)} className="absolute right-2 top-2 rounded-md bg-white/90 p-1.5 text-bad-700 shadow" aria-label="Remove photo"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
      {room.photos.length < 4 ? (
        <label className="flex h-11 cursor-pointer items-center lg:h-9 justify-center gap-2 rounded-md border border-dashed border-line-2 text-sm font-medium text-ink-2 hover:bg-canvas">
          <ImagePlus className="h-4 w-4" /> {busy ? "Uploading…" : "Add photo (JPEG, PNG or WebP, up to 2 MB)"}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      ) : <p className="text-sm text-ink-3">A room can have up to 4 photos.</p>}
    </div>
  );
}

function AddRoom({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ number: "", floor: "0", description: "", ac: "2000", nonac: "1500" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const ac = toPaise(f.ac), nonac = toPaise(f.nonac);
    if (!f.number.trim() || !ac || !nonac) return setError("Enter the room number and both prices");
    setBusy(true);
    try {
      await api("/api/rooms", { method: "POST", body: { number: f.number.trim(), floor: Number(f.floor), description: f.description, rateAcPaise: ac, rateNonAcPaise: nonac } });
      toast(`Room ${f.number} added`);
      refreshAll();
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Add a room" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Add room</Button></>}>
      <div className="space-y-4">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Room number" htmlFor="nr" required><Input id="nr" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} maxLength={10} /></Field>
          <Field label="Floor" htmlFor="nf"><Select id="nf" value={f.floor} onChange={(e) => setF({ ...f, floor: e.target.value })}><option value="0">Ground floor</option><option value="1">First floor</option></Select></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="AC price" htmlFor="nac" required><MoneyInput id="nac" value={f.ac} onChange={(v) => setF({ ...f, ac: v })} /></Field>
          <Field label="Non-AC price" htmlFor="nnac" required><MoneyInput id="nnac" value={f.nonac} onChange={(v) => setF({ ...f, nonac: v })} /></Field>
        </div>
        <Field label="Description" htmlFor="nd"><Input id="nd" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={300} /></Field>
      </div>
    </Dialog>
  );
}
