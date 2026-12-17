"use client";

import Link from "next/link";
import { useState } from "react";
import { Pencil, Wrench } from "lucide-react";
import { Card, Badge, Button, Dialog, Field, Input, Select, MoneyInput, Textarea, PageHeader, Skeleton, ErrorNote, useToast, Segmented } from "@/components/ui";
import { CachedNote } from "@/components/cached-note";
import { useUser } from "@/components/shell";
import { useApi, api, refreshAll, ApiError } from "@/lib/client/api";
import { formatINR, rupees, toPaise } from "@/lib/money";
import { formatDate } from "@/lib/time";
import type { RoomView } from "@/app/api/rooms/route";

export default function RoomsPage() {
  const q = useApi<{ today: string; rooms: RoomView[] }>("/api/rooms");
  const user = useUser();
  const [editing, setEditing] = useState<RoomView | null>(null);
  const rooms = q.data?.rooms ?? [];
  const floors = [
    { floor: 0, label: "Ground floor" },
    { floor: 1, label: "First floor" },
  ];

  return (
    <div className="animate-fade-in">
      <PageHeader title="Rooms" subtitle={q.data ? `${rooms.length} rooms · prices per ${"night"}` : "\u00a0"} />
      <CachedNote show={q.fromCache} at={q.cachedAt} />
      {q.error && !q.data ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      {!q.data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-40 rounded-[14px]" />)}</div>
      ) : (
        <div className="space-y-7">
          {floors.map(({ floor, label }) => {
            const list = rooms.filter((r) => r.floor === floor);
            if (!list.length) return null;
            return (
              <section key={floor} aria-labelledby={`floor-${floor}`}>
                <h2 id={`floor-${floor}`} className="mb-3 text-sm font-semibold text-ink-2">{label} <span className="font-normal text-ink-3">· {list.length} rooms</span></h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {list.map((r) => <RoomCard key={r.id} room={r} today={q.data!.today} canEdit={user?.role === "owner"} onEdit={() => setEditing(r)} />)}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {editing ? <EditRoom room={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function RoomCard({ room: r, today, canEdit, onEdit }: { room: RoomView; today: string; canEdit: boolean; onEdit: () => void }) {
  const occ = r.occupant;
  let state: { label: string; tone: "ok" | "brand" | "info" | "warn" };
  if (r.status === "maintenance") state = { label: "Maintenance", tone: "warn" };
  else if (occ?.status === "checked_in") state = { label: "Occupied", tone: "brand" };
  else if (occ) state = { label: "Arriving today", tone: "info" };
  else state = { label: "Available", tone: "ok" };

  return (
    <Card className="flex flex-col p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-lg font-semibold leading-tight">Room {r.number}</p>
          <p className="mt-0.5 text-sm text-ink-3">{r.type === "AC" ? "AC" : "Non-AC"} · <span className="tabular">{formatINR(r.rate_paise)}</span></p>
        </div>
        <Badge tone={state.tone}>{state.label}</Badge>
      </div>
      <div className="mt-3 min-h-[44px] flex-1 text-sm">
        {occ ? (
          <Link href={`/bookings/${occ.booking_id}`} className="block rounded-lg bg-canvas px-3 py-2 hover:bg-line/60">
            <span className="block truncate font-medium">{occ.guest_name}</span>
            <span className="block text-xs text-ink-3">{occ.status === "checked_in" ? "Leaves" : "Booked till"} {formatDate(occ.check_out, { day: "numeric", month: "short" })} · {occ.code}</span>
          </Link>
        ) : r.next_arrival ? (
          <p className="px-0.5 text-ink-3">Next: {r.next_arrival.guest_name}, {formatDate(r.next_arrival.check_in, { day: "numeric", month: "short" })}</p>
        ) : r.status === "maintenance" ? (
          <p className="flex items-center gap-1.5 text-warn-700"><Wrench className="h-4 w-4" /> {r.notes || "Not available for booking"}</p>
        ) : (
          <p className="text-ink-3">No upcoming bookings</p>
        )}
      </div>
      <div className="mt-3 flex gap-2">
        {r.status === "active" && !occ ? (
          <Link href={`/bookings/new?room=${r.id}&from=${today}`} className="inline-flex h-9 flex-1 items-center justify-center rounded-lg bg-brand-50 px-3 text-sm font-medium text-brand-700 hover:bg-brand-100">Book</Link>
        ) : null}
        {canEdit ? (
          <Button size="sm" variant="secondary" onClick={onEdit} className={r.status === "active" && !occ ? "" : "flex-1"}>
            <Pencil className="h-3.5 w-3.5" /> Edit
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

function EditRoom({ room, onClose }: { room: RoomView; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ number: room.number, floor: String(room.floor), type: room.type, rate: rupees(room.rate_paise), status: room.status, notes: room.notes ?? "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ratePaise = toPaise(f.rate);

  const save = async () => {
    if (!f.number.trim()) return setError("Enter a room number");
    if (!ratePaise || ratePaise < 100) return setError("Enter a valid price");
    setBusy(true);
    setError(null);
    try {
      await api(`/api/rooms/${room.id}`, { method: "PATCH", body: { version: room.version, number: f.number.trim(), floor: Number(f.floor), type: f.type, ratePaise, status: f.status, notes: f.notes } });
      toast(`Room ${f.number} saved`);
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
      title={`Edit room ${room.number}`}
      description="Price changes apply to new bookings. Existing bookings keep the price they were booked at."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy}>Save room</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Room number" htmlFor="rn" required>
            <Input id="rn" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} maxLength={10} />
          </Field>
          <Field label="Floor" htmlFor="fl">
            <Select id="fl" value={f.floor} onChange={(e) => setF({ ...f, floor: e.target.value })}>
              <option value="0">Ground floor</option>
              <option value="1">First floor</option>
            </Select>
          </Field>
        </div>
        <Field label="Room type">
          <Segmented ariaLabel="Room type" className="w-full" value={f.type} onChange={(v) => setF({ ...f, type: v })} options={[{ value: "AC", label: "AC" }, { value: "NON_AC", label: "Non-AC" }]} />
        </Field>
        <Field label="Price per night" htmlFor="rate" required>
          <MoneyInput id="rate" value={f.rate} onChange={(v) => setF({ ...f, rate: v })} />
        </Field>
        <Field label="Status">
          <Segmented ariaLabel="Status" className="w-full" value={f.status} onChange={(v) => setF({ ...f, status: v })} options={[{ value: "active", label: "In service" }, { value: "maintenance", label: "Maintenance" }]} />
        </Field>
        <Field label="Notes" htmlFor="notes" hint="Optional, for example what needs repair.">
          <Textarea id="notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={200} rows={2} />
        </Field>
      </div>
    </Dialog>
  );
}
