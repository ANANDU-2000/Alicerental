"use client";

/**
 * The Windows app (Tauri) loads this same web app. When it does, Tauri adds a small bridge to the
 * page, and the page uses it for the local database, backups, printing and updates. In a normal
 * browser or the installed PWA there is no bridge and everything works as before.
 */
type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
interface TauriInternals { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> }

function internals(): TauriInternals | null {
  if (typeof window === "undefined") return null;
  const t = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  return t && typeof t.invoke === "function" ? t : null;
}

export function isDesktop(): boolean {
  return internals() !== null;
}

/** Calls a command of the Windows app. Throws when not running inside it. */
export const desktopInvoke: Invoke = async <T,>(cmd: string, args?: Record<string, unknown>) => {
  const t = internals();
  if (!t) throw new Error("Only available in the Windows app");
  return (await t.invoke(cmd, args ?? {})) as T;
};

export interface DesktopInfo {
  version: string;
  server: string;
  dbPath: string;
  dbBytes: number;
  encrypted: boolean;
  keyStore: string;
  backupsDir: string;
  lastLocalBackup: number | null;
  lastCloudBackup: number | null;
  counts: { cache: number; drafts: number; history: number };
}

export interface LocalEvent { at: number; kind: string; ref: string | null; text: string }
export interface BackupFile { name: string; path: string; bytes: number; modified: number }
export interface BackupCheck { ok: boolean; problem: string | null; drafts: number; cache: number; schema: number }
export interface UpdateInfo { available: boolean; current: string; version: string | null; notes: string | null; date: string | null }

export const desktop = {
  info: () => desktopInvoke<DesktopInfo>("desktop_info"),
  history: (limit = 100) => desktopInvoke<LocalEvent[]>("history_list", { limit }),
  log: (kind: string, ref: string | null, text: string) => desktopInvoke<void>("history_add", { kind, ref, text }).catch(() => undefined),
  notify: (title: string, body: string) => desktopInvoke<void>("notify", { title, body }).catch(() => undefined),
  backupNow: () => desktopInvoke<BackupFile>("backup_local"),
  backups: () => desktopInvoke<BackupFile[]>("backup_list"),
  checkBackup: (name: string) => desktopInvoke<BackupCheck>("backup_validate", { name }),
  restoreBackup: (name: string) => desktopInvoke<BackupFile>("backup_restore", { name }),
  openBackupsFolder: () => desktopInvoke<void>("open_backups_folder"),
  print: () => desktopInvoke<void>("print_page"),
  checkUpdate: () => desktopInvoke<UpdateInfo>("update_check"),
  installUpdate: () => desktopInvoke<void>("update_install"),
};

/** Logs to the Windows app's local history when running there; does nothing in a browser. */
export function logLocal(kind: string, ref: string | null, text: string) {
  if (isDesktop()) void desktop.log(kind, ref, text);
}

/**
 * Opens the print dialog. In the Windows app this uses Windows' own print dialog (printer, paper
 * size, copies); in a browser, the browser's. Printing never marks anything as paid.
 * Returns false and an explanation when the dialog could not be opened.
 */
export async function printPage(): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    if (isDesktop()) await desktop.print();
    else window.print();
    return { ok: true };
  } catch (e) {
    try {
      window.print();
      return { ok: true };
    } catch {
      return { ok: false, error: `Couldn't open the print dialog. Check that a printer is installed in Windows Settings, Printers. ${String(e)}` };
    }
  }
}
