"use client";

import { useState } from "react";
import { QrCode } from "lucide-react";
import { Button, Dialog, Field, Input, MoneyInput, Segmented, Checkbox, ErrorNote, Notice, useToast } from "./ui";
import { useCan } from "./shell";
import { api, ApiError, newRef, refreshAll, useApi } from "@/lib/client/api";
import { saveDraft } from "@/lib/client/drafts";
import { formatINR, rupees, toPaise } from "@/lib/money";
import type { Settings } from "@/lib/settings";

type Kind = "advance" | "partial" | "final" | "refund";
type Method = "cash" | "upi" | "bank" | "other";

export interface PayTarget {
  id: number;
  code: string;
  guest_name: string;
  status: string;
}

/**
 * Records a payment or refund. Choosing UPI never confirms the money: staff tick that they saw
 * it arrive, or it is saved as waiting for verification and does not count yet.
 */
/**
 * The payment form's state and fields, shared by the Record payment dialog and the Quick bill
 * screen, so there is one way to record money. A fresh client reference per form instance makes
 * a double tap save one payment; remount the form (change its key) for the next payment.
 */
export function usePaymentForm({ b, balance, paid, pending = 0, onSaved }: { b: PayTarget; balance: number; paid: number; pending?: number; onSaved?: (receipt: string) => void }) {
  const openDue = Math.max(0, balance - pending);
  const toast = useToast();
  const canRefund = useCan("refunds", "create");
  const refundMode = balance < 0 && canRefund;
  const defaultKind: Kind = refundMode ? "refund" : b.status === "confirmed" ? "advance" : b.status === "checked_in" ? "partial" : "final";
  const [pickedKind, setKind] = useState<Kind | null>(null);
  const [amount, setAmount] = useState(balance < 0 ? rupees(-balance) : balance - pending > 0 ? rupees(balance - pending) : "");
  const [method, setMethod] = useState<Method>("cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [verified, setVerified] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ref] = useState(newRef);
  const paise = toPaise(amount);
  // Until staff pick a type, a payment that clears what is due is the final payment.
  const kind: Kind = pickedKind ?? (defaultKind === "partial" && paise && paise === openDue ? "final" : defaultKind);
  const mustVerify = method === "cash" || kind === "refund";

  const save = async (): Promise<boolean> => {
    // Amount problems show under the amount; the rest above the form.
    const amtErr = !paise || paise <= 0 ? "Enter the amount"
      : kind === "refund" && paise > paid ? `A refund can't be more than the ${formatINR(paid)} received`
      : kind !== "refund" && paise > openDue ? (openDue === 0 ? "Nothing more is due on this booking. Change the bill first if the guest owes more." : `Only ${formatINR(openDue)} is still due. Enter that amount, or change the bill first if the guest owes more.`)
      : null;
    setAmountError(amtErr);
    if (amtErr || !paise) { setError(null); document.getElementById("pay-amt")?.focus(); return false; }
    if (mustVerify && !verified) { setError(kind === "refund" ? "Confirm the refund was paid to the guest" : "Confirm the cash is in hand"); return false; }
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ id: number; receiptNo: string }>(`/api/bookings/${b.id}/payments`, {
        method: "POST",
        body: { clientRef: ref, kind, method, amountPaise: paise, reference: reference.trim() || null, note: note.trim() || null, verified },
      });
      toast(
        kind === "refund"
          ? `Refund of ${formatINR(paise)} recorded`
          : !verified
            ? `${formatINR(paise)} ${method === "upi" ? "UPI" : method} payment saved as waiting for verification`
            : `${formatINR(paise)} received from ${b.guest_name}`,
      );
      refreshAll();
      onSaved?.(res.receiptNo);
      return true;
    } catch (e) {
      // Offline: keep the payment on this device and send it when the server can be reached.
      // A refund needs the live balance, so it is never saved offline.
      if ((e as ApiError).status === 0 && kind !== "refund") {
        try {
          await saveDraft({
            id: ref, kind: "payment", savedAt: Date.now(), status: "pending",
            bookingId: b.id, bookingCode: b.code, guestName: b.guest_name,
            payload: { kind, method, amountPaise: paise, reference: reference.trim() || null, note: note.trim() || null, verified: method === "cash" ? verified : false },
          });
          toast(
            method === "cash"
              ? `${formatINR(paise)} cash saved on this device. It is not a receipt until it syncs.`
              : `${formatINR(paise)} ${method === "upi" ? "UPI" : method} saved on this device. After syncing it waits for verification.`,
            "info",
          );
          setBusy(false);
          return true;
        } catch {
          setError("Couldn't save the payment on this device. Write it down and try again.");
          setBusy(false);
          return false;
        }
      }
      setError((e as ApiError).message);
      setBusy(false);
      return false;
    }
  };

  const kinds = [
    { value: "advance" as Kind, label: "Advance" },
    { value: "partial" as Kind, label: "Part" },
    { value: "final" as Kind, label: "Final" },
    ...(canRefund ? [{ value: "refund" as Kind, label: "Refund" }] : []),
  ];

  const fields = (
    <div className="space-y-4">
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <Field label="Type">
        <Segmented ariaLabel="Payment type" className="w-full" value={kind} onChange={(k) => { setKind(k); setVerified(false); setError(null); }} options={kinds} />
      </Field>
      <Field label="Amount" htmlFor="pay-amt" required error={amountError ?? undefined}>
        <MoneyInput id="pay-amt" value={amount} onChange={setAmount} autoFocus />
        {kind !== "refund" && openDue > 0 ? (
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Quick amounts">
            {[{ label: "Full", p: openDue }, ...(openDue >= 20000 ? [{ label: "Half", p: Math.round(openDue / 2 / 100) * 100 }] : [])].map((c) => (
              <button key={c.label} type="button" onClick={() => { setAmount(rupees(c.p)); setAmountError(null); }} aria-pressed={paise === c.p}
                className={"press h-8 rounded-full border px-3 text-meta font-semibold tabular " + (paise === c.p ? "border-brand-600 bg-brand-100 text-brand-800" : "border-line-2 bg-surface text-ink-2 hover:bg-raised")}>
                {c.label} {formatINR(c.p)}
              </button>
            ))}
          </div>
        ) : null}
      </Field>
      <Field label={kind === "refund" ? "Paid back by" : "Paid by"}>
        <Segmented
          ariaLabel="Method"
          className="w-full"
          value={method}
          onChange={(m) => { setMethod(m); setVerified(false); }}
          options={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }, { value: "other", label: "Other" }]}
        />
      </Field>
      {method === "upi" && kind !== "refund" ? (
        <Button variant="secondary" className="w-full" onClick={() => setShowQr(true)}><QrCode className="h-4 w-4" /> Show UPI QR to guest</Button>
      ) : null}
      {method !== "cash" ? (
        <Field label="Reference" htmlFor="pay-ref" hint="Transaction ID (optional)">
          <Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} />
        </Field>
      ) : null}
      <Field label="Note" htmlFor="pay-note">
        <Input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Optional" />
      </Field>
      <Checkbox
        id="pay-ok"
        checked={verified}
        onChange={(ok) => { setVerified(ok); setError(null); }}
        label={kind === "refund" ? "I confirm this refund has been paid to the guest" : method === "cash" ? "I have the cash in hand" : "I have seen this money arrive in the account"}
        description={!mustVerify ? "Leave unticked if you haven't checked yet. It waits in Payments and doesn't count until someone verifies it." : undefined}
      />
      {!mustVerify && !verified ? <Notice tone="warn">This will be saved as waiting for verification, not as received.</Notice> : null}
    </div>
  );
  const saveLabel = kind === "refund" ? "Save refund" : !verified && !mustVerify ? "Save as waiting" : "Save payment";
  const qr = showQr ? <UpiQrDialog amountPaise={paise ?? 0} note={b.code} onClose={() => setShowQr(false)} /> : null;
  return { fields, save, saveLabel, busy, kind, canSave: !(mustVerify && !verified), showQr, qr, paise: paise ?? 0, verified, mustVerify };
}

export function PaymentDialog({ b, balance, paid, pending = 0, onClose, onSaved }: { b: PayTarget; balance: number; paid: number; pending?: number; onClose: () => void; onSaved?: (receipt: string) => void }) {
  const f = usePaymentForm({ b, balance, paid, pending, onSaved });
  return (
    <>
      <Dialog
        open={!f.showQr}
        onOpenChange={(v) => !v && onClose()}
        title={f.kind === "refund" ? "Record refund" : "Record payment"}
        description={`${b.code} · ${b.guest_name}. ${balance > 0 ? `${formatINR(balance)} is still due.` : balance < 0 ? `${formatINR(-balance)} is owed back to the guest.` : "Fully paid."}`}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button onClick={async () => { if (await f.save()) onClose(); }} loading={f.busy} disabled={!f.canSave}>{f.saveLabel}</Button>
          </>
        }
      >
        {f.fields}
      </Dialog>
      {f.qr}
    </>
  );
}

/** Shows the owner's static UPI QR. Showing it never marks anything as paid. */
export function UpiQrDialog({ amountPaise, note, onClose }: { amountPaise: number; note?: string; onClose: () => void }) {
  const settings = useApi<Settings>("/api/settings");
  const pay = settings.data?.payments;
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title="Pay by UPI"
      description={amountPaise ? `Amount: ${formatINR(amountPaise)}${note ? ` · ${note}` : ""}` : undefined}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="space-y-3 text-center">
        {!settings.data ? null : pay?.qrFileId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/files/${pay.qrFileId}`} alt="UPI QR code" className="mx-auto aspect-square w-full max-w-[280px] rounded-md border border-line bg-white object-contain p-2" />
        ) : (
          <Notice tone="warn">No UPI QR has been uploaded yet. The owner can add it in Settings.</Notice>
        )}
        {pay?.upiId ? <p className="text-sm"><span className="text-ink-3">UPI ID </span><span className="font-medium">{pay.upiId}</span>{pay.upiName ? <span className="text-ink-3"> · {pay.upiName}</span> : null}</p> : null}
        <p className="text-xs text-ink-3">Check that the money has arrived in the account before marking it as received.</p>
      </div>
    </Dialog>
  );
}
