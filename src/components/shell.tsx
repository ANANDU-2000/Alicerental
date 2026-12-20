"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { WifiOff, CloudUpload, RefreshCw, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IToday, IOverview, IRooms, IBookings, IBill, IPayments, IClean, IExpenses, IReports, IStaff, IHistory, ISettings, IAccount, IPlus, ISearch, IMore } from "./icons";
import { SheetsProvider } from "./front-desk/sheets";
import { StaffAlerts, SoundToggle } from "./front-desk/alerts";
import { cn, Button, Dialog, Badge, Notice, useToast } from "./ui";
import { InstallButton } from "./service-worker";
import { Commands, Kbd } from "./command";
import { useApi, useOnline, refreshAll } from "@/lib/client/api";
import { useDrafts, syncDrafts, removeDraft, retryDraft, isExpenseDraft, isPaymentDraft, useAutoSync, useLastSync, type SyncResult } from "@/lib/client/drafts";
import { isDesktop, desktopInvoke } from "@/lib/client/platform";
import { formatDate, formatDateTime } from "@/lib/time";
import { formatINR } from "@/lib/money";
import type { SessionUser } from "@/lib/auth";
import { can, pageBlockedFor, type Module, type Action } from "@/lib/permissions";

type NavItem = { href: string; label: string; short: string; icon: React.ComponentType<{ className?: string }>; allowed: (u: SessionUser) => boolean; also?: string[] };
const ALL_NAV: NavItem[] = [
  { href: "/owner", label: "Overview", short: "Overview", icon: IOverview, allowed: (u) => can(u, "reports", "view") },
  { href: "/", label: "Today", short: "Today", icon: IToday, allowed: (u) => can(u, "dashboard", "view") },
  { href: "/rooms", label: "Rooms", short: "Rooms", icon: IRooms, allowed: (u) => can(u, "rooms", "view") },
  { href: "/bookings", label: "Bookings", short: "Bookings", icon: IBookings, allowed: (u) => can(u, "bookings", "view") },
  { href: "/bill", label: "Quick bill", short: "Bill", icon: IBill, allowed: (u) => can(u, "bookings", "view") && (can(u, "bills", "view") || can(u, "payments", "create")) },
  { href: "/payments", label: "Payments & bills", short: "Money", icon: IPayments, allowed: (u) => can(u, "payments", "view"), also: ["/expenses", "/reports"] },
  { href: "/housekeeping", label: "Housekeeping", short: "Cleaning", icon: IClean, allowed: (u) => can(u, "cleaning", "view") },
  { href: "/expenses", label: "Expenses", short: "Expenses", icon: IExpenses, allowed: (u) => can(u, "expenses", "view") },
  { href: "/reports", label: "Closing & reports", short: "Closing", icon: IReports, allowed: (u) => can(u, "reports", "view") || can(u, "closing", "view") },
  { href: "/staff", label: "Staff & permissions", short: "Staff", icon: IStaff, allowed: (u) => can(u, "staff", "manage") },
  { href: "/history", label: "History", short: "History", icon: IHistory, allowed: (u) => can(u, "bookings", "view") },
  { href: "/settings", label: "Business settings", short: "Settings", icon: ISettings, allowed: (u) => can(u, "settings", "edit") },
];
const UserCtx = createContext<SessionUser | null>(null);
const DemoCtx = createContext(false);
export const useUser = () => useContext(UserCtx);
export const useDemo = () => useContext(DemoCtx);
/** Whether the signed-in user may do something. The server checks again on every request. */
export function useCan(module: Module, action: Action = "view") {
  return can(useContext(UserCtx), module, action);
}

/** Operations first, in the order reception works; money, management and settings after. Each person sees only what they may open. */
const NAV_GROUPS: { label: string | null; hrefs: string[] }[] = [
  { label: "Operations", hrefs: ["/owner", "/", "/rooms", "/bookings", "/bill", "/payments", "/housekeeping"] },
  { label: "Finance", hrefs: ["/expenses", "/reports"] },
  { label: "Management", hrefs: ["/staff", "/history"] },
  { label: "Settings", hrefs: ["/settings"] },
];
/** Phone tab bar: Today, Rooms, a big New booking button, Bookings and More. Money pages are first under More. */
const TAB_HREFS = ["/", "/rooms", "/bookings"];
const MONEY_HREFS = ["/payments", "/expenses", "/reports"];

function isAdmin(path: string) {
  return ["/settings", "/staff"].some((p) => path === p || path.startsWith(p + "/"));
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
  const [rail, setRail] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => { setRail(localStorage.getItem("ah.rail") === "1"); }, []);
  useEffect(() => { setMore(false); }, [path]);
  const toggleRail = () => setRail((r) => { localStorage.setItem("ah.rail", r ? "0" : "1"); return !r; });
  // Until we know who is signed in, show no tabs, so staff never see a tab they can't open.
  const NAV = user ? ALL_NAV.filter((n) => n.allowed(user)) : [];
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: NAV.filter((n) => g.hrefs.includes(n.href)) })).filter((g) => g.items.length);
  const canBook = !!user && can(user, "bookings", "create");
  const canBill = !!user && can(user, "bookings", "view") && (can(user, "bills", "view") || can(user, "payments", "create"));
  const canPay = !!user && can(user, "payments", "create");
  const canCheck = !!user && can(user, "checkin", "edit") && can(user, "dashboard", "view");
  const blocked = pageBlockedFor(user, path);
  // Cleaning staff (no bookings) get Housekeeping as a tab; everyone else finds it under More.
  const tabHrefs = user && !can(user, "bookings", "view") ? [...TAB_HREFS, "/housekeeping"] : TAB_HREFS;
  const tabOrder = (h: string) => tabHrefs.indexOf(h);
  const tabs = NAV.filter((n) => tabHrefs.includes(n.href)).sort((a, b) => tabOrder(a.href) - tabOrder(b.href));
  const leftTabs = tabs.slice(0, 2), rightTabs = tabs.slice(2);
  // Money pages lead the More sheet: they are what reception opens most after the tabs.
  const moreItems = NAV.filter((n) => !tabHrefs.includes(n.href)).sort((a, b) => Number(!MONEY_HREFS.includes(a.href) && a.href !== "/bill") - Number(!MONEY_HREFS.includes(b.href) && b.href !== "/bill"));
  const moreActive = isAdmin(path) || moreItems.some((n) => isActive(path, n.href));
  const spring = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 520, damping: 40 };
  const today = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long" }).format(new Date());

  return (
    <UserCtx.Provider value={user}>
      <DemoCtx.Provider value={demo}>
      <SheetsProvider>
      <a href="#main" className="no-print sr-only z-50 rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:px-4 focus:py-2">Skip to content</a>
      {demo ? (
        <div className="no-print sticky top-0 z-40 flex h-7 items-center justify-center gap-2 truncate bg-warn-50 px-4 text-center text-xs font-semibold text-warn-800 shadow-[inset_0_-1px_0_var(--color-warn-200)]">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn-500" aria-hidden />
          <span className="truncate"><span className="sm:hidden">TEST COPY · nothing here is real</span><span className="hidden sm:inline">TEST COPY for practice. Nothing here is real or affects the real guest house.</span></span>
        </div>
      ) : null}
      <div className={cn("min-h-dvh print:pl-0", rail ? "lg:pl-16" : "lg:pl-[216px]")}>
        {/* Desktop sidebar: light, collapsible to an icon rail */}
        <aside className={cn("no-print fixed bottom-0 left-0 z-30 hidden flex-col border-r border-line bg-raised lg:flex", rail ? "w-16" : "w-[216px]", demo ? "top-7" : "top-0")}>
          <div className={cn("flex h-14 shrink-0 items-center", rail ? "justify-center" : "px-4")}>
            <Link href="/" aria-label="Alico Haven, today" className="flex items-center gap-2.5">
              <Logo small />
              {rail ? null : <span className="text-[15px] font-semibold leading-none tracking-[-0.015em] text-ink">Alico Haven</span>}
            </Link>
          </div>
          <nav className={cn("flex-1 space-y-4 overflow-y-auto pt-1", rail ? "px-2" : "px-2.5")} aria-label="Main">
            {groups.map((g) => (
              <div key={g.label ?? "main"}>
                {g.label && groups.length > 1 && !rail ? <p className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-3/90">{g.label}</p> : g.label && groups.length > 1 ? <div className="mx-3 mb-3 border-t border-line" aria-hidden /> : null}
                <div className="space-y-0.5">
                  {g.items.map(({ href, label, icon: Icon }) => {
                    const active = isActive(path, href);
                    return (
                      <Link
                        key={href}
                        href={href}
                        aria-current={active ? "page" : undefined}
                        title={rail ? label : undefined}
                        className={cn("relative flex h-8 items-center gap-2.5 rounded-sm text-meta font-medium transition-colors duration-150", rail ? "justify-center" : "px-2.5", active ? "text-ink" : "text-ink-2 hover:bg-black/[0.04] hover:text-ink")}
                      >
                        {active ? <motion.span layoutId="side-active" transition={spring} className="absolute inset-0 rounded-sm bg-brand-600/[0.08] shadow-[inset_2px_0_0_var(--color-brand-600)]" aria-hidden /> : null}
                        <Icon className={cn("relative h-[17px] w-[17px]", active ? "text-brand-600" : "text-ink-3")} />
                        {rail ? <span className="sr-only">{label}</span> : <span className="relative">{label}</span>}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
          <div className={cn("space-y-0.5 border-t border-line py-2", rail ? "px-2" : "px-2.5")}>
            {rail ? null : <SyncStatus />}
            {rail ? null : <InstallButton className="flex h-9 w-full items-center gap-3 rounded-md px-3 text-sm font-medium text-ink-2 transition-colors hover:bg-sand-100 hover:text-ink" />}
            {user && !can(user, "settings", "edit") ? (
              <Link
                href="/settings"
                title={rail ? "My account" : undefined}
                aria-current={isAdmin(path) ? "page" : undefined}
                className={cn("flex h-9 items-center gap-3 rounded-md text-sm font-medium transition-colors", rail ? "justify-center" : "px-3", isAdmin(path) ? "bg-black/[0.07] text-ink" : "text-ink-2 hover:bg-black/[0.04] hover:text-ink")}
              >
                <IAccount className="h-[19px] w-[19px] text-ink-3" />{rail ? <span className="sr-only">My account</span> : "My account"}
              </Link>
            ) : null}
            <div className={cn("flex items-center gap-2.5 py-1.5", rail ? "flex-col" : "px-1.5")}>
              {user ? (
                <div className={cn("flex min-w-0 flex-1 items-center gap-2.5", rail && "justify-center")} title={rail ? `${user.name} · ${user.staff_id}` : undefined}>
                  <Avatar name={user.name} />
                  {rail ? null : (
                    <div className="min-w-0 leading-tight">
                      <p className="truncate text-meta font-semibold text-ink">{user.name}</p>
                      <p className="truncate text-xs text-ink-3">{user.staff_id} · {user.role === "owner" ? "Owner" : "Staff"}</p>
                    </div>
                  )}
                </div>
              ) : <div className="h-8 flex-1" />}
              <button onClick={toggleRail} title={rail ? "Expand sidebar" : "Collapse sidebar"} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm text-ink-3 transition-colors hover:bg-black/[0.05] hover:text-ink" aria-label={rail ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!rail}>
                {rail ? <PanelLeftOpen className="h-[17px] w-[17px]" /> : <PanelLeftClose className="h-[17px] w-[17px]" />}
              </button>
            </div>
          </div>
        </aside>

        {/* Desktop top bar */}
        <header className={cn("no-print sticky z-20 hidden h-[52px] items-center justify-between border-b border-line bg-surface/90 px-6 backdrop-blur-md lg:flex xl:px-8", demo ? "top-7" : "top-0")}>
          <button onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }))} className="flex h-[34px] w-72 items-center gap-2.5 rounded-md border border-line bg-canvas px-3 text-meta text-ink-3 transition-colors hover:border-line-2 hover:bg-surface" aria-keyshortcuts="Control+K">
            <ISearch className="h-4 w-4 shrink-0" /> <span className="truncate">Search guest or room</span> <span className="ml-auto flex shrink-0 gap-1"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>
          </button>
          <div className="flex items-center gap-2.5">
            <span className="mr-1 text-meta text-ink-3">{today}</span>
            {user ? <SoundToggle /> : null}
            {canBill && path !== "/bill" ? (
              <Link href="/bill" title="Quick bill (B)" className="press inline-flex h-[34px] items-center gap-2 rounded-md border border-line-2 bg-surface px-3 text-button text-ink transition-colors hover:bg-raised">
                <IBill className="h-4 w-4 text-ink-3" /> Quick bill
              </Link>
            ) : null}
            {canBook ? (
              <button onClick={() => window.dispatchEvent(new CustomEvent("ah:new-booking"))} title="New booking (N)" className="press inline-flex h-[34px] items-center gap-1.5 rounded-md bg-brand-600 px-3.5 text-button text-white shadow-[0_1px_2px_rgba(0,0,0,0.12)] transition-colors hover:bg-brand-700">
                <IPlus className="h-4 w-4" strokeWidth={2.25} /> New booking <Kbd className="ml-1 h-5 min-w-5 border-white/25 bg-white/10 text-white/80">N</Kbd>
              </button>
            ) : null}
          </div>
        </header>

        {/* Phone top bar */}
        <header className={cn("no-print sticky z-30 flex h-[52px] items-center justify-between border-b border-line bg-surface/90 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-md lg:hidden", demo ? "top-7" : "top-0")}>
          <Link href="/" className="flex items-center gap-2.5">
            <Logo small />
            <span className="text-[16px] font-semibold leading-none tracking-[-0.015em] text-ink">Alico Haven</span>
          </Link>
          <div className="flex items-center gap-1">
            <SyncStatus compact />
            {user ? <SoundToggle className="h-10 w-10" /> : null}
            {user ? <button onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }))} aria-label="Search" className="press flex h-10 w-10 items-center justify-center rounded-full bg-black/[0.045] text-ink-2"><ISearch className="h-5 w-5" /></button> : null}
          </div>
        </header>

        <main id="main" tabIndex={-1} className="outline-none mx-auto w-full max-w-[1480px] px-4 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:pt-6 lg:pb-12">
          {blocked ? (
            <div className="mx-auto mt-8 max-w-md space-y-3">
              <Notice tone="warn">You don&apos;t have access to {blocked}. Ask the owner if you need it.</Notice>
              <Link href="/" className="inline-block text-sm font-medium text-brand-700 underline">Back to today</Link>
            </div>
          ) : children}
        </main>

        {/* Phone tab bar: Today, Bookings, New booking, Money, More */}
        <nav aria-label="Main" className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-black/[0.06] bg-surface/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 lg:hidden">
          <div className="mx-auto grid min-h-[60px] max-w-xl px-1" style={{ gridTemplateColumns: `repeat(${Math.max(tabs.length + (canBook ? 1 : 0) + (user ? 1 : 0), 1)}, minmax(0, 1fr))` }}>
            {leftTabs.map(({ href, short, icon: Icon }) => (
              <TabLink key={href} href={href} label={short} active={isActive(path, href)} spring={spring}><Icon className="relative h-[22px] w-[22px]" /></TabLink>
            ))}
            {canBook ? (
              <button onClick={() => window.dispatchEvent(new CustomEvent("ah:new-booking"))} aria-label="New booking" className="group relative flex h-[60px] flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold text-brand-700">
                <span className="press flex h-9 w-12 items-center justify-center rounded-md bg-brand-600 text-white shadow-[0_4px_12px_-4px_rgba(31,86,68,0.55)] group-active:scale-95"><IPlus className="h-5 w-5" strokeWidth={2.25} /></span>
                Book
              </button>
            ) : null}
            {rightTabs.map(({ href, short, icon: Icon }) => (
              <TabLink key={href} href={href} label={short} active={isActive(path, href)} spring={spring}><Icon className="relative h-[22px] w-[22px]" /></TabLink>
            ))}
            {user ? (
              <button onClick={() => setMore(true)} aria-haspopup="dialog" className={cn("relative flex h-[60px] flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold transition-colors", moreActive ? "text-brand-600" : "text-ink-3")}>
                <IMore className="h-[22px] w-[22px]" />
                More
              </button>
            ) : null}
          </div>
        </nav>
        <Commands user={user} />
        {user ? <StaffAlerts /> : null}
        <Dialog open={more} onOpenChange={setMore} title="More">
          <ul className="-mx-2 divide-y divide-line">
            {moreItems.map(({ href, label, icon: Icon }) => (
              <li key={href}><Link href={href} className="flex h-12 items-center gap-3 rounded-md px-2 text-body font-medium text-ink hover:bg-black/[0.04]"><Icon className="h-[22px] w-[22px] text-ink-3" />{label}</Link></li>
            ))}
            {user && !can(user, "settings", "edit") ? <li><Link href="/settings" className="flex h-12 items-center gap-3 rounded-md px-2 text-body font-medium text-ink hover:bg-sand-100"><IAccount className="h-[22px] w-[22px] text-ink-3" />My account</Link></li> : null}
          </ul>
          <InstallButton label="Install app on this phone" className="mt-2 flex h-12 w-full items-center gap-3 rounded-md px-2 text-body font-medium text-brand-700 hover:bg-sand-100 [&>svg]:h-5 [&>svg]:w-5" />
          {user ? (
            <div className="mt-4 flex items-center gap-3 rounded-md bg-sunken px-3 py-2.5">
              <Avatar name={user.name} />
              <div className="min-w-0 leading-tight">
                <p className="truncate text-meta font-semibold text-ink">{user.name}</p>
                <p className="truncate text-xs text-ink-3">{user.staff_id} · {user.role === "owner" ? "Owner" : "Staff"}</p>
              </div>
            </div>
          ) : null}
        </Dialog>
      </div>
      </SheetsProvider>
      </DemoCtx.Provider>
    </UserCtx.Provider>
  );
}

function TabLink({ href, label, active, children }: { href: string; label: string; active: boolean; spring: object; children: React.ReactNode }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cn("press relative flex h-[60px] flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold transition-colors", active ? "text-brand-600" : "text-ink-3 hover:text-ink-2")}>
      {children}
      {label}
    </Link>
  );
}

export function Avatar({ name, small }: { name: string; small?: boolean }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-sand-200 font-semibold text-sand-700", small ? "h-8 w-8 text-tiny" : "h-8 w-8 text-xs")} aria-hidden>
      {initials || "?"}
    </span>
  );
}

/**
 * The Alico Haven mark, option A "arched doorway": an arch with a threshold and a lamp.
 * Logo options live in public/assets/brand/options; swap the paths here once the owner picks.
 */
export function Logo({ small, onDark, large }: { small?: boolean; onDark?: boolean; large?: boolean }) {
  const size = large ? "h-12 w-12 rounded-[12px]" : small ? "h-8 w-8 rounded-[8px]" : "h-9 w-9 rounded-[9px]";
  const tiny = small;
  return (
    <span className={cn("relative flex shrink-0 items-center justify-center", size, onDark ? "bg-white/10 ring-1 ring-white/15" : "bg-brand-600")} aria-hidden>
      <svg viewBox="0 0 48 48" className="h-full w-full" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <g stroke="#f7f4ef" strokeWidth={tiny ? 3.6 : 3}>
          <path d="M14 40V22a10 10 0 0 1 20 0v18" />
          <path d="M8 40h32" />
          {tiny ? null : <path d="M20 40v-8a4 4 0 0 1 8 0v8" strokeWidth="2.2" />}
        </g>
        <circle cx="24" cy={tiny ? 23 : 19} r={tiny ? 2.8 : 2.2} fill="#b95d40" />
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
    if (r.payments) toast(`${r.payments} payment${r.payments === 1 ? "" : "s"} saved. Check Payments for any waiting for verification.`);
    if (r.conflicts || r.failed) toast(`${r.conflicts + r.failed} draft(s) need your attention`, "bad");
    else if (manual && !r.confirmed.length && !r.expenses && !r.payments) toast("Nothing to sync", "info");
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

  // Windows app: once the offline copy of the screens is in place, the next start without
  // internet opens it instead of asking to connect.
  useEffect(() => {
    if (!isDesktop() || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.ready.then(() => desktopInvoke("mark_ready")).catch(() => {});
  }, []);

  // Bring in changes other staff made on their devices: reload open screens every minute while
  // this window is in front and the server can be reached.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && online) refreshAll();
    }, 60_000);
    return () => clearInterval(t);
  }, [online]);

  if (online && drafts.length === 0) {
    return compact ? null : (
      <p className="flex h-8 items-center gap-2 px-3 text-xs text-ink-3">
        <span className="relative flex h-2 w-2" aria-hidden>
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
        description={`${online ? `Work saved on this ${isDesktop() ? "computer" : "device"}.` : "You can view saved data and save draft bookings, expenses and payments. Nothing is booked until it syncs and the server confirms the room is free. Offline UPI and bank payments wait for verification after they sync."}${since ? ` Last synced ${since}.` : ""}`}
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
                  ) : isPaymentDraft(d) ? (
                    <div className="min-w-0">
                      <p className="truncate font-medium">Payment: {d.bookingCode} · {d.guestName}</p>
                      <p className="text-sm text-ink-3 tabular-nums">
                        {formatINR(d.payload.amountPaise)} · {d.payload.method === "cash" ? "Cash in hand" : `${d.payload.method.toUpperCase()}, will wait for verification`}
                                              </p>
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <p className="truncate font-medium">{d.payload.guestName}</p>
                      <p className="text-sm text-ink-3">Room {d.payload.roomNumber} · {formatDate(d.payload.checkIn)} to {formatDate(d.payload.checkOut)}</p>
                    </div>
                  )}
                  <Badge tone={d.status === "pending" ? "info" : "bad"}>{d.status === "pending" ? "Waiting to sync" : d.status === "conflict" ? (isPaymentDraft(d) ? "Check amount" : "Room taken") : "Not saved"}</Badge>
                </div>
                {d.error ? <p className="mt-1 text-sm text-bad-700">{d.error}</p> : null}
                {d.status !== "pending" ? (
                  <div className="mt-2 flex gap-2">
                    {isExpenseDraft(d) || isPaymentDraft(d) ? null : <Button size="sm" variant="secondary" onClick={() => { setOpen(false); router.push(`/bookings/new?draft=${d.id}`); }}>Fix and book</Button>}
                    {d.status === "error" ? <Button size="sm" variant="secondary" disabled={!online} onClick={() => retryDraft(d.id)}><RefreshCw className="h-4 w-4" /> Try again</Button> : null}
                    <Button size="sm" variant="ghost" onClick={() => { if (window.confirm("Discard this item from this device? It has not been saved on the server.")) removeDraft(d.id); }}>Discard</Button>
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
