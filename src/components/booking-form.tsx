"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Check, WifiOff, Minus, Plus } from "lucide-react";
import { Button, Card, Field, Input, MoneyInput, Textarea, Checkbox, Segmented, ErrorNote, Notice, Spinner, Dialog, cn } from "./ui";
import { useApi, useOnline } from "@/lib/client/api";
import { useCan } from "./shell";
import { billableUnits, charges, extraGuestCount } from "@/lib/pricing";
import { formatINR, rupees, toPaise } from "@/lib/money";
import { addDays, daysBetween, formatDate, isDate, todayIST } from "@/lib/time";
import type { Settings } from "@/lib/settings";
import { unitLabel, CLEAN_LABEL, METHOD_LABEL } from "./booking-bits";

interface AvailRoom {
  id: number;
  number: string;
  floor: number;
  rate_ac_paise: number;
  rate_nonac_paise: number;
  status: string;
  cleaning_status: string;
  available: boolean;
  conflict: { code: string; guest_name: string; check_in: string; check_out: string } | null;
}

export interface BookingFormValues {
  checkIn: string;
  checkOut: string;
  roomId: number | null;
  ac: boolean;
  guestName: string;
  guestPhone: string;
  adults: number;
  children: number;
  extraBeds: number;
  arrivalTime: string;
  guestAddress: string;
  idProof: string;
  notes: string;
  companyName: string;
  companyAddress: string;
  companyContact: string;
  companyGstin: string;
  rate: string;
  extra: string;
  extraNote: string;
  discount: string;
}

export interface BookingPayload {
  roomId: number;
  roomNumber: string;
  ac: boolean;
  checkIn: string;
  checkOut: string;
  guestName: string;
  guestPhone: string | null;
  guestAddress: string | null;
  adults: number;
  children: number;
  extraBeds: number;
  arrivalTime: string | null;
  idProof: string | null;
  notes: string | null;
  companyName: string | null;
  companyAddress: string | null;
  companyContact: string | null;
  companyGstin: string | null;
  ratePaise?: number;
  extraPaise: number;
  extraNote: string | null;
  discountPaise: number;
  source: "walk_in" | "reservation";
  checkInNow: boolean;
  advance: { amountPaise: number; method: "cash" | "upi" | "bank" | "other"; reference: string | null; verified: boolean } | null;
}

export function emptyValues(from?: string | null, roomId?: number | null): BookingFormValues {
  const ci = from && isDate(from) ? from : todayIST();
  return {
    checkIn: ci, checkOut: addDays(ci, 1), roomId: roomId ?? null, ac: true, guestName: "", guestPhone: "", adults: 2, children: 0, extraBeds: 0,
    arrivalTime: "", guestAddress: "", idProof: "", notes: "", companyName: "", companyAddress: "", companyContact: "", companyGstin: "",
    rate: "", extra: "", extraNote: "", discount: "",
  };
}

function Stepper({ id, value, onChange, min, max, label }: { id: string; value: number; onChange: (v: number) => void; min: number; max: number; label: string }) {
  return (
    <div className="flex h-11 items-center rounded-md border border-line-control bg-surface lg:h-9" id={id}>
      <button type="button" className="flex h-full w-11 items-center justify-center text-ink-2 disabled:opacity-40" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={`Fewer ${label}`}><Minus className="h-4 w-4" /></button>
      <span className="tabular flex-1 text-center font-medium" aria-live="polite">{value}</span>
      <button type="button" className="flex h-full w-11 items-center justify-center text-ink-2 disabled:opacity-40" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`More ${label}`}><Plus className="h-4 w-4" /></button>
    </div>
  );
}

export function BookingForm({
  mode,
  initial,
  excludeBookingId,
  lockCheckIn,
  submitLabel,
  onSubmit,
  onSaveDraft,
  serverError,
  busy,
  walkIn,
}: {
  mode: "new" | "edit";
  initial: BookingFormValues;
  excludeBookingId?: number;
  lockCheckIn?: boolean;
  submitLabel: string;
  onSubmit: (p: BookingPayload) => void;
  onSaveDraft?: (p: BookingPayload) => void;
  serverError: string | null;
  busy: boolean;
  /** Opened from Walk-in: start with "check the guest in now" ticked. */
  walkIn?: boolean;
}) {
  const online = useOnline();
  const canPrice = useCan("pricing", "edit");
  const canPay = useCan("payments", "create");
  const canCheckIn = useCan("checkin", "edit");
  const [v, setV] = useState<BookingFormValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [moreOpen, setMoreOpen] = useState(!!(initial.guestAddress || initial.idProof || initial.notes));
  const [companyOpen, setCompanyOpen] = useState(!!initial.companyName);
  const [chargesOpen, setChargesOpen] = useState(!!(initial.extra || initial.discount));
  const [rateTouched, setRateTouched] = useState(false);
  const initialKey = `${initial.roomId}-${initial.ac}`;
  const [adv, setAdv] = useState({ on: false, amount: "", method: "cash" as "cash" | "upi" | "bank" | "other", reference: "", verified: false });
  const checkInNow = false; void walkIn;
  const [review, setReview] = useState<BookingPayload | null>(null);
  const settings = useApi<Settings>("/api/settings");
  const stay = settings.data?.stay;
  const pricing = settings.data?.pricing;

  const datesOk = isDate(v.checkIn) && isDate(v.checkOut) && v.checkOut > v.checkIn;
  const avail = useApi<{ rooms: AvailRoom[] }>(datesOk ? `/api/availability?from=${v.checkIn}&to=${v.checkOut}${excludeBookingId ? `&exclude=${excludeBookingId}` : ""}` : null);
  const rooms = avail.data?.rooms;
  const room = rooms?.find((r) => r.id === v.roomId) ?? null;
  const roomRate = room ? (v.ac ? room.rate_ac_paise : room.rate_nonac_paise) : null;
  const isToday = v.checkIn === todayIST();

  // Price follows the room and AC choice unless someone allowed to set prices typed a special one.
  useEffect(() => {
    if (roomRate === null || rateTouched) return;
    if (mode === "edit" && `${v.roomId}-${v.ac}` === initialKey) return; // keep the price saved on the booking
    setV((x) => ({ ...x, rate: rupees(roomRate) }));
  }, [roomRate, rateTouched, mode, v.roomId, v.ac, initialKey]);

  const set = <K extends keyof BookingFormValues>(k: K, val: BookingFormValues[K]) => {
    setV((x) => ({ ...x, [k]: val }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };

  const setCheckIn = (ci: string) => {
    setV((x) => {
      const nights = isDate(x.checkIn) && isDate(x.checkOut) ? Math.max(1, daysBetween(x.checkIn, x.checkOut)) : 1;
      return { ...x, checkIn: ci, checkOut: isDate(ci) ? addDays(ci, nights) : x.checkOut };
    });
    setErrors((e) => ({ ...e, checkIn: "", checkOut: "" }));
  };

  const ratePaise = toPaise(v.rate || "0");
  const extraPaise = toPaise(v.extra || "0");
  const discountPaise = toPaise(v.discount || "0");
  const quote = useMemo(() => {
    if (!datesOk || !stay || !pricing || ratePaise === null) return null;
    const units = billableUnits({ mode: stay.billingMode, checkIn: v.checkIn, checkOut: v.checkOut, checkInTime: stay.checkInTime, checkOutTime: stay.checkOutTime, graceMinutes: stay.graceMinutes });
    const extraGuests = extraGuestCount(v.adults, pricing.baseOccupancy, v.extraBeds);
    return { units, extraGuests, ...charges({ ratePaise, units, extraBeds: v.extraBeds, bedRatePaise: pricing.extraBedPaise, extraGuests, guestRatePaise: pricing.extraGuestPaise, extraPaise: extraPaise ?? 0, discountPaise: discountPaise ?? 0 }) };
  }, [datesOk, stay, pricing, v.checkIn, v.checkOut, v.adults, v.extraBeds, ratePaise, extraPaise, discountPaise]);

  const nights = datesOk ? daysBetween(v.checkIn, v.checkOut) : 0;

  const validate = (): BookingPayload | null => {
    const e: Record<string, string> = {};
    if (!isDate(v.checkIn)) e.checkIn = "Choose a check-in date";
    if (!isDate(v.checkOut)) e.checkOut = "Choose a check-out date";
    else if (!datesOk && isDate(v.checkIn)) e.checkOut = "Check-out must be after check-in";
    else if (nights > 60) e.checkOut = "A booking can be at most 60 nights";
    if (!v.roomId) e.roomId = "Choose a room";
    else if (room && !room.available) e.roomId = `Room ${room.number} is not free for these dates`;
    if (!v.guestName.trim()) e.guestName = "Enter the guest's name";
    if (v.guestPhone.trim() && !/^[0-9+ -]{6,20}$/.test(v.guestPhone.trim())) e.guestPhone = "Enter a valid phone number";
    if (v.companyGstin.trim() && !/^[0-9A-Za-z]{15}$/.test(v.companyGstin.trim())) e.companyGstin = "GSTIN has 15 letters and numbers";
    if (companyOpen && (v.companyAddress || v.companyContact || v.companyGstin) && !v.companyName.trim()) e.companyName = "Enter the company name";
    if (ratePaise === null || ratePaise <= 0) e.rate = "Enter the price";
    if (extraPaise === null) e.extra = "Enter a valid amount";
    if (discountPaise === null) e.discount = "Enter a valid amount";
    if (quote && discountPaise && discountPaise > quote.roomCharge + quote.bedCharge + quote.guestCharge + quote.extra) e.discount = "Discount is more than the charges";
    let advance: BookingPayload["advance"] = null;
    if (mode === "new" && adv.on && online) {
      const a = toPaise(adv.amount);
      if (!a || a <= 0) e.advAmount = "Enter the advance amount";
      else if (quote && a > quote.total) e.advAmount = "Advance is more than the total";
      if (adv.method === "cash" && !adv.verified) e.advVerified = "Tick this once the cash is in hand";
      if (a) advance = { amountPaise: a, method: adv.method, reference: adv.reference.trim() || null, verified: adv.verified };
    }
    setErrors(e);
    if (Object.values(e).some(Boolean)) {
      const first = Object.keys(e).find((k) => e[k]);
      if (first) document.getElementById(`f-${first}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      return null;
    }
    return {
      roomId: v.roomId!, roomNumber: room?.number ?? "", ac: v.ac, checkIn: v.checkIn, checkOut: v.checkOut,
      guestName: v.guestName.trim(), guestPhone: v.guestPhone.trim() || null, guestAddress: v.guestAddress.trim() || null,
      adults: v.adults, children: v.children, extraBeds: v.extraBeds, arrivalTime: v.arrivalTime || null,
      idProof: v.idProof.trim() || null, notes: v.notes.trim() || null,
      companyName: companyOpen ? v.companyName.trim() || null : null, companyAddress: companyOpen ? v.companyAddress.trim() || null : null,
      companyContact: companyOpen ? v.companyContact.trim() || null : null, companyGstin: companyOpen ? v.companyGstin.trim().toUpperCase() || null : null,
      ratePaise: mode === "edit" || (rateTouched && canPrice) ? ratePaise! : undefined, extraPaise: extraPaise ?? 0, extraNote: v.extraNote.trim() || null, discountPaise: discountPaise ?? 0,
      source: checkInNow ? "walk_in" : "reservation", checkInNow: mode === "new" && checkInNow, advance,
    };
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const p = validate();
    if (p) setReview(p);
  };

  const saveDraft = () => {
    const p = validate();
    if (p && onSaveDraft) onSaveDraft({ ...p, advance: null, checkInNow: false });
  };

  const unitWord = stay?.billingMode === "hours24" ? "day" : "night";

  return (
    <>
      <form onSubmit={submit} noValidate className="grid gap-4 pb-16 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:pb-0">
        <div className="space-y-4">
          {serverError ? <ErrorNote>{serverError}</ErrorNote> : null}

          <Card className="p-4">
            <h2 className="mb-3 flex items-center gap-2.5"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-sunken text-xs font-semibold text-ink-2">1</span><span className="text-card text-ink">Dates</span></h2>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Check-in" htmlFor="f-checkIn" required error={errors.checkIn}>
                <Input id="f-checkIn" type="date" value={v.checkIn} disabled={lockCheckIn} onChange={(e) => setCheckIn(e.target.value)} aria-invalid={!!errors.checkIn} />
              </Field>
              <Field label="Check-out" htmlFor="f-checkOut" required error={errors.checkOut}>
                <Input id="f-checkOut" type="date" min={isDate(v.checkIn) ? addDays(v.checkIn, 1) : undefined} value={v.checkOut} onChange={(e) => set("checkOut", e.target.value)} aria-invalid={!!errors.checkOut} />
              </Field>
            </div>
            {datesOk ? (
              <p className="mt-3 text-sm text-ink-3">
                {nights} night{nights === 1 ? "" : "s"} · {formatDate(v.checkIn, { weekday: "short", day: "numeric", month: "short" })} to {formatDate(v.checkOut, { weekday: "short", day: "numeric", month: "short" })}
                {stay ? ` · check-in from ${stay.checkInTime}, check-out by ${stay.checkOutTime}` : ""}
              </p>
            ) : null}
          </Card>

          <Card className="p-4" id="f-roomId">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2.5"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-sunken text-xs font-semibold text-ink-2">2</span><span className="text-card text-ink">Room</span></h2>
              {avail.loading && rooms ? <Spinner className="h-4 w-4" /> : null}
            </div>
            <Field label="AC or Non-AC" className="mb-4">
              <Segmented ariaLabel="AC or Non-AC" className="w-full sm:w-72" value={v.ac ? "ac" : "nonac"} onChange={(x) => set("ac", x === "ac")} options={[{ value: "ac", label: "AC" }, { value: "nonac", label: "Non-AC" }]} />
            </Field>
            {!datesOk ? (
              <p className="text-sm text-ink-3">Choose dates to see which rooms are free.</p>
            ) : !rooms ? (
              avail.error ? <ErrorNote onRetry={avail.reload}>{avail.error}</ErrorNote> : <div className="flex justify-center py-6"><Spinner /></div>
            ) : (
              <div className="space-y-4">
                {avail.fromCache ? <Notice tone="warn"><span className="flex items-center gap-2"><WifiOff className="h-4 w-4" />Offline: room availability shown here may be out of date.</span></Notice> : null}
                {[0, 1].map((fl) => {
                  const list = rooms.filter((r) => r.floor === fl);
                  if (!list.length) return null;
                  return (
                    <div key={fl}>
                      <p className="mb-2 text-xs font-medium text-ink-3">{fl === 0 ? "Ground floor" : "First floor"}</p>
                      <div role="radiogroup" aria-label={fl === 0 ? "Ground floor rooms" : "First floor rooms"} className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                        {list.map((r) => {
                          const selected = v.roomId === r.id;
                          return (
                            <button
                              key={r.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              disabled={!r.available && !selected}
                              onClick={() => set("roomId", r.id)}
                              className={cn(
                                "relative min-h-[76px] rounded-lg border px-3 py-2.5 text-left transition-colors",
                                selected ? "border-brand-600 bg-brand-50 ring-1 ring-brand-600" : r.available ? "border-line-2 bg-surface hover:border-brand-500" : "cursor-not-allowed border-line bg-canvas opacity-70",
                              )}
                            >
                              {selected ? <Check className="absolute right-2 top-2 h-4 w-4 text-brand-700" /> : null}
                              <span className="block font-semibold">Room {r.number}</span>
                              <span className="tabular block text-xs text-ink-3">{formatINR(v.ac ? r.rate_ac_paise : r.rate_nonac_paise)} / {unitWord}</span>
                              {!r.available ? (
                                <span className="mt-0.5 block truncate text-xs font-medium text-bad-700">{r.status === "maintenance" ? "Maintenance" : `Booked: ${r.conflict?.guest_name ?? ""}`}</span>
                              ) : r.cleaning_status !== "ready" && isToday ? (
                                <span className="mt-0.5 block truncate text-xs text-warn-700">{CLEAN_LABEL[r.cleaning_status]}</span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                {rooms.every((r) => !r.available) ? <Notice tone="warn">No rooms are free for these dates.</Notice> : null}
              </div>
            )}
            {errors.roomId ? <p className="mt-3 text-sm text-bad-700" role="alert">{errors.roomId}</p> : null}
          </Card>

          <Card className="p-4">
            <h2 className="mb-3 flex items-center gap-2.5"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-sunken text-xs font-semibold text-ink-2">3</span><span className="text-card text-ink">Guest</span></h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,0.9fr)]">
              <Field label="Guest name" htmlFor="f-guestName" required error={errors.guestName} className="sm:col-span-2 xl:col-span-1">
                <Input id="f-guestName" autoComplete="off" autoCapitalize="words" enterKeyHint="next" value={v.guestName} onChange={(e) => set("guestName", e.target.value)} maxLength={100} aria-invalid={!!errors.guestName} />
              </Field>
              <Field label="Phone" htmlFor="f-guestPhone" error={errors.guestPhone} hint="Used for WhatsApp messages">
                <Input id="f-guestPhone" type="tel" inputMode="tel" autoComplete="off" value={v.guestPhone} onChange={(e) => set("guestPhone", e.target.value)} maxLength={20} aria-invalid={!!errors.guestPhone} />
              </Field>
              <Field label="Expected arrival time" htmlFor="f-arrivalTime">
                <Input id="f-arrivalTime" type="time" value={v.arrivalTime} onChange={(e) => set("arrivalTime", e.target.value)} />
              </Field>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-3">
              <Field label="Adults" htmlFor="f-adults"><Stepper id="f-adults" label="adults" value={v.adults} min={1} max={10} onChange={(n) => set("adults", n)} /></Field>
              <Field label="Children" htmlFor="f-children"><Stepper id="f-children" label="children" value={v.children} min={0} max={10} onChange={(n) => set("children", n)} /></Field>
              <Field label="Extra beds" htmlFor="f-extraBeds"><Stepper id="f-extraBeds" label="extra beds" value={v.extraBeds} min={0} max={4} onChange={(n) => set("extraBeds", n)} /></Field>
            </div>
            {pricing ? (
              <p className="mt-2 text-xs text-ink-3">
                Room price covers {pricing.baseOccupancy} guests.{pricing.extraBedPaise ? ` Extra bed ${formatINR(pricing.extraBedPaise)}/${unitWord}.` : ""}{pricing.extraGuestPaise ? ` Extra adult without a bed ${formatINR(pricing.extraGuestPaise)}/${unitWord}.` : ""}
                {!pricing.confirmed ? " Extra charges are waiting for the owner's confirmation." : ""}
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
              <button type="button" onClick={() => setMoreOpen((o) => !o)} className="flex items-center gap-1 text-sm font-medium text-brand-700" aria-expanded={moreOpen}>
                <ChevronDown className={cn("h-4 w-4 transition-transform", moreOpen && "rotate-180")} /> Address, ID and notes
              </button>
              <button type="button" onClick={() => setCompanyOpen((o) => !o)} className="flex items-center gap-1 text-sm font-medium text-brand-700" aria-expanded={companyOpen}>
                <ChevronDown className={cn("h-4 w-4 transition-transform", companyOpen && "rotate-180")} /> Company booking
              </button>
            </div>
            {moreOpen ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="Address" htmlFor="f-address" className="sm:col-span-2"><Input id="f-address" value={v.guestAddress} onChange={(e) => set("guestAddress", e.target.value)} maxLength={300} /></Field>
                <Field label="ID proof" htmlFor="f-id" hint="Type and last digits only, for example Aadhaar xx1234."><Input id="f-id" value={v.idProof} onChange={(e) => set("idProof", e.target.value)} maxLength={60} /></Field>
                <Field label="Notes" htmlFor="f-notes"><Textarea id="f-notes" rows={2} value={v.notes} onChange={(e) => set("notes", e.target.value)} maxLength={500} /></Field>
              </div>
            ) : null}
            {companyOpen ? (
              <div className="mt-4 grid gap-4 rounded-md bg-canvas p-3 sm:grid-cols-2">
                <Field label="Company name" htmlFor="f-companyName" error={errors.companyName} className="sm:col-span-2"><Input id="f-companyName" value={v.companyName} onChange={(e) => set("companyName", e.target.value)} maxLength={120} /></Field>
                <Field label="Company address" htmlFor="f-companyAddress" className="sm:col-span-2"><Input id="f-companyAddress" value={v.companyAddress} onChange={(e) => set("companyAddress", e.target.value)} maxLength={300} /></Field>
                <Field label="Contact person" htmlFor="f-companyContact"><Input id="f-companyContact" value={v.companyContact} onChange={(e) => set("companyContact", e.target.value)} maxLength={100} /></Field>
                <Field label="GSTIN (if given)" htmlFor="f-companyGstin" error={errors.companyGstin}><Input id="f-companyGstin" value={v.companyGstin} onChange={(e) => set("companyGstin", e.target.value.toUpperCase())} maxLength={15} /></Field>
              </div>
            ) : null}
          </Card>

          {mode === "new" ? (
            <Card className="space-y-4 p-4 sm:p-5">
              <h2 className="flex items-center gap-2.5"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-sunken text-xs font-semibold text-ink-2">4</span><span className="text-card text-ink">Payment and check-in</span></h2>
              {canPay ? (
                <>
                  <Checkbox id="adv-on" checked={adv.on && online} onChange={(on) => setAdv((a) => ({ ...a, on }))} label="Record an advance payment" description={online ? "UPI and bank payments you haven't seen arrive yet are saved as waiting for verification." : "Payments can't be recorded offline. Record the advance after the booking syncs."} />
                  {adv.on && online ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Advance amount" htmlFor="f-advAmount" required error={errors.advAmount}><MoneyInput id="f-advAmount" value={adv.amount} onChange={(amount) => { setAdv((a) => ({ ...a, amount })); setErrors((e) => ({ ...e, advAmount: "" })); }} /></Field>
                      <Field label="Paid by">
                        <Segmented ariaLabel="Payment method" className="w-full" value={adv.method} onChange={(method) => setAdv((a) => ({ ...a, method, verified: false }))} options={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }, { value: "other", label: "Other" }]} />
                      </Field>
                      {adv.method !== "cash" ? (
                        <Field label="Reference" htmlFor="f-advRef" hint="Transaction ID (optional)" className="sm:col-span-2"><Input id="f-advRef" value={adv.reference} onChange={(e) => setAdv((a) => ({ ...a, reference: e.target.value }))} maxLength={80} /></Field>
                      ) : null}
                      <div className="sm:col-span-2" id="f-advVerified">
                        <Checkbox id="adv-ok" checked={adv.verified} onChange={(verified) => { setAdv((a) => ({ ...a, verified })); setErrors((e) => ({ ...e, advVerified: "" })); }} label={adv.method === "cash" ? "I have the cash in hand" : "I have seen this money arrive in the account"} description={adv.method !== "cash" ? "Leave unticked if you haven't checked yet. It will wait in Payments for verification." : undefined} />
                        {errors.advVerified ? <p className="mt-1 text-sm text-bad-700" role="alert">{errors.advVerified}</p> : null}
                      </div>
                    </div>
                  ) : null}
                </>
              ) : null}
              {isToday && canCheckIn && online ? <p className="text-meta text-ink-3">Check-in, with the guest&apos;s ID photo, comes next on the booking page.</p> : null}
            </Card>
          ) : null}
        </div>

        <div className="lg:sticky lg:top-[76px]">
          <Card className="p-4">
            <h2 className="mb-3 text-card text-ink">Price summary</h2>
            <Field
              label={`Price per ${unitWord}${v.ac ? " (AC)" : " (Non-AC)"}`}
              htmlFor="f-rate"
              required
              error={errors.rate}
              hint={roomRate !== null && ratePaise !== null && ratePaise !== roomRate ? `Room price is ${formatINR(roomRate)}` : !canPrice ? "Set by the room's price" : undefined}
            >
              <MoneyInput id="f-rate" value={v.rate} disabled={!canPrice} onChange={(r) => { setRateTouched(true); set("rate", r); }} />
            </Field>
            {canPrice && rateTouched && roomRate !== null && ratePaise !== roomRate ? (
              <button type="button" className="mt-1 text-xs font-medium text-brand-700" onClick={() => { setRateTouched(false); set("rate", rupees(roomRate)); }}>Use room price</button>
            ) : null}
            <button type="button" onClick={() => setChargesOpen((o) => !o)} className="mt-3 flex items-center gap-1 text-sm font-medium text-brand-700" aria-expanded={chargesOpen}>
              <ChevronDown className={cn("h-4 w-4 transition-transform", chargesOpen && "rotate-180")} /> Additional charges or discount
            </button>
            {chargesOpen ? (
              <div className="mt-3 space-y-3">
                <Field label="Additional charges" htmlFor="f-extra" error={errors.extra}><MoneyInput id="f-extra" value={v.extra} onChange={(x) => set("extra", x)} placeholder="0" /></Field>
                {extraPaise ? <Field label="For" htmlFor="f-extraNote"><Input id="f-extraNote" value={v.extraNote} onChange={(e) => set("extraNote", e.target.value)} placeholder="Food, laundry…" maxLength={200} /></Field> : null}
                <Field label="Discount" htmlFor="f-discount" error={errors.discount}><MoneyInput id="f-discount" value={v.discount} onChange={(x) => set("discount", x)} placeholder="0" /></Field>
              </div>
            ) : null}

            <dl className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-ink-3">{quote ? `${unitLabel(stay!.billingMode, quote.units)} × ${formatINR(ratePaise ?? 0)}` : "Room charge"}</dt><dd className="tabular">{quote ? formatINR(quote.roomCharge) : "—"}</dd></div>
              {quote?.bedCharge ? <div className="flex justify-between gap-3"><dt className="text-ink-3">Extra bed × {v.extraBeds}</dt><dd className="tabular">{formatINR(quote.bedCharge)}</dd></div> : null}
              {quote?.guestCharge ? <div className="flex justify-between gap-3"><dt className="text-ink-3">Extra adult × {quote.extraGuests}</dt><dd className="tabular">{formatINR(quote.guestCharge)}</dd></div> : null}
              {quote?.extra ? <div className="flex justify-between"><dt className="text-ink-3">Additional</dt><dd className="tabular">{formatINR(quote.extra)}</dd></div> : null}
              {quote?.discount ? <div className="flex justify-between"><dt className="text-ink-3">Discount</dt><dd className="tabular">− {formatINR(quote.discount)}</dd></div> : null}
              <div className="flex items-baseline justify-between border-t border-line pt-3"><dt className="text-body font-semibold">Total</dt><dd className="tabular text-figure tracking-[-0.02em]">{quote ? formatINR(quote.total) : "—"}</dd></div>
              {mode === "new" && adv.on && toPaise(adv.amount) ? (
                <div className="flex justify-between text-ink-2"><dt>Balance after advance</dt><dd className="tabular">{quote ? formatINR(quote.total - (toPaise(adv.amount) ?? 0)) : "—"}</dd></div>
              ) : null}
            </dl>
            {stay && !stay.billingModeConfirmed ? <p className="mt-3 text-xs text-warn-700">Billing rule ({stay.billingMode === "nights" ? "per night" : "per 24 hours"}) is waiting for the owner&apos;s confirmation.</p> : null}

            <div className="mt-5 space-y-2">
              {online ? (
                <Button type="submit" size="lg" className="w-full max-lg:hidden" loading={busy}>{mode === "new" ? "Review booking" : submitLabel}</Button>
              ) : mode === "new" && onSaveDraft ? (
                <>
                  <Button size="lg" className="w-full" onClick={saveDraft}>Save as offline draft</Button>
                  <p className="text-xs text-ink-3">You&apos;re offline. The draft is not a booking yet. It is sent when you&apos;re back online, and the room is held only once the server confirms it.</p>
                </>
              ) : (
                <Notice tone="warn">You&apos;re offline. Changes can be saved once you&apos;re back online.</Notice>
              )}
            </div>
          </Card>
        </div>
        {/* Phone: the total and the main button stay in reach above the tab bar */}
        {online ? (
          <div className="no-print fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 flex items-center justify-between gap-3 border-t border-line bg-surface/95 px-4 py-2.5 backdrop-blur-md lg:hidden">
            <div className="min-w-0">
              <p className="text-xs text-ink-3">Total</p>
              <p className="tabular text-lg font-semibold leading-6 text-ink">{quote ? formatINR(quote.total) : "—"}</p>
            </div>
            <Button type="submit" loading={busy}>{mode === "new" ? "Review booking" : submitLabel}</Button>
          </div>
        ) : null}
      </form>

      {review ? (
        <Dialog
          open
          onOpenChange={(o) => !o && setReview(null)}
          title={mode === "new" ? "Confirm this booking?" : "Save these changes?"}
          description="Check the details with the guest before confirming."
          footer={
            <>
              <Button variant="secondary" onClick={() => setReview(null)}>Go back</Button>
              <Button onClick={() => { const r = review; setReview(null); onSubmit(r); }} loading={busy}>{submitLabel}</Button>
            </>
          }
        >
          <dl className="space-y-2 text-sm">
            <Row k="Guest" v={`${review.guestName}${review.guestPhone ? ` · ${review.guestPhone}` : ""}`} />
            {review.companyName ? <Row k="Company" v={review.companyName} /> : null}
            <Row k="Room" v={`${review.roomNumber} · ${review.ac ? "AC" : "Non-AC"}`} />
            <Row k="Dates" v={`${formatDate(review.checkIn)} to ${formatDate(review.checkOut)} (${daysBetween(review.checkIn, review.checkOut)} night${daysBetween(review.checkIn, review.checkOut) === 1 ? "" : "s"})`} />
            <Row k="Guests" v={`${review.adults} adult${review.adults === 1 ? "" : "s"}${review.children ? `, ${review.children} child${review.children === 1 ? "" : "ren"}` : ""}${review.extraBeds ? `, ${review.extraBeds} extra bed${review.extraBeds === 1 ? "" : "s"}` : ""}`} />
            <Row k="Total" v={quote ? formatINR(quote.total) : "—"} strong />
            {review.advance ? <Row k="Advance" v={`${formatINR(review.advance.amountPaise)} by ${METHOD_LABEL[review.advance.method] ?? review.advance.method}${review.advance.verified ? "" : " (to verify)"}`} /> : null}
            {review.checkInNow ? <Row k="Check-in" v="Guest checks in now" /> : null}
          </dl>
        </Dialog>
      ) : null}
    </>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-4", strong && "border-t border-line pt-2 text-base font-semibold")}>
      <dt className={strong ? "" : "text-ink-3"}>{k}</dt>
      <dd className="tabular text-right">{v}</dd>
    </div>
  );
}
