"use client";
import { useEffect, useState } from "react";
import { Loader2, WifiOff } from "lucide-react";
import { formatDateTime } from "@/lib/time";

/** Shows a note when figures come from this device's saved copy. A slow refresh only gets a note after a short wait, so quick loads stay quiet. */
export function CachedNote({ show, at, updating }: { show: boolean; at: number | null; updating?: boolean }) {
  const slow = useDelayed(!show && !!updating, 1500);
  if (!show && slow) {
    return (
      <p role="status" className="animate-rise mb-4 flex items-center gap-2 text-xs text-ink-3">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        Updating. Figures are from{at ? ` ${formatDateTime(new Date(at))}` : " earlier"} until the latest load.
      </p>
    );
  }
  if (!show) return null;
  return (
    <p role="status" className="mb-4 flex items-start gap-3 rounded-lg border border-warn-200 bg-warn-50 px-3.5 py-2.5 text-sm text-warn-800">
      <span aria-hidden className="mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface text-warn-700"><WifiOff className="h-3.5 w-3.5" /></span>
      <span>
        <span className="font-medium">Offline copy.</span> Showing what was saved on this device{at ? ` at ${formatDateTime(new Date(at))}` : ""}, so it may be out of date.
      </span>
    </p>
  );
}

function useDelayed(on: boolean, ms: number) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!on) { setReady(false); return; }
    const t = setTimeout(() => setReady(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return on && ready;
}
