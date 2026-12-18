"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/components/ui";

/** Compact pieces shared by the Today and Owner workspaces. */
export function Cell({ label, value, sub, tone, href }: { label: string; value: React.ReactNode; sub: string; tone?: "ok" | "bad" | "warn"; href?: string }) {
  const inner = (
    <>
      <p className="text-tiny font-semibold uppercase tracking-[0.08em] text-ink-3">{label}</p>
      <p className={cn("tabular mt-0.5 text-[1.375rem] font-semibold leading-7 tracking-[-0.01em]", tone === "ok" ? "text-ok-700" : tone === "bad" ? "text-bad-700" : tone === "warn" ? "text-warn-700" : "text-ink")}>{value}</p>
      <p className="truncate text-xs text-ink-3">{sub}</p>
    </>
  );
  return href ? <Link href={href} className="block min-w-0 px-3.5 py-2.5 transition-colors hover:bg-raised">{inner}</Link> : <div className="min-w-0 px-3.5 py-2.5">{inner}</div>;
}

export function Panel({ title, link, children, className }: { title: string; link?: { href: string; label: string }; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 rounded-lg border border-line bg-surface px-4 pb-2 pt-3", className)} aria-label={title}>
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-meta font-semibold text-ink">{title}</h2>
        {link ? <Link href={link.href} className="inline-flex items-center text-xs font-semibold text-brand-700 hover:underline">{link.label}<ChevronRight className="h-3.5 w-3.5" /></Link> : null}
      </div>
      {children}
    </section>
  );
}

export function Row({ label, value, strong, href }: { label: string; value: string; strong?: boolean; href?: string }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <dt className={cn(strong ? "font-semibold text-ink" : "text-ink-2")}>{href ? <Link href={href} className="hover:underline">{label}</Link> : label}</dt>
      <dd className={cn("tabular", strong ? "font-semibold text-ok-700" : "text-ink")}>{value}</dd>
    </div>
  );
}


/** Activity log tags: what kind of thing happened. */
export const KIND = {
  booking: { label: "Booking", cls: "text-info-700" },
  payment: { label: "Payment", cls: "text-ok-700" },
  bill: { label: "Bill", cls: "text-info-700" },
  cancel: { label: "Cancel", cls: "text-bad-700" },
  stay: { label: "Stay", cls: "text-brand-700" },
  room: { label: "Room", cls: "text-plum-700" },
  money: { label: "Money", cls: "text-warn-700" },
  staff: { label: "Staff", cls: "text-ink-3" },
} as const;

export function kindOf(action: string): keyof typeof KIND {
  if (action === "booking.cancelled" || action === "booking.no_show" || action === "payment.voided") return "cancel";
  if (action === "booking.checked_in" || action === "booking.checked_out") return "stay";
  if (action.startsWith("booking.")) return "booking";
  if (action.startsWith("payment.")) return "payment";
  if (action.startsWith("bill.")) return "bill";
  if (action.startsWith("room.")) return "room";
  if (action.startsWith("expense.") || action.startsWith("closing.")) return "money";
  return "staff";
}

export type AttentionItem = { key: string; text: React.ReactNode; high?: boolean; action?: React.ReactNode };

/** One compact list for things that need someone, most urgent first. A coloured dot marks how urgent; the text stays calm. */
export function NeedsAttention({ items, className }: { items: AttentionItem[]; className?: string }) {
  if (!items.length) return null;
  const sorted = [...items].sort((a, b) => Number(!!b.high) - Number(!!a.high));
  return (
    <section aria-labelledby="attn-h" className={cn("rounded-lg border border-line bg-surface px-4 pb-1 pt-3", className)}>
      <h2 id="attn-h" className="text-meta font-semibold text-ink">Needs attention <span className="tabular text-ink-3">{items.length}</span></h2>
      <ul className="divide-y divide-line text-meta">
        {sorted.map((a) => (
          <li key={a.key} className="flex items-center gap-3 py-2">
            <span className={cn("h-2 w-2 shrink-0 rounded-full", a.high ? "bg-bad-600" : "bg-warn-500")} aria-hidden />
            <span className="sr-only">{a.high ? "Urgent: " : ""}</span>
            <span className="min-w-0 flex-1 text-ink-2">{a.text}</span>
            {a.action ? <span className="shrink-0 font-semibold text-brand-700">{a.action}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
