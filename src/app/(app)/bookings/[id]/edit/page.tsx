"use client";

import Link from "next/link";
import { use, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader, Spinner, ErrorNote, Notice, useToast } from "@/components/ui";
import { BookingForm, type BookingPayload } from "@/components/booking-form";
import { api, useApi, ApiError, refreshAll } from "@/lib/client/api";
import { rupees } from "@/lib/money";
import type { BookingRow } from "@/lib/bookings";

export default function EditBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const toast = useToast();
  const q = useApi<{ booking: BookingRow }>(`/api/bookings/${id}`);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const b = q.data?.booking;

  const submit = async (p: BookingPayload) => {
    if (!b) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/bookings/${b.id}`, {
        method: "PATCH",
        body: {
          version: b.version, roomId: p.roomId, checkIn: p.checkIn, checkOut: p.checkOut, ratePaise: p.ratePaise, extraPaise: p.extraPaise,
          extraNote: p.extraNote, discountPaise: p.discountPaise, guestName: p.guestName, guestPhone: p.guestPhone, guestAddress: p.guestAddress,
          guestCount: p.guestCount, idProof: p.idProof, notes: p.notes,
        },
      });
      toast("Booking updated");
      refreshAll();
      router.push(`/bookings/${b.id}`);
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <div className="animate-fade-in">
      <Link href={`/bookings/${id}`} className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Back to booking
      </Link>
      <PageHeader title={b ? `Edit ${b.code}` : "Edit booking"} subtitle={b ? b.guest_name : undefined} />
      {q.error && !b ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      {!b ? (
        q.error ? null : <div className="flex justify-center py-10"><Spinner /></div>
      ) : b.status === "checked_out" || b.status === "cancelled" ? (
        <Notice tone="warn">This booking is closed, so it can no longer be changed.</Notice>
      ) : (
        <BookingForm
          mode="edit"
          excludeBookingId={b.id}
          lockCheckIn={b.status === "checked_in"}
          initial={{
            checkIn: b.check_in, checkOut: b.check_out, roomId: b.room_id, guestName: b.guest_name, guestPhone: b.guest_phone ?? "",
            guestCount: String(b.guest_count), guestAddress: b.guest_address ?? "", idProof: b.id_proof ?? "", notes: b.notes ?? "",
            rate: rupees(b.rate_paise), extra: b.extra_paise ? rupees(b.extra_paise) : "", extraNote: b.extra_note ?? "", discount: b.discount_paise ? rupees(b.discount_paise) : "",
          }}
          submitLabel="Save changes"
          onSubmit={submit}
          serverError={error}
          busy={busy}
        />
      )}
    </div>
  );
}
