"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { LayoutDashboard, BedDouble, CalendarDays, Wallet, History, Settings, Plus, WifiOff, CloudUpload, RefreshCw, Receipt } from "lucide-react";
import { cn, Button, Dialog, Badge, Notice, useToast } from "./ui";
import { InstallButton } from "./service-worker";
import { useApi, useOnline } from "@/lib/client/api";
import { useDrafts, syncDrafts, removeDraft, isExpenseDraft, useAutoSync, useLastSync, type SyncResult } from "@/lib/client/drafts";
import { formatDate, formatDateTime } from "@/lib/time";
import { formatINR } from "@/lib/money";
import type { SessionUser } from "@/lib/auth";
import { can, pageBlockedFor, type Module, type Action } from "@/lib/permissions";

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

const NAV_GROUPS: { label: string; hrefs: string[] }[] = [
  { label: "Front desk", hrefs: ["/", "/rooms", "/bookings"] },
  { label: "Money", hrefs: ["/payments", "/expenses"] },
  { label: "Records", hrefs: ["/history"] },
];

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
  const reduce = useReducedMotion();
  // Until we know who is signed in, show no tabs, so staff never see a tab they can't open.
  const NAV = user ? ALL_NAV.filter((n) => can(user, n.module, "view")) : [];
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: NAV.filter((n) => g.hrefs.includes(n.href)) })).filter((g) => g.items.length);
  const canBook = !!user && can(user, "bookings", "create");
  const blocked = pageBlockedFor(user, path);

  return (
    <UserCtx.Provider value={user}>
      <DemoCtx.Provider value={demo}>
      {demo ? (
        <div className="no-print sticky top-0 z-40 flex h-7 items-center justify-center gap-2 truncate bg-gold-400 px-4 text-center text-xs font-semibold text-brand-950">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-950" aria-hidden />
          TEST COPY for practice. Nothing here is real or affects the real guest house.
        </div>
      ) : null}
      <div className="min-h-dvh lg:pl-64 print:pl-0">
        {/* Desktop sidebar */}
        <aside className={cn("no-print fixed bottom-0 left-0 z-30 hidden w-64 flex-col bg-brand-950 text-white lg:flex", demo ? "top-7" : "top-0")}>
          <div className="flex h-[72px] items-center gap-3 px-5">
            <Logo onDark />
            <div className="leading-tight">
              <p className="text-card tracking-[-0.01em]">Alico Haven</p>
              <p className="text-xs text-white/55">Guest house · Vadanappally</p>
            </div>
          </div>
          <div className="px-4 pb-4">
            {canBook || !user ? (
              <Link href="/bookings/new" className={cn("flex h-11 w-full items-center justify-center gap-2 rounded-md bg-white text-sm font-semibold text-brand-900 shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-colors hover:bg-brand-50", !user && "invisible")}>
                <Plus className="h-4 w-4 stroke-[2.25]" /> New booking
              </Link>
            ) : null}
          </div>
          <nav className="flex-1 space-y-5 overflow-y-auto px-3" aria-label="Main">
            {groups.map((g) => (
              <div key={g.label}>
                <p className="px-3 pb-1.5 text-tiny font-semibold uppercase tracking-[0.08em] text-white/40">{g.label}</p>
                <div className="space-y-0.5">
                  {g.items.map(({ href, label, icon: Icon }) => {
                    const active = isActive(path, href);
                    return (
                      <Link
                        key={href}
                        href={href}
                        aria-current={active ? "page" : undefined}
                        className={cn("relative flex h-10 items-center gap-3 rounded-sm px-3 text-sm font-medium transition-colors", active ? "text-white" : "text-white/65 hover:bg-white/[0.06] hover:text-white")}
                      >
                        {active ? <motion.span layoutId="side-active" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 40 }} className="absolute inset-0 rounded-sm bg-white/[0.12] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]" aria-hidden /> : null}
                        <Icon className={cn("relative h-[18px] w-[18px]", active && "stroke-2")} />
                        <span className="relative">{label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
          <div className="space-y-2 border-t border-white/10 p-3">
            <SyncStatus />
            <InstallButton className="flex h-10 w-full items-center gap-3 rounded-sm px-3 text-sm font-medium text-white/65 transition-colors hover:bg-white/[0.06] hover:text-white" />
            <Link
              href="/settings"
              aria-current={isAdmin(path) ? "page" : undefined}
              className={cn("flex h-10 items-center gap-3 rounded-sm px-3 text-sm font-medium transition-colors", isAdmin(path) ? "bg-white/[0.12] text-white" : "text-white/65 hover:bg-white/[0.06] hover:text-white")}
            >
              <Settings className="h-[18px] w-[18px]" /> Admin &amp; settings
            </Link>
            {user ? (
              <div className="flex items-center gap-3 rounded-md bg-white/[0.05] px-3 py-2.5">
                <Avatar name={user.name} />
                <div className="min-w-0 leading-tight">
                  <p className="truncate text-meta font-semibold">{user.name}</p>
                  <p className="truncate text-xs text-white/50">{user.staff_id} · {user.role === "owner" ? "Owner" : "Staff"}</p>
                </div>
              </div>
            ) : <div className="h-[52px]" />}
          </div>
        </aside>

        {/* Mobile top bar */}
        <header className={cn("no-print sticky z-30 flex h-14 items-center justify-between border-b border-line/80 bg-surface/90 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-md lg:hidden", demo ? "top-7" : "top-0")}>
          <Link href="/" className="flex items-center gap-2.5">
            <Logo small />
            <span className="text-card tracking-[-0.01em]">Alico Haven</span>
          </Link>
          <div className="flex items-center gap-1">
            <SyncStatus compact />
            <Link href="/settings" aria-label="Settings" className={cn("flex h-10 w-10 items-center justify-center rounded-full transition-colors", isAdmin(path) ? "bg-brand-50 text-brand-700" : "text-ink-2 hover:bg-sunken")}>
              {user ? <Avatar name={user.name} small /> : <Settings className="h-5 w-5" />}
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-32 sm:px-6 lg:px-10 lg:pt-9 lg:pb-14">
          {blocked ? (
            <div className="mx-auto mt-8 max-w-md space-y-3">
              <Notice tone="warn">You don&apos;t have access to {blocked}. Ask the owner if you need it.</Notice>
              <Link href="/" className="inline-block text-sm font-medium text-brand-700 underline">Back to dashboard</Link>
            </div>
          ) : children}
        </main>

        {/* Mobile bottom navigation */}
        <nav aria-label="Main" className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line/80 bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden">
          <div className="mx-auto grid min-h-16 max-w-xl px-1" style={{ gridTemplateColumns: `repeat(${Math.max(NAV.length, 1)}, minmax(0, 1fr))` }}>
            {NAV.map(({ href, short, icon: Icon }) => {
              const active = isActive(path, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn("relative flex h-16 flex-col items-center justify-center gap-1 text-tiny font-semibold transition-colors", active ? "text-brand-700" : "text-ink-3 hover:text-ink-2")}
                >
                  <span className="relative flex h-7 w-12 items-center justify-center">
                    {active ? <motion.span layoutId="tab-active" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38 }} className="absolute inset-0 rounded-full bg-brand-50" aria-hidden /> : null}
                    <Icon className={cn("relative h-5 w-5", active && "stroke-2")} />
                  </span>
                  {short}
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Mobile quick action: new booking, for people who can book */}
        {canBook && !path.startsWith("/bookings/new") && !/^\/bookings\/\d+/.test(path) ? (
          <Link
            href="/bookings/new"
            aria-label="New booking"
            className="no-print fixed right-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-[0_10px_24px_-8px_rgba(13,52,41,0.6),0_2px_6px_rgba(13,52,41,0.25)] transition-transform active:scale-95 lg:hidden"
          >
            <Plus className="h-6 w-6 stroke-[2.25]" />
          </Link>
        ) : null}
      </div>
      </DemoCtx.Provider>
    </UserCtx.Provider>
  );
}

export function Avatar({ name, small }: { name: string; small?: boolean }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-gold-400 font-bold text-brand-950", small ? "h-8 w-8 text-tiny" : "h-8 w-8 text-xs")} aria-hidden>
      {initials || "?"}
    </span>
  );
}

/** The Alico Haven mark: a roof line over backwater waves, on a deep green tile. */
export function Logo({ small, onDark, large }: { small?: boolean; onDark?: boolean; large?: boolean }) {
  const size = large ? "h-12 w-12 rounded-lg" : small ? "h-8 w-8 rounded-sm" : "h-10 w-10 rounded-md";
  return (
    <span className={cn("relative flex shrink-0 items-center justify-center overflow-hidden", size, onDark ? "bg-white/10 ring-1 ring-white/15" : "bg-brand-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.15)]")} aria-hidden>
      <svg viewBox="0 0 32 32" className="h-[70%] w-[70%]" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 15 16 7l10 8" stroke="#ffffff" strokeWidth="2.6" />
        <path d="M9.5 13.5V20h13v-6.5" stroke="#ffffff" strokeWidth="2.2" opacity="0.9" />
        <path d="M5 24.5c2.2-1.6 4.3-1.6 6.5 0s4.3 1.6 6.5 0 4.3-1.6 6.5 0" stroke="#e2b04a" strokeWidth="2.2" />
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
  const lastSync = useLastSync();
  const pending = drafts.filter((d) => d.status === "pending").length;
  const attention = drafts.length - pending;

  const report = (r: SyncResult, manual: boolean) => {
    r.confirmed.forEach((c) => toast(`Booking ${c.code} for ${c.name} is confirmed`));
    if (r.expenses) toast(`${r.expenses} expense${r.expenses === 1 ? "" : "s"} saved`);
    if (r.conflicts || r.failed) toast(`${r.conflicts + r.failed} draft(s) need your attention`, "bad");
    else if (manual && !r.confirmed.length && !r.expenses) toast("Nothing to sync", "info");
  };
  const run = async (manual: boolean) => {
    setBusy(true);
    const r = await syncDrafts();
    setBusy(false);
    if (r) report(r, manual);
  };
  useAutoSync((r) => report(r, false));
  const since = lastSync ? formatDateTime(new Date(lastSync)) : null;

  useEffect(() => {
    if (online && pending > 0) run(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, pending]);

  if (online && drafts.length === 0) {
    return compact ? null : (
      <p className="flex items-center gap-2 px-3 text-xs text-white/55">
        <span className="relative flex h-2 w-2" aria-hidden>
          <span className="absolute inset-0 animate-ping rounded-full bg-ok-500/60 motion-reduce:hidden" style={{ animationDuration: "2.4s" }} />
          <span className="relative h-2 w-2 rounded-full bg-ok-500" />
        </span>
        Online · synced
      </p>
    );
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className={cn(
          "flex items-center gap-2 rounded-md text-xs font-medium",
          compact ? "h-9 px-2.5" : "h-9 w-full px-3",
          !online ? "bg-warn-50 text-warn-700" : attention ? "bg-bad-50 text-bad-700" : "bg-info-50 text-info-700",
        )}
      >
        {!online ? <WifiOff className="h-4 w-4" /> : <CloudUpload className="h-4 w-4" />}
        {!online ? (compact ? "Offline" : `Offline${since ? ` · synced ${since}` : " · saved data"}`) : `${drafts.length} draft${drafts.length === 1 ? "" : "s"}${attention ? " · check" : " · syncing"}`}
        {!online && drafts.length ? ` · ${drafts.length}` : ""}
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={online ? "Sync" : "You're offline"}
        description={`${online ? "Drafts saved on this device." : "You can view saved data and save draft bookings and expenses. Nothing is booked until it syncs and the server confirms the room is free. Payments need a connection."}${since ? ` Last synced ${since}.` : ""}`}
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
          <p className="text-sm text-ink-3">No drafts on this device.</p>
        ) : (
          <ul className="divide-y divide-line">
            {drafts.map((d) => (
              <li key={d.id} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  {isExpenseDraft(d) ? (
                    <div className="min-w-0">
                      <p className="truncate font-medium">Expense: {d.payload.title}</p>
                      <p className="text-sm text-ink-3 tabular-nums">{formatINR(d.payload.amountPaise)} · {formatDate(d.payload.spentOn)}</p>
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <p className="truncate font-medium">{d.payload.guestName}</p>
                      <p className="text-sm text-ink-3">Room {d.payload.roomNumber} · {formatDate(d.payload.checkIn)} to {formatDate(d.payload.checkOut)}</p>
                    </div>
                  )}
                  <Badge tone={d.status === "pending" ? "info" : "bad"}>{d.status === "pending" ? "Waiting to sync" : d.status === "conflict" ? "Room taken" : "Not saved"}</Badge>
                </div>
                {d.error ? <p className="mt-1 text-sm text-bad-700">{d.error}</p> : null}
                {d.status !== "pending" ? (
                  <div className="mt-2 flex gap-2">
                    {isExpenseDraft(d) ? null : <Button size="sm" variant="secondary" onClick={() => { setOpen(false); router.push(`/bookings/new?draft=${d.id}`); }}>Fix and book</Button>}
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
