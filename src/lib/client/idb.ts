"use client";

import { desktopInvoke, isDesktop } from "./platform";

/**
 * This device's saved data: a "cache" store for synced data and a "drafts" store for work saved
 * offline (bookings, expenses, payments). In a browser it lives in IndexedDB. In the Windows app it
 * lives in an encrypted SQLite file on the PC, through the app's own commands, so it survives
 * browser-data cleanups and is written in proper transactions.
 */
const DB_NAME = "alico-haven";
const VERSION = 1;
export type StoreName = "cache" | "drafts";

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB unavailable"));
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("cache")) db.createObjectStore("cache");
        if (!db.objectStoreNames.contains("drafts")) db.createObjectStore("drafts");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbp = null;
        reject(req.error);
      };
    });
  }
  return dbp;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

const browserStore = {
  get: <T>(store: StoreName, key: string) => tx<T | undefined>(store, "readonly", (s) => s.get(key) as IDBRequest<T | undefined>),
  set: (store: StoreName, key: string, value: unknown) => tx(store, "readwrite", (s) => s.put(value, key)).then(() => undefined),
  del: (store: StoreName, key: string) => tx(store, "readwrite", (s) => s.delete(key)).then(() => undefined),
  all: <T>(store: StoreName) => tx<T[]>(store, "readonly", (s) => s.getAll() as IDBRequest<T[]>),
  keys: (store: StoreName) => tx<IDBValidKey[]>(store, "readonly", (s) => s.getAllKeys()),
  clear: (store: StoreName) => tx(store, "readwrite", (s) => s.clear()).then(() => undefined),
};

const desktopStore = {
  get: async <T>(store: StoreName, key: string) => ((await desktopInvoke<T | null>("store_get", { store, key })) ?? undefined) as T | undefined,
  set: (store: StoreName, key: string, value: unknown) => desktopInvoke<void>("store_set", { store, key, value }),
  del: (store: StoreName, key: string) => desktopInvoke<void>("store_del", { store, key }),
  all: <T>(store: StoreName) => desktopInvoke<T[]>("store_all", { store }),
  clear: (store: StoreName) => desktopInvoke<void>("store_clear", { store }),
};

/**
 * Drafts saved in the browser storage of the Windows app before this release are moved into the
 * local database once, so nothing waiting to sync is lost.
 */
let moved: Promise<void> | null = null;
function moveBrowserDrafts(): Promise<void> {
  if (!moved) {
    moved = (async () => {
      try {
        if (typeof indexedDB === "undefined") return;
        const keys = await browserStore.keys("drafts");
        for (const k of keys) {
          const v = await browserStore.get("drafts", String(k));
          if (v !== undefined) await desktopStore.set("drafts", String(k), v);
        }
        if (keys.length) await browserStore.clear("drafts");
        await browserStore.clear("cache");
      } catch {
        // Nothing to move, or IndexedDB unavailable.
      }
    })();
  }
  return moved;
}

function backend() {
  if (isDesktop()) return moveBrowserDrafts().then(() => desktopStore);
  return Promise.resolve(browserStore);
}

export const idb = {
  get: <T>(store: StoreName, key: string) => backend().then((b) => b.get<T>(store, key)).catch(() => undefined),
  set: (store: StoreName, key: string, value: unknown) => backend().then((b) => b.set(store, key, value)).catch(() => undefined),
  /** Like set, but reports failure, for writes that must not be lost silently (drafts). */
  put: (store: StoreName, key: string, value: unknown) => backend().then((b) => b.set(store, key, value)),
  del: (store: StoreName, key: string) => backend().then((b) => b.del(store, key)).catch(() => undefined),
  all: <T>(store: StoreName) => backend().then((b) => b.all<T>(store)).catch(() => [] as T[]),
  clear: (store: StoreName) => backend().then((b) => b.clear(store)).catch(() => undefined),
};
