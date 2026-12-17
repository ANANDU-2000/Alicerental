import Link from "next/link";
import { WifiOff } from "lucide-react";

export const metadata = { title: "Offline" };

export default function OfflinePage() {
  return (
    <div className="flex min-h-dvh items-center justify-center px-6 text-center">
      <div className="max-w-sm">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-warn-50 text-warn-700">
          <WifiOff className="h-6 w-6" />
        </span>
        <h1 className="mt-4 text-lg font-semibold">You&apos;re offline</h1>
        <p className="mt-2 text-sm text-ink-3">
          This page hasn&apos;t been opened on this device before, so there&apos;s no saved copy. Pages you&apos;ve opened recently still work offline.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Link href="/" className="inline-flex h-11 items-center rounded-[var(--radius-md)] bg-brand-600 px-4 text-sm font-medium text-white">Dashboard</Link>
          <Link href="/bookings/new" className="inline-flex h-11 items-center rounded-[var(--radius-md)] border border-line-2 bg-surface px-4 text-sm font-medium">New draft booking</Link>
        </div>
      </div>
    </div>
  );
}
