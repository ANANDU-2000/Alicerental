"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Check, WifiOff } from "lucide-react";
import { Button, Card, Field, Input, MoneyInput, Select, Textarea, Checkbox, Segmented, ErrorNote, Notice, Spinner, cn } from "./ui";
import { api, useApi, useOnline } from "@/lib/client/api";
import { billableUnits, charges } from "@/lib/pricing";
import { formatINR, rupees, toPaise } from "@/lib/money";
import { addDays, daysBetween, formatDate, isDate, todayIST } from "@/lib/time";
import type { StaySettings } from "@/lib/settings";
import { unitLabel } from "./booking-bits";

interface AvailRoom {
  id: number;
  number: string;
  floor: number;
  type: "AC" | "NON_AC";
  rate_paise: number;
  status: string;
  available: boolean;
  conflict: { code: string; guest_name: string; check_in: string; check_out: string } | null;
}

export interface BookingFormValues {
  checkIn: string;
  checkOut: string;
  roomId: number | null;
  guestName: string;
  guestPhone: string;
  guestCount: string;
  guestAddress: string;
  idProof: string;
  notes: string;
  rate: string;
  extra: string;
  extraNote: string;
  discount: string;
}

export interface BookingPayload {
  roomId: number;
  roomNumber: string;
  checkIn: string;
  checkOut: string;
  guestName: string;
  guestPhone: string | null;
  guestAddress: string | null;
  guestCount: number;
  idProof: string | null;
  notes: string | null;
  ratePaise: number;
  extraPaise: number;
  extraNote: string | null;
  discountPaise: number;
  advance: { amountPaise: number; method: "cash" | "upi" | "bank"; reference: string | null; confirmedReceived: true } | null;
}

export function emptyValues(from?: string | null, roomId?: number | null): BookingFormValues {
  const ci = from && isDate(from) ? from : todayIST();
  return { checkIn: ci, checkOut: addDays(ci, 1), roomId: roomId ?? null, guestName: "", guestPhone: "", guestCount: "1", guestAddress: "", idProof: "", notes: "", rate: "", extra: "", extraNote: "", discount: "" };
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
}) {
  const online = useOnline();
  const [v, setV] = useState<BookingFormValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [moreOpen, setMoreOpen] = useState(!!(initial.guestAddress || initial.idProof || initial.notes));
  const [chargesOpen, setChargesOpen] = useState(!!(initial.extra || initial.discount));
  const [adv, setAdv] = useState({ on: false, amount: "", method: "cash" as "cash" | "upi" | "bank", reference: "", confirmed: false });
  const rateTouched = useRef(mode === "edit" || !!initial.rate);
  const settings = useApi<{ stay: StaySettings }>("/api/settings");
  const stay = settings.data?.stay;

  const datesOk = isDate(v.checkIn) && isDate(v.checkOut) && v.checkOut > v.checkIn;
  const avail = useApi<{ rooms: AvailRoom[] }>(datesOk ? `/api/availability?from=${v.checkIn}&to=${v.checkOut}${excludeBookingId ? `&exclude=${excludeBookingId}` : ""}` : null);
  const rooms = avail.data?.rooms;
  const room = rooms?.find((r) => r.id === v.roomId) ?? null;

  // Prefill the price from the chosen room unless staff typed their own.
  useEffect(() => {
    if (room && !rateTouched.current) setV((x) => ({ ...x, rate: rupees(room.rate_paise) }));
  }, [room]);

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
    if (!datesOk || !stay || ratePaise === null) return null;
    const units = billableUnits({ mode: stay.billingMode, checkIn: v.checkIn, checkOut: v.checkOut, checkInTime: stay.checkInTime, checkOutTime: stay.checkOutTime, graceMinutes: stay.graceMinutes });
    return { units, ...charges({ ratePaise, units, extraPaise: extraPaise ?? 0, discountPaise: discountPaise ?? 0 }) };
  }, [datesOk, stay, v.checkIn, v.checkOut, ratePaise, extraPaise, discountPaise]);

  const nights = datesOk ? daysBetween(v.checkIn, v.checkOut) : 0;

  const validate = (): BookingPayload | null => {
    const e: Record<string, string> = {};
    if (!isDate(v.checkIn)) e.checkIn = "Choose a check-in date";
    if (!isDate(v.checkOut)) e.checkOut = "Choose a check-out date";
    else if (datesOk === false && isDate(v.checkIn)) e.checkOut = "Check-out must be after check-in";
    else if (nights > 60) e.checkOut = "A booking can be at most 60 nights";
    if (!v.roomId) e.roomId = "Choose a room";
    else if (room && !room.available) e.roomId = `Room ${room.number} is not free for these dates`;
    if (!v.guestName.trim()) e.guestName = "Enter the guest's name";
    if (v.guestPhone.trim() && !/^[0-9+ -]{6,20}$/.test(v.guestPhone.trim())) e.guestPhone = "Enter a valid phone number";
    const gc = Number(v.guestCount);
    if (!Number.isInteger(gc) || gc < 1 || gc > 10) e.guestCount = "1 to 10 guests";
    if (ratePaise === null || ratePaise <= 0) e.rate = "Enter the price";
    if (extraPaise === null) e.extra = "Enter a valid amount";
    if (discountPaise === null) e.discount = "Enter a valid amount";
    let advance: BookingPayload["advance"] = null;
    if (mode === "new" && adv.on) {
      const a = toPaise(adv.amount);
      if (!a || a <= 0) e.advAmount = "Enter the advance amount";
      else if (quote && a > quote.total) e.advAmount = "Advance is more than the total";
      if (!adv.confirmed) e.advConfirmed = "Tick this once the money is in hand or in the account";
      if (a && adv.confirmed) advance = { amountPaise: a, method: adv.method, reference: adv.reference.trim() || null, confirmedReceived: true };
    }
    setErrors(e);
    if (Object.values(e).some(Boolean)) {
      const first = Object.keys(e).find((k) => e[k]);
      if (first) document.getElementById(`f-${first}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      return null;
    }
    return {
      roomId: v.roomId!,
      roomNumber: room?.number ?? "",
      checkIn: v.checkIn,
      checkOut: v.checkOut,
      guestName: v.guestName.trim(),
      guestPhone: v.guestPhone.trim() || null,
      guestAddress: v.guestAddress.trim() || null,
      guestCount: gc,
      idProof: v.idProof.trim() || null,
      notes: v.notes.trim() || null,
      ratePaise: ratePaise!,
      extraPaise: extraPaise ?? 0,
      extraNote: v.extraNote.trim() || null,
      discountPaise: discountPaise ?? 0,
      advance,
    };
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const p = validate();
    if (p) onSubmit(p);
  };

  const saveDraft = () => {
    if (adv.on) setAdv((a) => ({ ...a, on: false }));
    const p = validate();
    if (p && onSaveDraft) onSaveDraft({ ...p, advance: null });
  };

  const floors = [0, 1];
  const unitWord = stay?.billingMode === "hours24" ? "day" : "night";

  return (
    <form onSubmit={submit} noValidate className="grid gap-5 lg:grid-cols-[1fr_320px] lg:items-start">
      <div className="space-y-5">
        {serverError ? <ErrorNote>{serverError}</ErrorNote> : null}

        <Card className="p-4 sm:p-5">
          <h2 className="mb-4 text-[15px] font-semibold">Dates</h2>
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
              {stay ? ` · check-in ${stay.checkInTime}, check-out ${stay.checkOutTime}` : ""}
            </p>
          ) : null}
        </Card>

        <Card className="p-4 sm:p-5" id="f-roomId">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold">Room</h2>
            {avail.loading && rooms ? <Spinner className="h-4 w-4" /> : null}
          </div>
          {!datesOk ? (
            <p className="text-sm text-ink-3">Choose dates to see which rooms are free.</p>
          ) : !rooms ? (
            avail.error ? <ErrorNote onRetry={avail.reload}>{avail.error}</ErrorNote> : <div className="flex justify-center py-6"><Spinner /></div>
          ) : (
            <div className="space-y-4">
              {avail.fromCache ? (
                <Notice tone="warn"><span className="flex items-center gap-2"><WifiOff className="h-4 w-4" />Offline: room availability shown here may be out of date.</span></Notice>
              ) : null}
              {floors.map((fl) => {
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
                            onClick={() => {
                              set("roomId", r.id);
                              if (!rateTouched.current) setV((x) => ({ ...x, roomId: r.id, rate: rupees(r.rate_paise) }));
                            }}
                            className={cn(
                              "relative min-h-[72px] rounded-xl border px-3 py-2.5 text-left transition-colors",
                              selected ? "border-brand-600 bg-brand-50 ring-1 ring-brand-600" : r.available ? "border-line-2 bg-surface hover:border-brand-500" : "cursor-not-allowed border-line bg-canvas opacity-70",
                            )}
                          >
                            {selected ? <Check className="absolute right-2 top-2 h-4 w-4 text-brand-700" /> : null}
                            <span className="block font-semibold">{r.number}</span>
                            <span className="block text-xs text-ink-3">{r.type === "AC" ? "AC" : "Non-AC"} · {formatINR(r.rate_paise)}</span>
                            {!r.available ? (
                              <span className="mt-0.5 block truncate text-xs font-medium text-bad-700">
                                {r.status === "maintenance" ? "Maintenance" : `Booked: ${r.conflict?.guest_name ?? ""}`}
                              </span>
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

        <Card className="p-4 sm:p-5">
          <h2 className="mb-4 text-[15px] font-semibold">Guest</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Guest name" htmlFor="f-guestName" required error={errors.guestName} className="sm:col-span-2">
              <Input id="f-guestName" autoComplete="off" value={v.guestName} onChange={(e) => set("guestName", e.target.value)} maxLength={100} aria-invalid={!!errors.guestName} />
            </Field>
            <Field label="Phone" htmlFor="f-guestPhone" error={errors.guestPhone}>
              <Input id="f-guestPhone" type="tel" inputMode="tel" autoComplete="off" value={v.guestPhone} onChange={(e) => set("guestPhone", e.target.value)} maxLength={20} aria-invalid={!!errors.guestPhone} />
            </Field>
            <Field label="Number of guests" htmlFor="f-guestCount" error={errors.guestCount}>
              <Input id="f-guestCount" type="number" inputMode="numeric" min={1} max={10} value={v.guestCount} onChange={(e) => set("guestCount", e.target.value)} />
            </Field>
          </div>
          <button type="button" onClick={() => setMoreOpen((o) => !o)} className="mt-4 flex items-center gap-1 text-sm font-medium text-brand-700" aria-expanded={moreOpen}>
            <ChevronDown className={cn("h-4 w-4 transition-transform", moreOpen && "rotate-180")} /> Address, ID and notes (optional)
          </button>
          {moreOpen ? (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Address" htmlFor="f-address" className="sm:col-span-2">
                <Input id="f-address" value={v.guestAddress} onChange={(e) => set("guestAddress", e.target.value)} maxLength={300} />
              </Field>
              <Field label="ID proof" htmlFor="f-id" hint="Type and last digits only, for example Aadhaar xx1234.">
                <Input id="f-id" value={v.idProof} onChange={(e) => set("idProof", e.target.value)} maxLength={60} />
              </Field>
              <Field label="Notes" htmlFor="f-notes">
                <Textarea id="f-notes" rows={2} value={v.notes} onChange={(e) => set("notes", e.target.value)} maxLength={500} />
              </Field>
            </div>
          ) : null}
        </Card>

        {mode === "new" ? (
          <Card className="p-4 sm:p-5">
            <Checkbox id="adv-on" checked={adv.on} onChange={(on) => setAdv((a) => ({ ...a, on }))} label="Record an advance payment" description={online ? "Only if the money has already been received." : "Payments can't be recorded offline. Record the advance after the booking syncs."} />
            {adv.on && online ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="Advance amount" htmlFor="f-advAmount" required error={errors.advAmount}>
                  <MoneyInput id="f-advAmount" value={adv.amount} onChange={(amount) => setAdv((a) => ({ ...a, amount }))} />
                </Field>
                <Field label="Paid by">
                  <Segmented ariaLabel="Payment method" className="w-full" value={adv.method} onChange={(method) => setAdv((a) => ({ ...a, method }))} options={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }]} />
                </Field>
                {adv.method !== "cash" ? (
                  <Field label="Reference" htmlFor="f-advRef" hint="UPI or bank transaction ID (optional)." className="sm:col-span-2">
                    <Input id="f-advRef" value={adv.reference} onChange={(e) => setAdv((a) => ({ ...a, reference: e.target.value }))} maxLength={80} />
                  </Field>
                ) : null}
                <div className="sm:col-span-2" id="f-advConfirmed">
                  <Checkbox id="adv-ok" checked={adv.confirmed} onChange={(confirmed) => setAdv((a) => ({ ...a, confirmed }))} label="I confirm this money has been received" />
                  {errors.advConfirmed ? <p className="mt-1 text-sm text-bad-700" role="alert">{errors.advConfirmed}</p> : null}
                </div>
              </div>
            ) : null}
          </Card>
        ) : null}
      </div>

      {/* Summary */}
      <div className="lg:sticky lg:top-6">
        <Card className="p-4 sm:p-5">
          <h2 className="mb-4 text-[15px] font-semibold">Charges</h2>
          <Field label={`Price per ${unitWord}`} htmlFor="f-rate" required error={errors.rate} hint={room && ratePaise !== null && ratePaise !== room.rate_paise ? `Room price is ${formatINR(room.rate_paise)}` : undefined}>
            <MoneyInput id="f-rate" value={v.rate} onChange={(r) => { rateTouched.current = true; set("rate", r); }} />
          </Field>
          <button type="button" onClick={() => setChargesOpen((o) => !o)} className="mt-3 flex items-center gap-1 text-sm font-medium text-brand-700" aria-expanded={chargesOpen}>
            <ChevronDown className={cn("h-4 w-4 transition-transform", chargesOpen && "rotate-180")} /> Extra charges or discount
          </button>
          {chargesOpen ? (
            <div className="mt-3 space-y-3">
              <Field label="Extra charges" htmlFor="f-extra" error={errors.extra}>
                <MoneyInput id="f-extra" value={v.extra} onChange={(x) => set("extra", x)} placeholder="0" />
              </Field>
              {extraPaise ? (
                <Field label="For" htmlFor="f-extraNote">
                  <Input id="f-extraNote" value={v.extraNote} onChange={(e) => set("extraNote", e.target.value)} placeholder="Extra bed, food…" maxLength={200} />
                </Field>
              ) : null}
              <Field label="Discount" htmlFor="f-discount" error={errors.discount}>
                <MoneyInput id="f-discount" value={v.discount} onChange={(x) => set("discount", x)} placeholder="0" />
              </Field>
            </div>
          ) : null}

          <dl className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-3">{quote ? `${unitLabel(stay!.billingMode, quote.units)} × ${formatINR(ratePaise ?? 0)}` : "Room charge"}</dt>
              <dd className="tabular">{quote ? formatINR(quote.roomCharge) : "—"}</dd>
            </div>
            {quote?.extra ? <div className="flex justify-between"><dt className="text-ink-3">Extra</dt><dd className="tabular">{formatINR(quote.extra)}</dd></div> : null}
            {quote?.discount ? <div className="flex justify-between"><dt className="text-ink-3">Discount</dt><dd className="tabular">− {formatINR(quote.discount)}</dd></div> : null}
            <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
              <dt>Total</dt>
              <dd className="tabular">{quote ? formatINR(quote.total) : "—"}</dd>
            </div>
            {mode === "new" && adv.on && toPaise(adv.amount) ? (
              <div className="flex justify-between text-ink-2">
                <dt>Balance after advance</dt>
                <dd className="tabular">{quote ? formatINR(quote.total - (toPaise(adv.amount) ?? 0)) : "—"}</dd>
              </div>
            ) : null}
          </dl>
          {stay && !stay.billingModeConfirmed ? (
            <p className="mt-3 text-xs text-warn-700">Billing rule ({stay.billingMode === "nights" ? "per night" : "per 24 hours"}) is waiting for the owner&apos;s confirmation in Settings.</p>
          ) : null}

          <div className="mt-5 space-y-2">
            {online ? (
              <Button type="submit" size="lg" className="w-full" loading={busy}>{submitLabel}</Button>
            ) : mode === "new" && onSaveDraft ? (
              <>
                <Button size="lg" className="w-full" onClick={saveDraft}>Save as offline draft</Button>
                <p className="text-xs text-ink-3">You&apos;re offline. The draft is not a booking yet. It will be sent when you&apos;re back online, and the room is only held once the server confirms it.</p>
              </>
            ) : (
              <Notice tone="warn">You&apos;re offline. Changes can be saved once you&apos;re back online.</Notice>
            )}
          </div>
        </Card>
      </div>
    </form>
  );
}
