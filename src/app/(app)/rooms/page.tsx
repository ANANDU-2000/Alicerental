"use client";

import Link from "next/link";
import { useState } from "react";
import { Pencil, Wrench, Plus, Sparkles, ImagePlus, Trash2, Archive } from "lucide-react";
import { cn, Card, Badge, Button, Dialog, Field, Input, Select, MoneyInput, Textarea, PageHeader, Skeleton, ErrorNote, Notice, useToast, Segmented, Checkbox } from "@/components/ui";
import { CleaningBadge, CLEAN_LABEL } from "@/components/booking-bits";
import { CachedNote } from "@/components/cached-note";
import { useCan } from "@/components/shell";
import { useApi, api, refreshAll, ApiError, useOnline } from "@/lib/client/api";
import { formatINR, rupees, toPaise } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/time";
import type { RoomView } from "@/app/api/rooms/route";
import type { Settings } from "@/lib/settings";

type Cleaning = RoomView["cleaning_status"];

export default function RoomsPage() {
  const [showArchived, setShowArchived] = useState(false);
  const q = useApi<{ today: string; rooms: RoomView[] }>(`/api/rooms${showArchived ? "?archived=1" : ""}`);
  const settings = useApi<Settings>("/api/settings");
  const canEdit = useCan("rooms", "edit");
  const canCreateRoom = useCan("rooms", "create");
  const canPriceRooms = useCan("pricing", "edit");
  const canCreate = canCreateRoom && canPriceRooms;
  const [editing, setEditing] = useState<RoomView | null>(null);
  const [adding, setAdding] = useState(false);
  const rooms = q.data?.rooms ?? [];
  const active = rooms.filter((r) => !r.archived);

  return (
    <div className="animate-rise">
      <PageHeader
        title="Rooms"
        subtitle={q.data ? (() => { const n = active.filter((r) => r.cleaning_status !== "ready").length; return `${active.length} rooms · ${n} ${n === 1 ? "needs" : "need"} cleaning`; })() : "\u00a0"}
        actions={canCreate ? <Button variant="secondary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add room</Button> : null}
      />
      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {settings.data && !settings.data.stay.floorsConfirmed ? (
        <Notice tone="warn" className="mb-4">Room numbers, floors and prices are starting values. The owner can confirm them in Admin &amp; settings once they match the building.</Notice>
      ) : null}
      {q.error && !q.data ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      {!q.data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-48 rounded-lg" />)}</div>
      ) : (
        <div className="space-y-7">
          {[0, 1].map((floor) => {
            const list = active.filter((r) => r.floor === floor);
            if (!list.length) return null;
            return (
              <section key={floor} aria-labelledby={`floor-${floor}`}>
                <h2 id={`floor-${floor}`} className="mb-3 flex items-center gap-3 text-meta font-semibold uppercase tracking-[0.06em] text-ink-2">{floor === 0 ? "Ground floor" : "First floor"} <span className="font-medium normal-case tracking-normal text-ink-3">{list.length} rooms</span><span className="h-px flex-1 bg-line" aria-hidden /></h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {list.map((r) => <RoomCard key={r.id} room={r} today={q.data!.today} canEdit={canEdit} onEdit={() => setEditing(r)} />)}
                </div>
              </section>
            );
          })}
          {showArchived && rooms.some((r) => r.archived) ? (
            <section>
              <h2 className="mb-3 text-sm font-semibold text-ink-2">Archived rooms</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {rooms.filter((r) => r.archived).map((r) => <RoomCard key={r.id} room={r} today={q.data!.today} canEdit={canEdit} onEdit={() => setEditing(r)} />)}
              </div>
            </section>
          ) : null}
          {canEdit ? <Checkbox id="arch" checked={showArchived} onChange={setShowArchived} label="Show archived rooms" /> : null}
        </div>
      )}
      {editing ? <RoomDialog room={editing} onClose={() => setEditing(null)} /> : null}
      {adding ? <AddRoom onClose={() => setAdding(false)} /> : null}
    </div>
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
            <Badge tone={state.tone}>{state.label}</Badge>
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
