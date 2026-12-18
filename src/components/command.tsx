"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as RD from "@radix-ui/react-dialog";
import { Search, CornerDownLeft } from "lucide-react";
import { cn, Dialog } from "./ui";
import { ICONS } from "@/lib/icons";
import { can } from "@/lib/permissions";
import { useApi } from "@/lib/client/api";
import type { SessionUser } from "@/lib/auth";

type Item = { id: string; group: "Actions" | "Go to" | "Rooms" | "Guests"; label: string; hint?: string; keys?: string; href: string; icon: React.ComponentType<{ className?: string }>; words: string };

/** True when the key press belongs to a field or an open dialog, so letter shortcuts must not fire. */
function typing(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t?.closest("input, textarea, select, [contenteditable=true], [role=dialog]");
}

export const SHORTCUTS: { keys: string; what: string; whileTyping?: boolean }[] = [
  { keys: "Ctrl K", what: "Find a guest, booking, phone or room, or run any action", whileTyping: true },
  { keys: "/", what: "Search" },
  { keys: "N", what: "New booking" },
  { keys: "P", what: "Record a payment" },
  { keys: "E", what: "Add an expense" },
  { keys: "B", what: "Quick bill" },
  { keys: "W", what: "Walk-in (book and check in now)" },
  { keys: "G then T", what: "Go to Today" },
  { keys: "G then R", what: "Go to Rooms" },
  { keys: "G then B", what: "Go to Bookings" },
  { keys: "G then M", what: "Go to Money (payments)" },
  { keys: "1 to 7", what: "Pick that room on the map (Today and Rooms)" },
  { keys: "← → ↑ ↓", what: "Move between rooms on the map" },
  { keys: "Ctrl Enter", what: "Save the open form", whileTyping: true },
  { keys: "Esc", what: "Close the sheet, dialog or room panel", whileTyping: true },
  { keys: "?", what: "Show these shortcuts" },
];

/** Keyboard shortcuts, the command palette and the shortcut help, for the whole app. */
export function Commands({ user }: { user: SessionUser | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const pendingG = useRef(0);

  useEffect(() => {
    if (!user) return;
    const go = (href: string) => router.push(href);
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); return; }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        // Save the open form: submit the form being typed in, or press the open dialog's main button.
        const form = (document.activeElement as HTMLInputElement | null)?.form;
        if (form) { e.preventDefault(); form.requestSubmit(); return; }
        const dialogs = document.querySelectorAll<HTMLElement>("[role=dialog]");
        const btns = dialogs.length ? dialogs[dialogs.length - 1]!.querySelectorAll<HTMLButtonElement>("button[data-primary]:not([disabled])") : null;
        const btn = btns?.length ? btns[btns.length - 1] : null;
        if (btn) { e.preventDefault(); btn.click(); }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      const k = e.key;
      if (Date.now() - pendingG.current < 1200) {
        pendingG.current = 0;
        const to = { t: "/", r: "/rooms", b: "/bookings", m: "/payments" }[k.toLowerCase()];
        if (to) { e.preventDefault(); go(to); }
        return;
      }
      if (k === "g" || k === "G") { pendingG.current = Date.now(); return; }
      if (k === "/") { e.preventDefault(); setOpen(true); }
      else if (k === "?") { e.preventDefault(); setHelp(true); }
      else if ((k === "n" || k === "N") && can(user, "bookings", "create")) { e.preventDefault(); window.dispatchEvent(new CustomEvent("ah:new-booking")); }
      else if ((k === "p" || k === "P") && can(user, "payments", "create")) { e.preventDefault(); go("/payments?record=1"); }
      else if ((k === "e" || k === "E") && can(user, "expenses", "create")) { e.preventDefault(); go("/expenses?new=1"); }
      else if ((k === "b" || k === "B") && can(user, "bookings", "view") && (can(user, "bills", "view") || can(user, "payments", "create"))) { e.preventDefault(); go("/bill"); }
      else if ((k === "w" || k === "W") && can(user, "bookings", "create")) { e.preventDefault(); window.dispatchEvent(new CustomEvent("ah:new-booking")); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [user, router]);

  if (!user) return null;
  return (
    <>
      <Palette user={user} open={open} onOpenChange={setOpen} onHelp={() => { setOpen(false); setHelp(true); }} />
      <Dialog open={help} onOpenChange={setHelp} title="Keyboard shortcuts" description="Letter keys work when you are not typing in a box.">
        <dl className="divide-y divide-line">
          {SHORTCUTS.map((s) => (
            <div key={s.keys} className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-body text-ink-2">{s.what}</dt>
              <dd className="flex shrink-0 gap-1">{s.keys.split(" ").map((k, i) => k === "then" || k === "to" ? <span key={i} className="px-0.5 text-xs text-ink-3">{k}</span> : <Kbd key={i}>{k}</Kbd>)}</dd>
            </div>
          ))}
        </dl>
      </Dialog>
    </>
  );
}

export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return <kbd className={cn("inline-flex h-6 min-w-6 items-center justify-center rounded-sm border border-line-2 bg-raised px-1.5 font-sans text-xs font-semibold text-ink-2", className)}>{children}</kbd>;
}

interface Booking { id: number; code: string; guest_name: string; guest_phone: string | null; room_number: string; check_in: string; status: string }
interface Room { id: number; number: string; floor: number }

function Palette({ user, open, onOpenChange, onHelp }: { user: SessionUser; open: boolean; onOpenChange: (v: boolean) => void; onHelp: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const bookings = useApi<{ bookings: Booking[] }>(open && can(user, "bookings", "view") ? "/api/bookings" : null);
  const rooms = useApi<{ rooms: Room[] }>(open && can(user, "rooms", "view") ? "/api/rooms" : null);
  useEffect(() => { if (open) { setQ(""); setActive(0); } }, [open]);

  const items: Item[] = useMemo(() => {
    const out: Item[] = [];
    const add = (i: Item) => out.push(i);
    if (can(user, "bookings", "create")) add({ id: "a-book", group: "Actions", label: "New booking", keys: "N", href: "/bookings/new", icon: ICONS.newBooking, words: "new booking book walk in reservation" });
    if (can(user, "bookings", "create")) add({ id: "a-walk", group: "Actions", label: "Walk-in: book and check in now", keys: "W", href: "/bookings/new?walkin=1", icon: ICONS.checkIn, words: "walk in walkin guest now check in" });
    if (can(user, "bookings", "view") && (can(user, "bills", "view") || can(user, "payments", "create"))) add({ id: "a-bill", group: "Actions", label: "Quick bill", keys: "B", href: "/bill", icon: ICONS.print, words: "quick bill pos invoice print receipt checkout pay" });
    if (can(user, "payments", "create")) add({ id: "a-pay", group: "Actions", label: "Record a payment", keys: "P", href: "/payments?record=1", icon: ICONS.recordPayment, words: "record payment money cash upi advance" });
    if (can(user, "expenses", "create")) add({ id: "a-exp", group: "Actions", label: "Add an expense", keys: "E", href: "/expenses?new=1", icon: ICONS.expenses, words: "add expense spend bill electricity" });
    const nav: [string, string, Item["icon"], boolean, string][] = [
      ["Today", "/", ICONS.today, can(user, "dashboard", "view"), "today dashboard home"],
      ["Rooms", "/rooms", ICONS.rooms, can(user, "rooms", "view"), "rooms map cleaning"],
      ["Bookings", "/bookings", ICONS.bookings, can(user, "bookings", "view"), "bookings calendar"],
      ["Quick bill", "/bill", ICONS.print, can(user, "bookings", "view") && (can(user, "bills", "view") || can(user, "payments", "create")), "quick bill pos billing"],
      ["Housekeeping", "/housekeeping", ICONS.rooms, can(user, "cleaning", "view"), "housekeeping cleaning board rooms to clean"],
      ["Overview (owner)", "/owner", ICONS.closing, can(user, "reports", "view"), "owner overview revenue month profit"],
      ["Payments and bills", "/payments", ICONS.payments, can(user, "payments", "view"), "payments bills receipts verify upi"],
      ["Expenses", "/expenses", ICONS.expenses, can(user, "expenses", "view"), "expenses"],
      ["Closing and reports", "/reports", ICONS.closing, can(user, "reports", "view") || can(user, "closing", "view"), "daily closing reports cash"],
      ["History", "/history", ICONS.history, can(user, "bookings", "view"), "history activity audit"],
      ["Settings", "/settings", ICONS.settings, true, "settings admin prices upi account password"],
      ["Staff and permissions", "/staff", ICONS.settings, can(user, "staff", "manage"), "staff users permissions access"],
    ];
    for (const [label, href, icon, ok, words] of nav) if (ok) add({ id: `g-${href}`, group: "Go to", label, href, icon, words });
    for (const r of rooms.data?.rooms ?? []) add({ id: `r-${r.id}`, group: "Rooms", label: `Room ${r.number}`, hint: r.floor === 0 ? "Ground floor" : "First floor", href: `/rooms`, icon: ICONS.rooms, words: `room ${r.number}` });
    for (const b of bookings.data?.bookings ?? []) add({ id: `b-${b.id}`, group: "Guests", label: b.guest_name, hint: `Room ${b.room_number} · ${b.code}${b.status === "checked_in" ? " · in house" : ""}`, href: `/bookings/${b.id}`, icon: ICONS.bookings, words: `${b.guest_name} ${b.code} ${b.guest_phone ?? ""} ${(b.guest_phone ?? "").replace(/\D/g, "")} room ${b.room_number}`.toLowerCase() });
    return out;
  }, [user, rooms.data, bookings.data]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return items.filter((i) => i.group === "Actions" || i.group === "Go to");
    const parts = t.split(/\s+/);
    return items.filter((i) => parts.every((p) => `${i.label.toLowerCase()} ${i.words}`.includes(p))).slice(0, 30);
  }, [items, q]);
  useEffect(() => setActive(0), [q]);
  useEffect(() => { listRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" }); }, [active]);

  const run = (i: Item | undefined) => { if (!i) return; onOpenChange(false); router.push(i.href); };
  let lastGroup = "";

  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="animate-overlay-in fixed inset-0 z-50 bg-brand-950/35" />
        <RD.Content className="animate-fade-in fixed inset-x-3 top-[10vh] z-50 mx-auto flex max-h-[70vh] max-w-xl flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--shadow-pop)] focus:outline-none" aria-describedby={undefined}>
          <RD.Title className="sr-only">Search and commands</RD.Title>
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search className="h-5 w-5 shrink-0 text-ink-3" aria-hidden />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, shown.length - 1)); }
                else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
                else if (e.key === "Enter") { e.preventDefault(); run(shown.at(active)); }
              }}
              placeholder="Guest name, phone, booking code, room, or an action"
              className="h-14 w-full bg-transparent text-base text-ink placeholder:text-ink-3 focus:outline-none"
              aria-label="Search"
              role="combobox"
              aria-expanded="true"
              aria-controls="cmd-list"
              aria-activedescendant={shown.at(active) ? `cmd-${shown.at(active)!.id}` : undefined}
            />
            <Kbd className="hidden sm:inline-flex">Esc</Kbd>
          </div>
          <ul ref={listRef} id="cmd-list" role="listbox" className="min-h-0 flex-1 overflow-y-auto p-2">
            {shown.length ? shown.map((i, n) => {
              const header = i.group !== lastGroup ? i.group : null;
              lastGroup = i.group;
              const Icon = i.icon;
              return (
                <li key={i.id} role="presentation">
                  {header ? <p className="px-3 pt-3 pb-1 text-overline uppercase tracking-[0.08em] text-ink-3">{header}</p> : null}
                  <button
                    id={`cmd-${i.id}`}
                    data-i={n}
                    role="option"
                    aria-selected={n === active}
                    onMouseMove={() => setActive(n)}
                    onClick={() => run(i)}
                    className={cn("flex h-11 w-full items-center gap-3 rounded-md px-3 text-left text-body", n === active ? "bg-brand-100 text-brand-700" : "text-ink")}
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0 opacity-80" />
                    <span className="min-w-0 flex-1 truncate font-medium">{i.label}{i.hint ? <span className="font-normal text-ink-3"> · {i.hint}</span> : null}</span>
                    {i.keys ? <Kbd>{i.keys}</Kbd> : n === active ? <CornerDownLeft className="h-4 w-4 text-ink-3" aria-hidden /> : null}
                  </button>
                </li>
              );
            }) : <li className="px-3 py-8 text-center text-body text-ink-3">Nothing matches &ldquo;{q}&rdquo;. Bookings that are checked out or cancelled are in History.</li>}
          </ul>
          <div className="flex items-center justify-between border-t border-line bg-raised px-4 py-2 text-xs text-ink-3">
            <span>Arrow keys to move, Enter to open</span>
            <button onClick={onHelp} className="font-semibold text-brand-700 hover:underline">All shortcuts (?)</button>
          </div>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
