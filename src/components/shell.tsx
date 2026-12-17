"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { LayoutDashboard, BedDouble, CalendarDays, Wallet, History, Settings, Plus, WifiOff, CloudUpload, RefreshCw, Receipt } from "lucide-react";
import { cn, Button, Dialog, Badge, useToast } from "./ui";
import { useApi, useOnline } from "@/lib/client/api";
import { useDrafts, syncDrafts, removeDraft } from "@/lib/client/drafts";
import { formatDate } from "@/lib/time";
import type { SessionUser } from "@/lib/auth";
import { can, type Module, type Action } from "@/lib/permissions";

const ALL_NAV: { href: string; label: string; short: string; icon: typeof LayoutDashboard; module: Module }[] = [
  { href: "/", label: "Dashboard", short: "Home", icon: LayoutDashboard, module: "dashboard" },
  { href: "/rooms", label: "Rooms", short: "Rooms", icon: BedDouble, module: "rooms" },
  { href: "/bookings", label: "Bookings", short: "Bookings", icon: CalendarDays, module: "bookings" },
  { href: "/payments", label: "Payments & Bills", short: "Payments", icon: Wallet, module: "payments" },
  { href: "/expenses", label: "Expenses", short: "Expenses", icon: Receipt, module: "expenses" },
  { href: "/history", label: "History", short: "History", icon: History, module: "bookings" },
];

const UserCtx = createContext<SessionUser | null>(null);
const DemoCtx = createContext(false);
export const useUser = () => useContext(UserCtx);
export const useDemo = () => useContext(DemoCtx);
/** Whether the signed-in user may do something. The server checks again on every request. */
export function useCan(module: Module, action: Action = "view") {
  return can(useContext(UserCtx), module, action);
}

function isAdmin(path: string) {
  return ["/settings", "/reports", "/staff"].some((p) => path === p || path.startsWith(p + "/"));
}

function isActive(path: string, href: string) {
  return href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const me = useApi<{ user: SessionUser; demo: boolean }>("/api/auth/me");
  const user = me.data?.user ?? null;
  const demo = !!me.data?.demo;
  // Until we know who is signed in, show no tabs, so staff never see a tab they can't open.
  const NAV = user ? ALL_NAV.filter((n) => can(user, n.module, "view")) : [];

  return (
    <UserCtx.Provider value={user}>
      <DemoCtx.Provider value={demo}>
      {demo ? (
        <div className="no-print sticky top-0 z-40 flex h-7 items-center justify-center truncate bg-warn-700 px-4 text-center text-xs font-semibold text-white">
          TEST COPY for practice. Nothing here is real or affects the real guest house.
        </div>
      ) : null}
      <div className="min-h-dvh lg:pl-60 print:pl-0">
        {/* Desktop sidebar */}
        <aside className={cn("no-print fixed bottom-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-surface lg:flex", demo ? "top-7" : "top-0")}>
          <div className="flex h-16 items-center gap-2.5 px-5">
            <Logo />
            <div className="leading-tight">
              <p className="text-[15px] font-semibold text-ink">Alico Haven</p>
              <p className="text-xs text-ink-3">Vadanappally</p>
            </div>
          </div>
          <div className="px-3 pb-3">
            {can(user, "bookings", "create") || !user ? <Link href="/bookings/new" className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand-600 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
              <Plus className="h-4 w-4" /> New booking
            </Link> : null}
          </div>
          <nav className="flex-1 space-y-0.5 px-3" aria-label="Main">
            {NAV.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                aria-current={isActive(path, href) ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                  isActive(path, href) ? "bg-brand-50 text-brand-700" : "text-ink-2 hover:bg-canvas hover:text-ink",
                )}
              >
                <Icon className="h-[18px] w-[18px]" /> {label}
              </Link>
            ))}
          </nav>
          <div className="space-y-2 border-t border-line p-3">
            <SyncStatus />
            <Link
              href="/settings"
              aria-current={isAdmin(path) ? "page" : undefined}
              className={cn("flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium", isAdmin(path) ? "bg-brand-50 text-brand-700" : "text-ink-2 hover:bg-canvas hover:text-ink")}
            >
              <Settings className="h-[18px] w-[18px]" /> Admin &amp; settings
            </Link>
            {user ? <p className="truncate px-3 text-xs text-ink-3">{user.name} · {user.staff_id} · {user.role === "owner" ? "Owner" : "Staff"}</p> : null}
          </div>
        </aside>

        {/* Mobile top bar */}
        <header className={cn("no-print sticky z-30 flex h-14 items-center justify-between border-b border-line bg-surface/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden", demo ? "top-7" : "top-0")}>
          <Link href="/" className="flex items-center gap-2">
            <Logo small />
            <span className="text-[15px] font-semibold">Alico Haven</span>
          </Link>
          <div className="flex items-center gap-1">
            <SyncStatus compact />
            <Link href="/settings" aria-label="Settings" className={cn("rounded-lg p-2.5", isAdmin(path) ? "text-brand-700" : "text-ink-2")}>
              <Settings className="h-5 w-5" />
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl px-4 pt-4 pb-28 sm:px-6 lg:px-8 lg:pt-8 lg:pb-12">{children}</main>

        {/* Mobile bottom navigation */}
        <nav aria-label="Main" className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
          <div className="mx-auto grid min-h-16 max-w-xl" style={{ gridTemplateColumns: `repeat(${Math.max(NAV.length, 1)}, minmax(0, 1fr))` }}>
            {NAV.map(({ href, short, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                aria-current={isActive(path, href) ? "page" : undefined}
                className={cn("flex h-16 flex-col items-center justify-center gap-1 text-[10.5px] font-medium", isActive(path, href) ? "text-brand-700" : "text-ink-3")}
              >
                <Icon className="h-[22px] w-[22px]" strokeWidth={isActive(path, href) ? 2.2 : 1.8} />
                {short}
              </Link>
            ))}
          </div>
        </nav>
      </div>
      </DemoCtx.Provider>
    </UserCtx.Provider>
  );
}

export function Logo({ small }: { small?: boolean }) {
  return (
    <span className={cn("flex items-center justify-center rounded-lg bg-brand-600 text-white", small ? "h-7 w-7" : "h-9 w-9")} aria-hidden>
      <svg viewBox="0 0 24 24" className={small ? "h-4 w-4" : "h-5 w-5"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 11.5 12 4l9 7.5" />
        <path d="M5.5 10v9.5h13V10" />
        <path d="M10 19.5v-5h4v5" />
      </svg>
    </span>
  );
}

/** Online/offline state and offline drafts waiting to sync. */
function SyncStatus({ compact }: { compact?: boolean }) {
  const online = useOnline();
  const drafts = useDrafts();
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = drafts.filter((d) => d.status === "pending").length;
  const attention = drafts.length - pending;

  const run = async (manual: boolean) => {
    setBusy(true);
    const r = await syncDrafts();
    setBusy(false);
    if (!r) return;
    r.confirmed.forEach((c) => toast(`Booking ${c.code} for ${c.name} is confirmed`));
    if (r.conflicts || r.failed) toast(`${r.conflicts + r.failed} draft booking(s) need your attention`, "bad");
    else if (manual && !r.confirmed.length) toast("Nothing to sync", "info");
  };

  useEffect(() => {
    if (online && pending > 0) run(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, pending]);

  if (online && drafts.length === 0) {
    return compact ? null : (
      <p className="flex items-center gap-2 px-3 text-xs text-ink-3">
        <span className="h-2 w-2 rounded-full bg-ok-700" aria-hidden /> Online · synced
      </p>
    );
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className={cn(
          "flex items-center gap-2 rounded-lg text-xs font-medium",
          compact ? "h-9 px-2.5" : "h-9 w-full px-3",
          !online ? "bg-warn-50 text-warn-700" : attention ? "bg-bad-50 text-bad-700" : "bg-info-50 text-info-700",
        )}
      >
        {!online ? <WifiOff className="h-4 w-4" /> : <CloudUpload className="h-4 w-4" />}
        {!online ? (compact ? "Offline" : "Offline · showing saved data") : `${drafts.length} draft${drafts.length === 1 ? "" : "s"}`}
        {!online && drafts.length ? ` · ${drafts.length}` : ""}
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={online ? "Sync" : "You're offline"}
        description={online ? "Draft bookings saved on this device." : "You can view saved data and save draft bookings. Nothing is booked until it syncs and the server confirms the room is free."}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>Close</Button>
            <Button onClick={() => run(true)} loading={busy} disabled={!online || pending === 0}>
              <RefreshCw className="h-4 w-4" /> Sync now
            </Button>
          </>
        }
      >
        {drafts.length === 0 ? (
          <p className="text-sm text-ink-3">No draft bookings on this device.</p>
        ) : (
          <ul className="divide-y divide-line">
            {drafts.map((d) => (
              <li key={d.id} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{d.payload.guestName}</p>
                    <p className="text-sm text-ink-3">Room {d.payload.roomNumber} · {formatDate(d.payload.checkIn)} to {formatDate(d.payload.checkOut)}</p>
                  </div>
                  <Badge tone={d.status === "pending" ? "info" : "bad"}>{d.status === "pending" ? "Waiting to sync" : d.status === "conflict" ? "Room taken" : "Not saved"}</Badge>
                </div>
                {d.error ? <p className="mt-1 text-sm text-bad-700">{d.error}</p> : null}
                {d.status !== "pending" ? (
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => { setOpen(false); router.push(`/bookings/new?draft=${d.id}`); }}>Fix and book</Button>
                    <Button size="sm" variant="ghost" onClick={() => removeDraft(d.id)}>Discard</Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Dialog>
    </>
  );
}
