"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { idb } from "./idb";

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public field?: string) {
    super(message);
  }
}

/** JSON request to our API. Throws ApiError (status 0 = network unreachable). */
export async function api<T = unknown>(url: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? "GET",
      headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    markUnreachable();
    throw new ApiError(0, "You're offline. Check the connection and try again.", "offline");
  }
  markReachable();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !location.pathname.startsWith("/login")) {
      location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    }
    throw new ApiError(res.status, (data as { error?: string }).error ?? "Something went wrong", (data as { code?: string }).code, (data as { field?: string }).field);
  }
  return data as T;
}

/* ---- Online status ----
 * "Online" means the server answers, not only that Wi-Fi is on: a router with no internet, or a
 * server that is down, counts as offline, so staff get the offline drafts instead of errors. */

/** Fired when the server can be reached again; listeners treat it like the browser's "online". */
export const BACK_ONLINE = "ah:online";
const REACH_EVT = "ah:reach";
let reachable = true;
let pinger: ReturnType<typeof setInterval> | null = null;

function markUnreachable() {
  if (typeof window === "undefined" || !reachable) return;
  reachable = false;
  window.dispatchEvent(new Event(REACH_EVT));
  if (!pinger) {
    pinger = setInterval(async () => {
      if (!navigator.onLine) return;
      try {
        const r = await fetch("/api/health", { cache: "no-store", credentials: "same-origin" });
        if (r.ok) markReachable();
      } catch {
        // still unreachable
      }
    }, 15_000);
  }
}

function markReachable() {
  if (typeof window === "undefined" || reachable) return;
  reachable = true;
  if (pinger) { clearInterval(pinger); pinger = null; }
  window.dispatchEvent(new Event(REACH_EVT));
  window.dispatchEvent(new Event(BACK_ONLINE));
}

/** True when the browser is connected and the server last answered. */
export function isOnline() {
  return typeof navigator === "undefined" ? true : navigator.onLine && reachable;
}

function subscribeOnline(cb: () => void) {
  const onBack = () => { if (!reachable) markReachable(); cb(); };
  window.addEventListener("online", onBack);
  window.addEventListener("offline", cb);
  window.addEventListener(REACH_EVT, cb);
  return () => {
    window.removeEventListener("online", onBack);
    window.removeEventListener("offline", cb);
    window.removeEventListener(REACH_EVT, cb);
  };
}
export function useOnline() {
  return useSyncExternalStore(subscribeOnline, isOnline, () => true);
}

/* ---- Data refresh bus: mutations call refreshAll() so every open view reloads ---- */

const listeners = new Set<() => void>();
export function refreshAll() {
  listeners.forEach((l) => l());
}

export interface Query<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  /** Data shown came from this device's cache because the server could not be reached. */
  fromCache: boolean;
  cachedAt: number | null;
  /** A saved copy is on screen while the live answer loads; show that it is being updated. */
  updating: boolean;
  reload: () => void;
}

/**
 * Fetches a GET endpoint. Shows the last synced copy from IndexedDB at once, then the server's
 * answer. Offline, the cached copy stays on screen with `fromCache` set.
 */
export function useApi<T>(url: string | null): Query<T> {
  const [state, setState] = useState<Omit<Query<T>, "reload">>({ data: undefined, error: null, loading: !!url, fromCache: false, cachedAt: null, updating: false });
  const [tick, setTick] = useState(0);
  const lastFetch = useRef(0);
  const shownUrl = useRef<string | null>(null);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    const onRefresh = () => setTick((t) => t + 1);
    const onFocus = () => {
      if (Date.now() - lastFetch.current > 30_000) setTick((t) => t + 1);
    };
    listeners.add(onRefresh);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onRefresh);
    window.addEventListener(BACK_ONLINE, onRefresh);
    return () => {
      listeners.delete(onRefresh);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onRefresh);
      window.removeEventListener(BACK_ONLINE, onRefresh);
    };
  }, []);

  useEffect(() => {
    if (!url) {
      setState({ data: undefined, error: null, loading: false, fromCache: false, cachedAt: null, updating: false });
      return;
    }
    let cancelled = false;
    const key = `GET ${url}`;
    // A different address (another tab, filter or day) must not keep showing the last one's data,
    // or an empty list from one view reads as "nothing here" in the next while it loads.
    const sameView = shownUrl.current === url;
    shownUrl.current = url;
    setState((s) => (sameView ? { ...s, loading: true, error: null } : { data: undefined, error: null, loading: true, fromCache: false, cachedAt: null, updating: false }));
    // Show the cached copy while the network request runs (only if nothing is on screen yet).
    // It is not flagged as cached yet: the "may be out of date" notice is only for when the live request fails.
    idb.get<{ at: number; data: T }>("cache", key).then((c) => {
      if (cancelled || !c) return;
      setState((s) => (s.data === undefined && s.loading ? { ...s, data: c.data, cachedAt: c.at, updating: true } : s));
    });
    lastFetch.current = Date.now();
    api<T>(url)
      .then((data) => {
        if (cancelled) return;
        setState({ data, error: null, loading: false, fromCache: false, cachedAt: Date.now(), updating: false });
        idb.set("cache", key, { at: Date.now(), data });
        try { localStorage.setItem("ah:lastSync", String(Date.now())); window.dispatchEvent(new Event("ah:lastsync")); } catch {}
      })
      .catch(async (e: ApiError) => {
        if (cancelled) return;
        if (e.status === 0) {
          const c = await idb.get<{ at: number; data: T }>("cache", key);
          if (cancelled) return;
          if (c) return setState({ data: c.data, error: null, loading: false, fromCache: true, cachedAt: c.at, updating: false });
        }
        setState((s) => ({ ...s, error: e.message, loading: false, fromCache: s.data !== undefined, updating: false }));
      });
    return () => {
      cancelled = true;
    };
  }, [url, tick]);

  return { ...state, reload };
}

export function newRef(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16));
}

/** Uploads one file (image, or PDF for expense receipts). Returns the stored file id. */
export async function uploadFile(kind: "room_photo" | "upi_qr" | "logo" | "expense_receipt" | "guest_id", file: File, refId?: number): Promise<string> {
  const fd = new FormData();
  fd.set("kind", kind);
  if (refId) fd.set("refId", String(refId));
  fd.set("file", file);
  let res: Response;
  try {
    res = await fetch("/api/files", { method: "POST", body: fd, credentials: "same-origin" });
  } catch {
    markUnreachable();
    throw new ApiError(0, "You're offline. Check the connection and try again.", "offline");
  }
  markReachable();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? "Upload failed");
  return (data as { id: string }).id;
}
