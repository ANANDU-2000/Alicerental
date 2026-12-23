"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Sheet, Button, Input, Textarea, MoneyInput, Segmented, Notice, Skeleton, useToast, cn } from "@/components/ui";
import { useCan } from "@/components/shell";
import { RoomPanel } from "@/components/room-map/RoomPanel";
import { UpiQrDialog } from "@/components/payment-dialog";
import { useRoomMap } from "@/components/room-map/use-rooms";
import { SheetsCtx, type BookingInit } from "./context";
import { CollectSheet, PickSheet, PickTile, BigButton, type PickKind } from "./pos";
import type { BookingListItem } from "@/components/booking-bits";
import { ICamera, ICheck, IClose, IChevronDown, IDoc, IGlobe, IIdCard } from "@/components/icons";
import { useApi, api, refreshAll, newRef, uploadFile, useOnline, ApiError } from "@/lib/client/api";
import { billableUnits, charges, extraGuestCount } from "@/lib/pricing";
import { formatINR, toPaise, rupees } from "@/lib/money";
import { addDays, daysBetween, formatDate, isDate, todayIST } from "@/lib/time";
import type { Settings } from "@/lib/settings";

type Open = { kind: "booking"; init: BookingInit; key: number } | { kind: "checkin"; id: number; key: number } | { kind: "room"; id: number; key: number }
  | { kind: "collect"; id: number; key: number } | { kind: "pick"; pick: PickKind; list: BookingListItem[]; key: number } | null;

/** Holds the one open front-desk sheet. Lives in the app shell, so any page can open one. */
export function SheetsProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<Open>(null);
  const canBook = useCan("bookings", "create");
  const api_ = useMemo(() => ({
    openBooking: (init: BookingInit = {}) => setOpen({ kind: "booking", init, key: Date.now() }),
    openCheckIn: (id: number) => setOpen({ kind: "checkin", id, key: Date.now() }),
    openRoom: (id: number) => setOpen({ kind: "room", id, key: Date.now() }),
    openCollect: (id: number) => setOpen({ kind: "collect", id, key: Date.now() }),
    openPick: (pick: PickKind, list: BookingListItem[]) => setOpen({ kind: "pick", pick, list, key: Date.now() }),
  }), []);
  useEffect(() => {
    const on = () => { if (canBook) api_.openBooking(); };
    window.addEventListener("ah:new-booking", on);
    return () => window.removeEventListener("ah:new-booking", on);
  }, [api_, canBook]);
  const close = () => setOpen(null);
  return (
    <SheetsCtx.Provider value={api_}>
      {children}
      {open?.kind === "booking" ? <BookingSheet key={open.key} init={open.init} onClose={close} onCheckIn={api_.openCheckIn} onCollect={api_.openCollect} /> : null}
      {open?.kind === "checkin" ? <CheckInSheet key={open.key} id={open.id} onClose={close} /> : null}
      {open?.kind === "room" ? <RoomSheet key={open.key} id={open.id} onClose={close} /> : null}
      {open?.kind === "collect" ? <CollectSheet key={open.key} id={open.id} onClose={close} /> : null}
      {open?.kind === "pick" ? <PickSheet key={open.key} kind={open.pick} list={open.list} onClose={close} onPick={(b) => open.pick === "checkin" ? api_.openCheckIn(b.id) : api_.openCollect(b.id)} /> : null}
    </SheetsCtx.Provider>
  );
}

/* ---------- Room ---------- */

function RoomSheet({ id, onClose }: { id: number; onClose: () => void }) {
  const map = useRoomMap(true);
  const room = map.rooms.find((r) => r.id === id);
  return (
    <Sheet open onOpenChange={(v) => !v && onClose()} title={room ? `Room ${room.number}` : "Room"} label="Room">
      {!room ? <Skeleton className="h-40" /> : <RoomPanel room={room} state={map.states.get(room.id)!} today={map.today} onAction={onClose} hideTitle />}
    </Sheet>
  );
}

/* ---------- New booking ---------- */

interface AvailRoom { id: number; number: string; floor: number; rate_ac_paise: number; rate_nonac_paise: number; available: boolean; cleaning_status: string }

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center justify-between py-2">
      <span className="text-body text-ink">{label}</span>
      <span className="flex items-center rounded-full bg-sunken p-0.5">
        <button type="button" className="press flex h-8 w-8 items-center justify-center rounded-full text-lg text-ink-2 disabled:opacity-30" disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`Fewer ${label.toLowerCase()}`}>−</button>
        <span className="tabular w-7 text-center text-body font-semibold" aria-live="polite">{value}</span>
        <button type="button" className="press flex h-8 w-8 items-center justify-center rounded-full text-lg text-ink-2 disabled:opacity-30" disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`More ${label.toLowerCase()}`}>+</button>
      </span>
    </div>
  );
}

function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return <label htmlFor={htmlFor} className="mb-1.5 block text-meta font-semibold text-ink-2">{children}</label>;
}

function BookingSheet({ init, onClose, onCheckIn, onCollect }: { init: BookingInit; onClose: () => void; onCheckIn: (id: number) => void; onCollect: (id: number) => void }) {
  const today = todayIST();
  const start = init.from && isDate(init.from) && init.from >= today ? init.from : today;
  const [checkIn, setCheckIn] = useState(start);
  const [checkOut, setCheckOut] = useState(addDays(start, 1));
  const [roomId, setRoomId] = useState<number | null>(init.roomId ?? null);
  const [ac, setAc] = useState(true);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [more, setMore] = useState(false);
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [arrival, setArrival] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [company, setCompany] = useState("");
  const [gstin, setGstin] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: number; code: string; today: boolean; room: string } | null>(null);
  const ref = useRef(newRef());
  const online = useOnline();
  const toast = useToast();
  const canCheck = useCan("checkin", "edit");
  const canPay = useCan("payments", "create");
  const nameRef = useRef<HTMLInputElement>(null);

  const datesOk = isDate(checkIn) && isDate(checkOut) && checkOut > checkIn;
  const avail = useApi<{ rooms: AvailRoom[] }>(datesOk ? `/api/availability?from=${checkIn}&to=${checkOut}` : null);
  const settings = useApi<Settings>("/api/settings");
  const free = (avail.data?.rooms ?? []).filter((r) => r.available);
  const room = free.find((r) => r.id === roomId) ?? null;
  // A room picked on Today that isn't free for these dates is dropped, so nobody books a taken room.
  useEffect(() => { if (avail.data && roomId && !free.some((r) => r.id === roomId)) setRoomId(null); }, [avail.data, roomId, free]);
  const rate = room ? (ac ? room.rate_ac_paise : room.rate_nonac_paise) : null;
  const stay = settings.data?.stay;
  const pricing = settings.data?.pricing;
  const quote = useMemo(() => {
    if (!datesOk || !stay || !pricing || rate === null) return null;
    const units = billableUnits({ mode: stay.billingMode, checkIn, checkOut, checkInTime: stay.checkInTime, checkOutTime: stay.checkOutTime, graceMinutes: stay.graceMinutes });
    const extraGuests = extraGuestCount(adults, pricing.baseOccupancy, 0);
    return { units, ...charges({ ratePaise: rate, units, extraBeds: 0, bedRatePaise: pricing.extraBedPaise, extraGuests, guestRatePaise: pricing.extraGuestPaise, extraPaise: 0, discountPaise: 0 }) };
  }, [datesOk, stay, pricing, rate, checkIn, checkOut, adults]);
  const nights = datesOk ? daysBetween(checkIn, checkOut) : 0;
  const unit = stay?.billingMode === "hours24" ? "day" : "night";

  const save = async () => {
    const e: Record<string, string> = {};
    if (!datesOk) e.dates = "Choose a check-out after check-in";
    if (!roomId) e.room = "Choose a room";
    if (!name.trim()) e.name = "Enter the guest's name";
    if (phone.trim() && !/^[0-9+ -]{6,20}$/.test(phone.trim())) e.phone = "Enter a valid phone number";
    if (gstin.trim() && !/^[0-9A-Z]{15}$/.test(gstin.trim().toUpperCase())) e.gstin = "GSTIN has 15 letters and numbers";
    setErrors(e);
    if (Object.keys(e).length) { if (e.name) nameRef.current?.focus(); return; }
    setBusy(true);
    setServerError(null);
    try {
      const res = await api<{ id: number; code: string }>("/api/bookings", {
        method: "POST",
        body: {
          clientRef: ref.current, source: checkIn === today ? "walk_in" : "reservation", roomId, ac, checkIn, checkOut,
          guestName: name.trim(), guestPhone: phone.trim() || null, adults, children, extraBeds: 0,
          arrivalTime: arrival || null, guestAddress: address || null, notes: notes || null,
          companyName: company || null, companyGstin: gstin.trim().toUpperCase() || null,
        },
      });
      refreshAll();
      setDone({ id: res.id, code: res.code, today: checkIn === today, room: room?.number ?? "" });
    } catch (err) {
      const x = err as ApiError;
      setServerError(x.status === 0 ? "The connection dropped. Try again." : x.message);
      if (x.code === "overlap") avail.reload();
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Sheet open onOpenChange={(v) => !v && onClose()} title="Booked" label="Booking saved"
        footer={
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            {done.today && canCheck ? <BigButton tone="checkin" className="h-14 sm:flex-1" onClick={() => onCheckIn(done.id)}>Check in now</BigButton> : null}
            {canPay ? <BigButton tone="collect" className="h-14 sm:flex-1" onClick={() => onCollect(done.id)}>Take payment</BigButton> : null}
            <Link href={`/bookings/${done.id}`} onClick={onClose} className="press inline-flex h-14 w-full items-center justify-center rounded-[14px] border-2 border-line-2 bg-surface px-4 text-[1rem] font-bold text-ink hover:bg-raised sm:flex-1">Open booking</Link>
          </div>
        }>
        <div className="flex flex-col items-center py-6 text-center animate-fade-in">
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-ok-50 text-ok-700 animate-pop"><ICheck className="h-10 w-10" /></span>
          <p className="mt-4 font-display text-xl text-ink">{name.trim()}</p>
          <p className="mt-1 text-body text-ink-2">Room {done.room} · {formatDate(checkIn, { day: "numeric", month: "short" })} to {formatDate(checkOut, { day: "numeric", month: "short" })}</p>
          <p className="mt-1 text-meta text-ink-3">Booking {done.code}{done.today ? ". The ID photo and payment are taken at check-in." : ""}</p>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet open onOpenChange={(v) => !v && onClose()} title="New booking" label="New booking"
      footer={
        <div>
          {quote ? (
            <p className="mb-3 flex items-baseline justify-between text-meta text-ink-2">
              <span>{nights} {unit}{nights === 1 ? "" : "s"} × {formatINR(rate ?? 0)}{quote.guestCharge ? " + extra guest" : ""}</span>
              <span className="tabular text-lg font-semibold text-ink">{formatINR(quote.total)}</span>
            </p>
          ) : null}
          <Button size="lg" className="h-14 w-full rounded-[14px] text-[1.0625rem]" onClick={save} loading={busy} disabled={!online}>Save booking</Button>
          {!online ? <p className="mt-2 text-center text-xs text-ink-3">You&apos;re offline. <Link href="/bookings/new" className="font-semibold text-brand-700 underline" onClick={onClose}>Save a draft instead</Link></p> : null}
        </div>
      }>
      <div className="space-y-5">
        {serverError ? <Notice tone="bad">{serverError}</Notice> : null}
        <div>
          <Label>Dates</Label>
          <div className="flex items-center gap-2 rounded-lg bg-sunken p-1.5">
            <input aria-label="Check-in date" type="date" min={today} value={checkIn} onChange={(e) => { const v = e.target.value; setCheckIn(v); if (isDate(v) && (!isDate(checkOut) || checkOut <= v)) setCheckOut(addDays(v, 1)); }} className="h-10 min-w-0 flex-1 rounded-md bg-surface px-2.5 text-body font-semibold text-ink shadow-[var(--shadow-raise)] focus:outline-none focus:ring-2 focus:ring-brand-500/30" />
            <span className="text-ink-3" aria-hidden>→</span>
            <input aria-label="Check-out date" type="date" min={isDate(checkIn) ? addDays(checkIn, 1) : today} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} className="h-10 min-w-0 flex-1 rounded-md bg-surface px-2.5 text-body font-semibold text-ink shadow-[var(--shadow-raise)] focus:outline-none focus:ring-2 focus:ring-brand-500/30" />
          </div>
          <p className={cn("mt-1.5 text-xs", errors.dates ? "text-bad-700" : "text-ink-3")}>{errors.dates ?? (datesOk ? `${nights} ${unit}${nights === 1 ? "" : "s"}` : "")}</p>
          {isDate(checkIn) ? (
            <div role="radiogroup" aria-label={`How many ${unit}s`} className="mt-2 grid grid-cols-6 gap-1.5">
              {[1, 2, 3, 4, 5, 7].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={nights === n} aria-label={`${n} ${unit}${n === 1 ? "" : "s"}`} onClick={() => setCheckOut(addDays(checkIn, n))}
                  className={cn("press h-12 rounded-[12px] border-2 text-lg font-bold tabular transition-colors", nights === n ? "border-[#2563D9] bg-[#EAF1FE] text-[#2563D9]" : "border-line bg-surface text-ink hover:border-line-2")}>{n}</button>
              ))}
            </div>
          ) : null}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-meta font-semibold text-ink-2">Room{datesOk && avail.data ? ` · ${free.length} free` : ""}</span>
            <Segmented ariaLabel="AC or Non-AC" value={ac ? "ac" : "nonac"} onChange={(x) => setAc(x === "ac")} options={[{ value: "ac", label: "AC" }, { value: "nonac", label: "Non-AC" }]} className="w-40" />
          </div>
          {!datesOk ? null : !avail.data ? <Skeleton className="h-16" /> : free.length === 0 ? (
            <Notice tone="warn">No rooms are free for these dates.</Notice>
          ) : (
            <div role="radiogroup" aria-label="Free rooms" className="grid grid-cols-3 gap-2">
              {free.map((r) => {
                const sel = r.id === roomId;
                const price = ac ? r.rate_ac_paise : r.rate_nonac_paise;
                return (
                  <button key={r.id} type="button" role="radio" aria-checked={sel} onClick={() => { setRoomId(r.id); setErrors((x) => ({ ...x, room: "" })); }}
                    className={cn("press relative flex min-h-[78px] flex-col items-start justify-between rounded-[16px] border-2 px-3.5 py-3 text-left transition-colors", sel ? "border-[#2563D9] bg-[#EAF1FE]" : "border-line bg-surface hover:border-line-2")}>
                    <span className={cn("text-2xl font-bold leading-7 tracking-[-0.02em] tabular", sel ? "text-[#2563D9]" : "text-ink")}><span className="sr-only">Room </span>{r.number}</span>
                    <span className="text-xs text-ink-3">{price ? formatINR(price) : "No price"}</span>
                    {r.cleaning_status !== "ready" && r.id && checkIn === today ? <span className="mt-0.5 text-[11px] font-semibold text-warn-700">To clean</span> : null}
                    {sel ? <ICheck className="absolute right-2.5 top-2.5 h-5 w-5 text-[#2563D9]" /> : null}
                  </button>
                );
              })}
            </div>
          )}
          {errors.room ? <p className="mt-1.5 text-xs text-bad-700">{errors.room}</p> : null}
        </div>

        <div className="space-y-3">
          <div>
            <Label htmlFor="bk-name">Guest name</Label>
            <Input ref={nameRef} id="bk-name" value={name} onChange={(e) => { setName(e.target.value); setErrors((x) => ({ ...x, name: "" })); }} autoComplete="off" maxLength={100} aria-invalid={!!errors.name || undefined} placeholder="Full name" />
            {errors.name ? <p className="mt-1 text-xs text-bad-700">{errors.name}</p> : null}
          </div>
          <div>
            <Label htmlFor="bk-phone">Phone</Label>
            <Input id="bk-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} aria-invalid={!!errors.phone || undefined} placeholder="+91" />
            {errors.phone ? <p className="mt-1 text-xs text-bad-700">{errors.phone}</p> : null}
          </div>
        </div>

        <div className="rounded-lg border border-line">
          <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} className="flex w-full items-center justify-between px-4 py-3 text-left">
            <span className="text-body font-semibold text-ink">More details</span>
            <span className="flex items-center gap-1.5 text-xs text-ink-3">{more ? "" : "Guests, address, company, notes"}<IChevronDown className={cn("h-4 w-4 transition-transform duration-200", more && "rotate-180")} /></span>
          </button>
          {more ? (
            <div className="space-y-3 border-t border-line px-4 pb-4 pt-1 animate-fade-in">
              <div className="divide-y divide-line">
                <Stepper label="Adults" value={adults} min={1} max={10} onChange={setAdults} />
                <Stepper label="Children" value={children} min={0} max={10} onChange={setChildren} />
              </div>
              <div><Label htmlFor="bk-arr">Arrival time</Label><Input id="bk-arr" type="time" value={arrival} onChange={(e) => setArrival(e.target.value)} className="w-40" /></div>
              <div><Label htmlFor="bk-addr">Address</Label><Input id="bk-addr" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} /></div>
              <div><Label htmlFor="bk-co">Company (for a GST bill)</Label><Input id="bk-co" value={company} onChange={(e) => setCompany(e.target.value)} maxLength={120} /></div>
              {company ? <div><Label htmlFor="bk-gst">GSTIN</Label><Input id="bk-gst" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} maxLength={15} aria-invalid={!!errors.gstin || undefined} />{errors.gstin ? <p className="mt-1 text-xs text-bad-700">{errors.gstin}</p> : null}</div> : null}
              <div><Label htmlFor="bk-notes">Notes</Label><Textarea id="bk-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} /></div>
            </div>
          ) : null}
        </div>
      </div>
    </Sheet>
  );
}

/* ---------- Check-in ---------- */

interface Detail {
  booking: { id: number; code: string; guest_name: string; status: string; version: number; room_number: string; room_cleaning: string; room_status: string; check_in: string; check_out: string; ac: boolean; foreign_guest: boolean; id_type: string | null; id_skip_reason: string | null };
  summary: { paid: number; pending: number; balance: number };
  idFiles: { id: string; mime: string }[] | null;
}

const ID_TYPES = [
  { value: "aadhaar", label: "Aadhaar" },
  { value: "passport", label: "Passport" },
  { value: "driving_licence", label: "Driving licence" },
  { value: "voter_id", label: "Voter ID" },
  { value: "other", label: "Other" },
] as const;
const SKIP_REASONS = ["Regular guest", "Will send later", "Owner approved"];

/** Shrinks a phone photo to about 150 to 250 KB before upload, to save space in the free database. PDFs go as they are. */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || (file.size < 250_000 && file.type !== "image/heic")) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.72));
    return blob ? new File([blob], "id.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

function IdSlot({ label, file, busy, onPick, onRemove }: { label: string; file?: { id: string; mime: string }; busy: boolean; onPick: (f: File) => void; onRemove: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  if (file) {
    return (
      <div className="relative overflow-hidden rounded-lg border border-line bg-sunken animate-fade-in">
        {file.mime === "application/pdf"
          ? <div className="flex h-28 flex-col items-center justify-center gap-1 text-ink-2"><IDoc className="h-7 w-7" /><span className="text-xs font-semibold">PDF</span></div>
          // eslint-disable-next-line @next/next/no-img-element
          : <img src={`/api/files/${file.id}`} alt={`${label} of the guest's ID`} className="h-28 w-full object-cover" />}
        <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-semibold text-white"><ICheck className="h-3 w-3" />{label}</span>
        <button type="button" onClick={onRemove} className="press absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/50 text-white" aria-label={`Remove ${label.toLowerCase()}`}><IClose className="h-4 w-4" /></button>
      </div>
    );
  }
  return (
    <button type="button" onClick={() => input.current?.click()} disabled={busy}
      className="press flex h-28 flex-col items-center justify-center gap-1.5 rounded-lg border-[1.5px] border-dashed border-line-2 bg-surface text-brand-700 transition-colors hover:border-brand-500 hover:bg-brand-50 disabled:opacity-60">
      {busy ? <span className="h-6 w-6 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" aria-hidden /> : <ICamera className="h-6 w-6" />}
      <span className="text-meta font-semibold">{busy ? "Uploading…" : `Photo of ${label.toLowerCase()}`}</span>
      <span className="text-[11px] text-ink-3">or upload a PDF</span>
      <input ref={input} type="file" accept="image/*,application/pdf" className="sr-only" tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onPick(f); }} />
    </button>
  );
}

function CheckInSheet({ id, onClose }: { id: number; onClose: () => void }) {
  const q = useApi<Detail>(`/api/bookings/${id}`);
  const d = q.data;
  const toast = useToast();
  const online = useOnline();
  const canPay = useCan("payments", "create");
  const [foreign, setForeign] = useState<boolean | null>(null);
  const [idType, setIdType] = useState<string | null>(null);
  const [last4, setLast4] = useState("");
  const [skip, setSkip] = useState(false);
  const [reason, setReason] = useState("");
  const [uploading, setUploading] = useState<number | null>(null);
  const [method, setMethod] = useState<"cash" | "upi" | "bank" | "later">("cash");
  const [amount, setAmount] = useState<string | null>(null);
  const [seen, setSeen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState(false);
  const isForeign = foreign ?? d?.booking.foreign_guest ?? false;
  const type = idType ?? (isForeign ? "passport" : d?.booking.id_type ?? "aadhaar");
  const files = d?.idFiles ?? [];
  const slots = isForeign ? ["Passport page", "Visa"] : ["Front", "Back"];
  const balance = d?.summary.balance ?? 0;
  const amt = amount ?? (balance > 0 ? rupees(balance) : "");
  const idOk = skip ? reason.trim().length > 0 : isForeign ? files.length >= 2 : files.length >= 1;

  const pick = async (slot: number, f: File) => {
    setUploading(slot);
    setError(null);
    try {
      await uploadFile("guest_id", await shrink(f), id);
      q.reload();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setUploading(null);
    }
  };
  const remove = async (fileId: string) => {
    try { await api(`/api/files/${fileId}`, { method: "DELETE" }); q.reload(); } catch (e) { setError((e as ApiError).message); }
  };

  const go = async () => {
    if (!d) return;
    if (!idOk) { setError(skip ? "Give a short reason for skipping the ID" : isForeign ? "Add photos of the passport and the visa, or skip with a reason" : "Add a photo of the guest's ID, or skip with a reason"); return; }
    const paise = method === "later" || !canPay ? 0 : toPaise(amt || "0") ?? -1;
    if (paise < 0) { setError("Enter a valid amount"); return; }
    setBusy(true);
    setError(null);
    try {
      await api(`/api/bookings/${id}/checkin`, {
        method: "POST",
        body: { version: d.booking.version, idType: skip ? null : type, idLast4: !skip && last4 ? last4 : null, idSkipReason: skip ? reason.trim() : null, foreignGuest: isForeign },
      });
      if (paise > 0) {
        try {
          await api(`/api/bookings/${id}/payments`, { method: "POST", body: { clientRef: newRef(), kind: d.summary.paid > 0 ? "partial" : "advance", method, amountPaise: paise, reference: null, note: "At check-in", verified: method === "cash" || seen } });
        } catch (e) {
          toast(`Checked in, but the payment didn't save: ${(e as ApiError).message}`, "bad");
        }
      }
      refreshAll();
      toast(`${d.booking.guest_name} checked in to room ${d.booking.room_number}`);
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      if ((e as ApiError).code === "conflict" || (e as ApiError).status === 409) q.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open onOpenChange={(v) => !v && onClose()} label="Check in"
      title={d ? `Check in ${d.booking.guest_name}` : "Check in"}
      subtitle={d ? `Room ${d.booking.room_number} · ${d.booking.ac ? "AC" : "Non-AC"} · ${formatDate(d.booking.check_in, { day: "numeric", month: "short" })} to ${formatDate(d.booking.check_out, { day: "numeric", month: "short" })}` : undefined}
      footer={<Button size="lg" className="h-14 w-full rounded-[14px] !bg-[#1A7F45] text-[1.0625rem] hover:!bg-[#156B3A]" onClick={go} loading={busy} disabled={!d || !online || uploading !== null}>{d ? `Check in · Room ${d.booking.room_number}` : "Check in"}</Button>}>
      {!d ? <div className="space-y-3"><Skeleton className="h-28" /><Skeleton className="h-10" /><Skeleton className="h-24" /></div> : (
        <div className="space-y-6">
          {error ? <Notice tone="bad">{error}</Notice> : null}
          {d.booking.room_cleaning !== "ready" ? <Notice tone="warn">Room {d.booking.room_number} isn&apos;t marked clean yet. Mark it ready before checking in.</Notice> : null}

          <section aria-label="Guest ID">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-body font-semibold text-ink"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink text-xs text-white">1</span>Guest ID</h3>
              <button type="button" onClick={() => { setSkip((s) => !s); setError(null); }} className="text-meta font-semibold text-ink-3 hover:text-ink">{skip ? "Add ID instead" : "Skip for now"}</button>
            </div>
            <label className="mb-3 flex cursor-pointer items-center justify-between rounded-lg bg-sunken px-3.5 py-2.5">
              <span className="flex items-center gap-2 text-meta font-medium text-ink"><IGlobe className="h-[18px] w-[18px] text-ink-3" />Foreign guest</span>
              <input type="checkbox" role="switch" checked={isForeign} onChange={(e) => { setForeign(e.target.checked); setIdType(null); }} className="peer sr-only" />
              <span className="relative h-6 w-10 rounded-full bg-line-2 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-brand-600 peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500" aria-hidden />
            </label>
            {skip ? (
              <div className="space-y-2 animate-fade-in">
                <p className="text-meta text-ink-2">Why is the ID missing? This is saved with the check-in, and the owner sees it.</p>
                <div className="flex flex-wrap gap-2">
                  {SKIP_REASONS.map((r) => <button key={r} type="button" onClick={() => setReason(r)} className={cn("press h-8 rounded-full border px-3 text-meta font-medium", reason === r ? "border-ink bg-ink text-white" : "border-line-2 text-ink hover:bg-raised")}>{r}</button>)}
                </div>
                <Input aria-label="Reason for skipping the ID" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Or type a reason" />
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  {slots.map((label, i) => <IdSlot key={label} label={label} file={files[i]} busy={uploading === i} onPick={(f) => pick(i, f)} onRemove={() => files[i] && remove(files[i].id)} />)}
                </div>
                {files.length > 2 ? <p className="text-xs text-ink-3">{files.length} files saved for this booking.</p> : null}
                <div>
                  <span className="mb-1.5 block text-meta font-semibold text-ink-2">ID type</span>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="ID type">
                    {ID_TYPES.map((t) => <button key={t.value} type="button" role="radio" aria-checked={type === t.value} onClick={() => setIdType(t.value)} className={cn("press h-8 rounded-full border px-3 text-meta font-medium transition-colors", type === t.value ? "border-ink bg-ink text-white" : "border-line-2 text-ink hover:bg-raised")}>{t.label}</button>)}
                  </div>
                </div>
                <div className="flex items-end gap-3">
                  <div className="flex-1"><Label htmlFor="ci-last4">Last 4 digits (optional)</Label><Input id="ci-last4" value={last4} onChange={(e) => setLast4(e.target.value.replace(/[^0-9A-Za-z]/g, "").slice(0, 6))} inputMode="text" className="w-32" /></div>
                </div>
              </div>
            )}
            {isForeign ? <Notice tone="info" className="mt-3">Foreign guest: file a Form C on the government portal within 24 hours of check-in. You&apos;ll see a reminder on Overview until tomorrow.</Notice> : null}
          </section>

          <section aria-label="Payment" className="border-t border-line pt-5">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-body font-semibold text-ink"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink text-xs text-white">2</span>Payment</h3>
              <span className="text-meta text-ink-2">Balance <span className={cn("tabular font-semibold", balance > 0 ? "text-ink" : "text-ok-700")}>{formatINR(balance)}</span></span>
            </div>
            {!canPay ? <p className="text-meta text-ink-3">Payments are taken by someone with payment access.</p> : balance <= 0 ? <p className="text-meta text-ok-700">Fully paid.</p> : (
              <div className="space-y-3">
                <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-4 gap-2">
                  {([["cash", "Cash"], ["upi", "UPI"], ["bank", "Bank"], ["later", "Later"]] as const).map(([v, l]) => <PickTile key={v} label={l} on={method === v} onClick={() => { setMethod(v); setSeen(false); }} title={l} />)}
                </div>
                {method !== "later" && balance > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {[{ l: "Full", v: balance }, ...(balance > 1000_00 ? [{ l: "Half", v: Math.round(balance / 2 / 100_00) * 100_00 }, { l: "₹1,000", v: 1000_00 }] : [])].map((o) => (
                      <button key={o.l} type="button" onClick={() => setAmount(rupees(o.v))} className="press h-10 rounded-full border-2 border-line bg-surface px-4 text-meta font-bold text-ink hover:border-line-2">{o.l} · {formatINR(o.v)}</button>
                    ))}
                  </div>
                ) : null}
                {method !== "later" ? (
                  <>
                    <div><Label htmlFor="ci-amt">Amount</Label><MoneyInput id="ci-amt" value={amt} onChange={setAmount} /></div>
                    {method === "upi" ? <button type="button" onClick={() => setQr(true)} className="text-meta font-semibold text-brand-700 hover:underline">Show UPI QR to the guest</button> : null}
                    {method !== "cash" ? (
                      <label className="flex items-start gap-2.5 text-meta text-ink-2">
                        <input type="checkbox" checked={seen} onChange={(e) => setSeen(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-brand-600)]" />
                        <span>I&apos;ve seen this money arrive. <span className="text-ink-3">Leave it unticked and it waits in Payments to be confirmed.</span></span>
                      </label>
                    ) : null}
                  </>
                ) : <p className="text-meta text-ink-3">The full balance is taken at check-out.</p>}
              </div>
            )}
          </section>
          {qr ? <UpiQrDialog amountPaise={toPaise(amt || "0") ?? 0} note={`Room ${d.booking.room_number}`} onClose={() => setQr(false)} /> : null}
        </div>
      )}
    </Sheet>
  );
}
