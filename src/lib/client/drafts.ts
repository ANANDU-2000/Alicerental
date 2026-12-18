"use client";

import { useCallback, useEffect, useState } from "react";
import { idb } from "./idb";
import { api, ApiError, refreshAll } from "./api";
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
export type Draft = BookingDraft | ExpenseDraft;
export const isExpenseDraft = (d: Draft): d is ExpenseDraft => d.kind === "expense";

const EVT = "ah:drafts";
const emit = () => window.dispatchEvent(new Event(EVT));

export async function saveDraft(d: Draft) {
  await idb.set("drafts", d.id, d);
  emit();
}

export async function removeDraft(id: string) {
  await idb.del("drafts", id);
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

export interface SyncResult { confirmed: { name: string; code: string }[]; expenses: number; conflicts: number; failed: number }

/** Sends pending drafts to the server. The server checks availability; conflicts stay as drafts. */
export async function syncDrafts(): Promise<SyncResult | null> {
  if (syncing || !navigator.onLine) return null;
  syncing = true;
  const out: SyncResult = { confirmed: [], expenses: 0, conflicts: 0, failed: 0 };
  try {
    const drafts = (await idb.all<Draft>("drafts")).filter((d) => d.status === "pending");
    for (const d of drafts) {
      try {
        if (isExpenseDraft(d)) {
          await api("/api/expenses", { method: "POST", body: { ...d.payload, receiptFile: null, clientRef: d.id } });
          await idb.del("drafts", d.id);
          out.expenses++;
        } else {
          const res = await api<{ id: number; code?: string }>("/api/bookings", { method: "POST", body: { ...stripNumber(d.payload), clientRef: d.id } });
          await idb.del("drafts", d.id);
          out.confirmed.push({ name: d.payload.guestName, code: res.code ?? `#${res.id}` });
        }
      } catch (e) {
        const err = e as ApiError;
        if (err.status === 0) break; // went offline again
        if (err.status === 401) break;
        const status: Draft["status"] = err.status === 409 ? "conflict" : "error";
        if (status === "conflict") out.conflicts++;
        else out.failed++;
        await idb.set("drafts", d.id, { ...d, status, error: err.message });
      }
    }
  } finally {
    syncing = false;
    emit();
    if (out.confirmed.length || out.expenses) refreshAll();
    markSynced();
  }
  return out;
}

/** Retry sync on its own: when the connection comes back, and every 2 minutes while drafts wait. */
export function useAutoSync(onResult: (r: SyncResult) => void) {
  useEffect(() => {
    let alive = true;
    const go = () => syncDrafts().then((r) => alive && r && onResult(r));
    window.addEventListener("online", go);
    const t = setInterval(go, 120_000);
    return () => { alive = false; window.removeEventListener("online", go); clearInterval(t); };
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
