"use client";

import { useCallback, useEffect, useState } from "react";
import { idb } from "./idb";
import { api, ApiError, refreshAll, BACK_ONLINE } from "./api";
import { isDesktop, desktop, logLocal } from "./platform";
import { formatINR } from "@/lib/money";
import type { BookingPayload } from "@/components/booking-form";

interface DraftBase {
  id: string; // also the clientRef, so a resubmit can never create a duplicate
  savedAt: number;
  status: "pending" | "conflict" | "error";
  error?: string;
}
/** A booking saved on this device while offline. It is NOT a booking until the server confirms it. */
export interface BookingDraft extends DraftBase {
  kind?: "booking"; // drafts saved before expenses could be drafted have no kind
  payload: Omit<BookingPayload, "advance" | "checkInNow">;
}
/** An expense saved on this device while offline. Receipts can only be attached once online. */
export interface ExpenseDraft extends DraftBase {
  kind: "expense";
  payload: { title: string; category: string; amountPaise: number; spentOn: string; method: string; notes: string | null };
}
/**
 * A payment recorded on this device while offline. It is NOT a receipt until the server saves it.
 * UPI and bank payments are always sent as waiting for verification, whatever was ticked offline,
 * so an offline record can never become a verified UPI payment by itself. Cash is sent as received
 * only because staff confirmed it is in hand.
 */
export interface PaymentDraft extends DraftBase {
  kind: "payment";
  bookingId: number;
  bookingCode: string;
  guestName: string;
  payload: { kind: "advance" | "partial" | "final"; method: "cash" | "upi" | "bank" | "other"; amountPaise: number; reference: string | null; note: string | null; verified: boolean };
}
export type Draft = BookingDraft | ExpenseDraft | PaymentDraft;
export const isExpenseDraft = (d: Draft): d is ExpenseDraft => d.kind === "expense";
export const isPaymentDraft = (d: Draft): d is PaymentDraft => d.kind === "payment";

/** What a draft is, in a few words, for the sync list and the local history. */
export function draftLabel(d: Draft): string {
  if (isExpenseDraft(d)) return `Expense ${d.payload.title} ${formatINR(d.payload.amountPaise)}`;
  if (isPaymentDraft(d)) return `Payment ${formatINR(d.payload.amountPaise)} ${d.payload.method.toUpperCase()} for ${d.bookingCode} ${d.guestName}`;
  return `Booking draft for ${d.payload.guestName}, room ${d.payload.roomNumber}, ${d.payload.checkIn} to ${d.payload.checkOut}`;
}

/** The payment exactly as it will be sent: UPI, bank and other always wait for verification. */
export function paymentBody(d: PaymentDraft) {
  const verified = d.payload.method === "cash" ? d.payload.verified : false;
  return { ...d.payload, verified, clientRef: d.id };
}

const EVT = "ah:drafts";
const emit = () => window.dispatchEvent(new Event(EVT));

/** Saves work on this device. Throws if it could not be saved, so the form can say so. */
export async function saveDraft(d: Draft) {
  await idb.put("drafts", d.id, d);
  logLocal("queued", d.id, `Saved offline: ${draftLabel(d)}`);
  emit();
}

export async function removeDraft(id: string) {
  const d = await idb.get<Draft>("drafts", id);
  await idb.del("drafts", id);
  if (d) logLocal("discarded", id, `Discarded on this device: ${draftLabel(d)}`);
  emit();
}

/** Puts a draft that failed for a passing reason (server error) back in the queue. */
export async function retryDraft(id: string) {
  const d = await idb.get<Draft>("drafts", id);
  if (!d) return;
  await idb.put("drafts", id, { ...d, status: "pending", error: undefined });
  logLocal("retry", id, `Retry: ${draftLabel(d)}`);
  emit();
}

export function useDrafts() {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const load = useCallback(() => {
    idb.all<Draft>("drafts").then((xs) => setDrafts(xs.sort((a, b) => a.savedAt - b.savedAt)));
  }, []);
  useEffect(() => {
    load();
    window.addEventListener(EVT, load);
    return () => window.removeEventListener(EVT, load);
  }, [load]);
  return drafts;
}

let syncing = false;

export interface SyncResult { confirmed: { name: string; code: string }[]; expenses: number; payments: number; conflicts: number; failed: number }

/** Sends pending drafts to the server. The server checks availability; conflicts stay as drafts. */
export async function syncDrafts(): Promise<SyncResult | null> {
  if (syncing || !navigator.onLine) return null;
  syncing = true;
  const out: SyncResult = { confirmed: [], expenses: 0, payments: 0, conflicts: 0, failed: 0 };
  try {
    const drafts = (await idb.all<Draft>("drafts")).filter((d) => d.status === "pending");
    for (const d of drafts) {
      try {
        if (isExpenseDraft(d)) {
          await api("/api/expenses", { method: "POST", body: { ...d.payload, receiptFile: null, clientRef: d.id } });
          await idb.del("drafts", d.id);
          logLocal("synced", d.id, `Saved on the server: ${draftLabel(d)}`);
          out.expenses++;
        } else if (isPaymentDraft(d)) {
          const res = await api<{ id: number; receiptNo: string; duplicate?: boolean }>(`/api/bookings/${d.bookingId}/payments`, { method: "POST", body: paymentBody(d) });
          await idb.del("drafts", d.id);
          logLocal("synced", d.id, `Saved on the server as receipt ${res.receiptNo}${paymentBody(d).verified ? "" : " (waiting for verification)"}: ${draftLabel(d)}`);
          out.payments++;
        } else {
          const res = await api<{ id: number; code?: string }>("/api/bookings", { method: "POST", body: { ...stripNumber(d.payload), clientRef: d.id } });
          await idb.del("drafts", d.id);
          logLocal("synced", d.id, `Booked on the server as ${res.code ?? `#${res.id}`}: ${draftLabel(d)}`);
          out.confirmed.push({ name: d.payload.guestName, code: res.code ?? `#${res.id}` });
        }
      } catch (e) {
        const err = e as ApiError;
        if (err.status === 0) break; // went offline again
        if (err.status === 401) break;
        // 409: the room was taken. A payment refused for its amount (the bill changed meanwhile)
        // also needs a person to look; neither is retried on its own or overwritten.
        const status: Draft["status"] = err.status === 409 || (isPaymentDraft(d) && err.code === "overpayment") ? "conflict" : "error";
        if (status === "conflict") out.conflicts++;
        else out.failed++;
        await idb.set("drafts", d.id, { ...d, status, error: err.message });
        logLocal(status, d.id, `Not saved: ${draftLabel(d)}. ${err.message}`);
      }
    }
  } finally {
    syncing = false;
    emit();
    if (out.confirmed.length || out.expenses || out.payments) refreshAll();
    markSynced();
    if (isDesktop() && (out.conflicts || out.failed)) {
      void desktop.notify("Alico Haven: sync needs a look", `${out.conflicts + out.failed} item(s) were not saved. Open the app to check them.`);
    }
  }
  return out;
}

/** Retry sync on its own: when the connection comes back, and every 2 minutes while drafts wait. */
export function useAutoSync(onResult: (r: SyncResult) => void) {
  useEffect(() => {
    let alive = true;
    const go = () => syncDrafts().then((r) => alive && r && onResult(r));
    window.addEventListener("online", go);
    window.addEventListener(BACK_ONLINE, go);
    const t = setInterval(go, 120_000);
    return () => { alive = false; window.removeEventListener("online", go); window.removeEventListener(BACK_ONLINE, go); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/* ---- Last successful contact with the server ---- */
const SYNC_KEY = "ah:lastSync";
const SYNC_EVT = "ah:lastsync";
export function markSynced() {
  if (!navigator.onLine) return;
  try { localStorage.setItem(SYNC_KEY, String(Date.now())); } catch {}
  window.dispatchEvent(new Event(SYNC_EVT));
}
export function useLastSync(): number | null {
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const read = () => { const v = Number(localStorage.getItem(SYNC_KEY)); setAt(v > 0 ? v : null); };
    read();
    window.addEventListener(SYNC_EVT, read);
    window.addEventListener("storage", read);
    return () => { window.removeEventListener(SYNC_EVT, read); window.removeEventListener("storage", read); };
  }, []);
  return at;
}

function stripNumber(p: BookingDraft["payload"]) {
  const { roomNumber: _n, ...rest } = p;
  return rest;
}
