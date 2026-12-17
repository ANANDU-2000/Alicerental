"use client";

import { WifiOff } from "lucide-react";
import { formatDateTime } from "@/lib/time";

/** Shown when a page is displaying data saved on this device instead of live data. */
export function CachedNote({ show, at }: { show: boolean; at: number | null }) {
  if (!show) return null;
  return (
    <p className="mb-4 flex items-center gap-2 rounded-lg bg-warn-50 px-3 py-2 text-sm text-warn-700">
      <WifiOff className="h-4 w-4 shrink-0" />
      Showing data saved on this device{at ? ` at ${formatDateTime(new Date(at))}` : ""}. It may be out of date.
    </p>
  );
}
