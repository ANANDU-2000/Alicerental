"use client";

import { useCallback, useEffect, useState } from "react";
import { idb } from "./idb";
import { api, ApiError, refreshAll } from "./api";

/** A booking saved on this device while offline. It is NOT a booking until the server confirms it. */
export interface Draft {
  id: string; // also the clientRef, so a resubmit can never create a duplicate
  savedAt: number;
  status: "pending" | "conflict" | "error";
  error?: string;
  payload: {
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
    ratePaise?: number;
    extraPaise: number;
    extraNote: string | null;
    discountPaise: number;
  };
}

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

export interface SyncResult { confirmed: { name: string; code: string }[]; conflicts: number; failed: number }

/** Sends pending drafts to the server. The server checks availability; conflicts stay as drafts. */
export async function syncDrafts(): Promise<SyncResult | null> {
  if (syncing || !navigator.onLine) return null;
  syncing = true;
  const out: SyncResult = { confirmed: [], conflicts: 0, failed: 0 };
  try {
    const drafts = (await idb.all<Draft>("drafts")).filter((d) => d.status === "pending");
    for (const d of drafts) {
      try {
        const res = await api<{ id: number; code?: string }>("/api/bookings", { method: "POST", body: { ...d.payload, clientRef: d.id } });
        await idb.del("drafts", d.id);
        out.confirmed.push({ name: d.payload.guestName, code: res.code ?? `#${res.id}` });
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
    if (out.confirmed.length) refreshAll();
  }
  return out;
}
