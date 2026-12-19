"use client";

import { useCallback, useEffect, useState } from "react";
import { Monitor, DatabaseBackup, FolderOpen, RefreshCw, History, RotateCcw, Download } from "lucide-react";
import { Card, CardHeader, Button, Badge, Notice, Dialog, useToast } from "./ui";
import { desktop, isDesktop, type BackupFile, type DesktopInfo, type LocalEvent, type UpdateInfo } from "@/lib/client/platform";
import { formatDateTime } from "@/lib/time";

const when = (ms: number | null) => (ms ? formatDateTime(new Date(ms)) : "Never");
const size = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

/** "This computer" in Settings: only shown inside the Windows app. */
export function DesktopPanel({ isOwner }: { isOwner: boolean }) {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(isDesktop()), []);
  if (!on) return null;
  return <DesktopCard isOwner={isOwner} />;
}

function DesktopCard({ isOwner }: { isOwner: boolean }) {
  const toast = useToast();
  const [info, setInfo] = useState<DesktopInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [showRestore, setShowRestore] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const load = useCallback(() => {
    desktop.info().then(setInfo, (e) => setError(String(e)));
  }, []);
  useEffect(load, [load]);

  const run = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    try { await fn(); } catch (e) { toast(String(e), "bad"); } finally { setBusy(null); load(); }
  };

  return (
    <Card className="lg:col-span-2">
      <CardHeader icon={<Monitor />} title="This computer" subtitle={info ? `Alico Haven for Windows, version ${info.version}` : "Alico Haven for Windows"} />
      <div className="space-y-4 border-t border-line px-4 py-4 text-sm sm:px-5">
        {error ? <Notice tone="bad">{error}</Notice> : null}
        {info ? (
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <Row label="Offline data">{size(info.dbBytes)} · {info.encrypted ? "encrypted" : "not encrypted"}</Row>
            <Row label="Waiting to sync">{info.counts.drafts === 0 ? "Nothing" : <Badge tone="info">{info.counts.drafts} item{info.counts.drafts === 1 ? "" : "s"}</Badge>}</Row>
            <Row label="Last backup on this computer">{when(info.lastLocalBackup)}</Row>
            <Row label="Last cloud backup saved here">{when(info.lastCloudBackup)}</Row>
            <Row label="Key kept in">{info.keyStore}</Row>
            <Row label="Server">{new URL(info.server).host}</Row>
          </dl>
        ) : null}
        <p className="text-ink-3">
          The app backs up this computer's offline data every day. Backups are in {info ? <span className="font-medium text-ink-2">{info.backupsDir}</span> : "Documents, Alico Haven, Backups"}. They hold
          drafts and saved screens, can only be opened on this computer and Windows account, and never change data on the server.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={busy === "backup"} onClick={() => run("backup", async () => { const b = await desktop.backupNow(); toast(`Backup saved: ${b.name}`); })}>
            <DatabaseBackup className="h-4 w-4" /> Back up now
          </Button>
          <Button variant="secondary" onClick={() => run("folder", () => desktop.openBackupsFolder())}><FolderOpen className="h-4 w-4" /> Open backups folder</Button>
          {isOwner ? <Button variant="secondary" onClick={() => setShowRestore(true)}><RotateCcw className="h-4 w-4" /> Restore…</Button> : null}
          <Button variant="secondary" onClick={() => setShowHistory(true)}><History className="h-4 w-4" /> Activity on this computer</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <Button variant="secondary" loading={busy === "check"} onClick={() => run("check", async () => { const u = await desktop.checkUpdate(); setUpdate(u); if (!u.available) toast(`You have the latest version (${u.current})`, "info"); })}>
            <RefreshCw className="h-4 w-4" /> Check for updates
          </Button>
          {update?.available ? (
            <>
              <span>Version {update.version} is ready.</span>
              <Button loading={busy === "install"} onClick={() => {
                if (!window.confirm(`Install version ${update.version}? The app backs up this computer's offline data first, then closes and restarts.`)) return;
                void run("install", () => desktop.installUpdate());
              }}>
                <Download className="h-4 w-4" /> Install update
              </Button>
            </>
          ) : null}
        </div>
      </div>
      {showRestore ? <RestoreDialog onClose={() => { setShowRestore(false); load(); }} /> : null}
      {showHistory ? <HistoryDialog onClose={() => setShowHistory(false)} /> : null}
    </Card>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line py-1.5 last:border-0 sm:[&:nth-last-child(2)]:border-0">
      <dt className="text-ink-3">{label}</dt>
      <dd className="text-right font-medium text-ink">{children}</dd>
    </div>
  );
}

/** Restores this computer's offline data from a backup. Checked first; the current data is saved before. */
function RestoreDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [files, setFiles] = useState<BackupFile[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [check, setCheck] = useState<{ ok: boolean; problem: string | null; drafts: number; cache: number } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { desktop.backups().then(setFiles, () => setFiles([])); }, []);

  const pick = async (name: string) => {
    setPicked(name);
    setCheck(null);
    setCheck(await desktop.checkBackup(name));
  };
  const restore = async () => {
    if (!picked || !check?.ok) return;
    if (!window.confirm("Replace this computer's offline data with this backup? Items waiting to sync now will be replaced by the backup's. The current data is saved first, and nothing on the server changes.")) return;
    setBusy(true);
    try {
      const before = await desktop.restoreBackup(picked);
      toast(`Restored. The data from before is saved as ${before.name}.`);
      location.reload();
    } catch (e) {
      toast(String(e), "bad");
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Restore this computer's offline data" description="Pick a backup. It is checked before anything changes." wide
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" disabled={!check?.ok} loading={busy} onClick={restore}>Restore</Button></>}>
      {files === null ? <p className="text-sm text-ink-3">Loading…</p> : files.length === 0 ? <p className="text-sm text-ink-3">No backups yet.</p> : (
        <ul className="max-h-72 divide-y divide-line overflow-auto rounded-md border border-line">
          {files.map((f) => (
            <li key={f.name}>
              <button className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-canvas ${picked === f.name ? "bg-brand-50" : ""}`} onClick={() => pick(f.name)}>
                <span className="truncate">{f.name}</span>
                <span className="shrink-0 text-ink-3">{formatDateTime(new Date(f.modified))} · {size(f.bytes)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {check ? (
        <Notice tone={check.ok ? "ok" : "bad"} className="mt-3">
          {check.ok ? `This backup is healthy: ${check.drafts} item(s) waiting to sync and ${check.cache} saved screen(s).` : check.problem}
        </Notice>
      ) : null}
      <p className="mt-3 text-xs text-ink-3">To restore the guest house's data on the server, use the cloud backup file with the restore steps in the backup guide. That never happens from this screen.</p>
    </Dialog>
  );
}

function HistoryDialog({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<LocalEvent[] | null>(null);
  useEffect(() => { desktop.history(200).then(setRows, () => setRows([])); }, []);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Activity on this computer" description="What this computer saved offline, sent, or could not send. The full history of the guest house is in History." wide
      footer={<Button onClick={onClose}>Close</Button>}>
      {rows === null ? <p className="text-sm text-ink-3">Loading…</p> : rows.length === 0 ? <p className="text-sm text-ink-3">Nothing yet.</p> : (
        <ul className="max-h-96 divide-y divide-line overflow-auto text-sm">
          {rows.map((r, i) => (
            <li key={i} className="py-2">
              <p className="text-ink">{r.text}</p>
              <p className="text-xs text-ink-3">{formatDateTime(new Date(r.at))} · {r.kind}</p>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
