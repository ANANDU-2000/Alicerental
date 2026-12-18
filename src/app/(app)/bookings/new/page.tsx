"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PageHeader, Spinner, useToast } from "@/components/ui";
import { BookingForm, emptyValues, type BookingFormValues, type BookingPayload } from "@/components/booking-form";
import { rupees as _r } from "@/lib/money";
import { api, ApiError, newRef, refreshAll } from "@/lib/client/api";
import { idb } from "@/lib/client/idb";
import { removeDraft, saveDraft, type BookingDraft as Draft } from "@/lib/client/drafts";

function NewBookingInner() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const draftId = params.get("draft");
  const ref = useRef<string>(draftId ?? newRef());
  const [initial, setInitial] = useState<BookingFormValues | null>(draftId ? null : emptyValues(params.get("from"), Number(params.get("room")) || null));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!draftId) return;
    idb.get<Draft>("drafts", draftId).then((d) => {
      if (!d) return setInitial(emptyValues());
      const p = d.payload;
      setError(d.error ?? null);
      setInitial({
        ...emptyValues(p.checkIn),
        checkIn: p.checkIn, checkOut: p.checkOut, roomId: p.roomId, ac: p.ac ?? true, guestName: p.guestName, guestPhone: p.guestPhone ?? "",
        adults: p.adults ?? 2, children: p.children ?? 0, extraBeds: p.extraBeds ?? 0, arrivalTime: p.arrivalTime ?? "",
        guestAddress: p.guestAddress ?? "", idProof: p.idProof ?? "", notes: p.notes ?? "",
        companyName: p.companyName ?? "", companyAddress: p.companyAddress ?? "", companyContact: p.companyContact ?? "", companyGstin: p.companyGstin ?? "",
        rate: p.ratePaise ? _r(p.ratePaise) : "", extra: p.extraPaise ? _r(p.extraPaise) : "", extraNote: p.extraNote ?? "", discount: p.discountPaise ? _r(p.discountPaise) : "",
      });
    });
  }, [draftId]);

  const toDraft = async (p: BookingPayload) => {
    const { advance: _a, checkInNow: _c, ...payload } = p;
    await saveDraft({ id: ref.current, savedAt: Date.now(), status: "pending", payload });
    toast("Saved on this device. It will be booked when you're back online and the room is still free.", "info");
    router.push("/bookings");
  };

  const submit = async (p: BookingPayload) => {
    setBusy(true);
    setError(null);
    try {
      const { roomNumber: _n, ...body } = p;
      const res = await api<{ id: number; code?: string }>("/api/bookings", { method: "POST", body: { ...body, clientRef: ref.current } });
      if (draftId) await removeDraft(draftId);
      refreshAll();
      toast(p.checkInNow ? `${p.guestName} checked in to room ${p.roomNumber}` : `Booking ${res.code ?? ""} confirmed for ${p.guestName}`);
      router.push(`/bookings/${res.id}`);
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 0) {
        setBusy(false);
        setError("The connection dropped. Try again, or save this as an offline draft.");
        return;
      }
      setError(err.message);
      setBusy(false);
      if (err.code === "overlap") refreshAll();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <div className="animate-rise">
      <PageHeader title={draftId ? "Finish draft booking" : params.get("walkin") === "1" ? "Walk-in" : "New booking"} subtitle={params.get("walkin") === "1" ? "Book today and check the guest in now. Dates, room and guest name are all that's required." : "Dates, room and guest name are all that's required."} />
      {!initial ? <div className="flex justify-center py-10"><Spinner /></div> : (
        <BookingForm mode="new" walkIn={params.get("walkin") === "1"} initial={initial} submitLabel="Confirm booking" onSubmit={submit} onSaveDraft={toDraft} serverError={error} busy={busy} />
      )}
    </div>
  );
}

export default function NewBookingPage() {
  return (
    <Suspense>
      <NewBookingInner />
    </Suspense>
  );
}
