"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, Printer, Download, Plus, ChevronLeft, ChevronRight, Smartphone, Receipt, CalendarCheck, Banknote, IndianRupee, Wallet, Activity, CalendarDays, FileSpreadsheet, Percent, TrendingUp } from "lucide-react";
import { Button, Card, CardHeader, PageHeader, Segmented, Field, Input, MoneyInput, Select, Textarea, Skeleton, ErrorNote, Notice, Dialog, Stat, Badge, useToast } from "@/components/ui";
import { useCan } from "@/components/shell";
import { api, ApiError, refreshAll, useApi, useOnline } from "@/lib/client/api";
import { formatINR, toPaise } from "@/lib/money";
import { addDays, formatDate, formatDateTime, todayIST } from "@/lib/time";
import { CATEGORY_LABEL } from "@/lib/labels";
import { printPage } from "@/lib/client/platform";

interface Day {
  day: string;
  opening: number | null;
  openingSetBy: string | null;
  cash: { received: number; refunds: number; expenses: number; adjustments: number; expectedClosing: number | null };
  digital: { upi: number; bank: number; other: number; refunds: number };
  collectedTotal: number;
  pendingVerification: number;
  expenses: { total: number; byCategory: { category: string; total: number }[] };
  bookings: { created: number; checkIns: number; checkOuts: number; cancelled: number };
  outstanding: number;
  adjustments: { id: number; kind: string; amount_paise: number; reason: string; at: string; by_name: string | null }[];
  closed: { at: string; by: string | null; note: string | null } | null;
}

function ReportsInner() {
  const params = useSearchParams();
  const router = useRouter();
  const canClosing = useCan("closing", "view");
  const canReports = useCan("reports", "view");
  const tab = params.get("tab") === "monthly" && canReports ? "monthly" : canClosing ? "daily" : "monthly";
  return (
    <div className="animate-rise">
      <PageHeader title="Reports" subtitle="Daily cash closing, monthly figures and exports." />
      {canClosing && canReports ? (
        <div className="no-print mb-4">
          <Segmented ariaLabel="Report" value={tab} onChange={(t) => router.replace(`/reports${t === "monthly" ? "?tab=monthly" : ""}`, { scroll: false })} options={[{ value: "daily", label: "Daily closing" }, { value: "monthly", label: "Monthly" }]} />
        </div>
      ) : null}
      {tab === "daily" ? <DailyClosing /> : <Monthly />}
    </div>
  );
}

function DailyClosing() {
  const today = todayIST();
  const [day, setDay] = useState(today);
  const q = useApi<Day>(`/api/closing?day=${day}`);
  const canEdit = useCan("closing", "edit");
  const canClose = useCan("closing", "create");
  const online = useOnline();
  const [dialog, setDialog] = useState<null | "opening" | "adjust" | "close">(null);
  const d = q.data;

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-end gap-2">
        <Button size="icon" variant="secondary" onClick={() => setDay(addDays(day, -1))} aria-label="Previous day"><ChevronLeft className="h-4 w-4" /></Button>
        <Input type="date" aria-label="Day" className="w-44" max={today} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <Button size="icon" variant="secondary" onClick={() => setDay(addDays(day, 1))} disabled={day >= today} aria-label="Next day"><ChevronRight className="h-4 w-4" /></Button>
        <Button variant="secondary" onClick={() => void printPage()} disabled={!d} className="ml-auto"><Printer className="h-4 w-4" /> Print</Button>
      </div>
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      {!d ? (
        q.error ? null : <Skeleton className="h-80 rounded-lg" />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-[1.75rem] leading-9 text-ink">{formatDate(d.day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h2>
            {d.closed ? <Badge tone="ok"><Lock className="mr-1 inline h-3 w-3" />Closed</Badge> : <Badge tone="warn">Open</Badge>}
          </div>
          {d.closed ? (
            <p className="-mt-3 text-sm text-ink-3">Closed {formatDateTime(d.closed.at)}{d.closed.by ? ` by ${d.closed.by}` : ""}{d.closed.note ? ` · ${d.closed.note}` : ""}. Corrections are recorded as cash adjustments.</p>
          ) : null}
          {d.pendingVerification ? <Notice tone="warn">{formatINR(d.pendingVerification)} in UPI or bank payments is still waiting for verification and is not counted below.</Notice> : null}

          <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat icon={<Wallet />} label="Collected (all methods)" value={formatINR(d.collectedTotal)} tone="ok" />
            <Stat icon={<Receipt />} label="Expenses" value={formatINR(d.expenses.total)} />
            <Stat icon={<Banknote />} label="Expected cash in drawer" value={d.cash.expectedClosing === null ? "—" : formatINR(d.cash.expectedClosing)} sub={d.cash.expectedClosing === null ? "Enter opening cash" : undefined} />
            <Stat icon={<IndianRupee />} label="Balances owed (all guests)" value={formatINR(d.outstanding)} tone={d.outstanding ? "bad" : undefined} />
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader
                icon={<Banknote />}
                title="Cash"
                action={!d.closed && canEdit ? <Button size="sm" variant="secondary" onClick={() => setDialog("opening")} disabled={!online} className="no-print">{d.opening === null ? "Set opening cash" : "Change opening"}</Button> : undefined}
              />
              <dl className="space-y-2 border-t border-line px-4 py-4 text-sm sm:px-5">
                <Row k={`Opening cash${d.openingSetBy ? ` (by ${d.openingSetBy})` : ""}`} v={d.opening === null ? "Not entered" : formatINR(d.opening)} />
                <Row k="+ Cash received" v={formatINR(d.cash.received)} />
                <Row k="− Cash refunds" v={formatINR(d.cash.refunds)} />
                <Row k="− Cash expenses" v={formatINR(d.cash.expenses)} />
                <Row k="± Adjustments" v={`${d.cash.adjustments < 0 ? "− " : ""}${formatINR(Math.abs(d.cash.adjustments))}`} />
                <Row k="Expected closing cash" v={d.cash.expectedClosing === null ? "—" : formatINR(d.cash.expectedClosing)} strong />
              </dl>
            </Card>
            <Card>
              <CardHeader icon={<Smartphone />} title="UPI, bank and other" subtitle="Verified payments only" />
              <dl className="space-y-2 border-t border-line px-4 py-4 text-sm sm:px-5">
                <Row k="UPI" v={formatINR(d.digital.upi)} />
                <Row k="Bank transfer" v={formatINR(d.digital.bank)} />
                <Row k="Other" v={formatINR(d.digital.other)} />
                {d.digital.refunds ? <Row k="− Refunds (non-cash)" v={formatINR(d.digital.refunds)} /> : null}
              </dl>
            </Card>
            <Card>
              <CardHeader icon={<Receipt />} title="Expenses by category" />
              {d.expenses.byCategory.length ? (
                <dl className="space-y-2 border-t border-line px-4 py-4 text-sm sm:px-5">
                  {d.expenses.byCategory.map((c) => <Row key={c.category} k={CATEGORY_LABEL[c.category] ?? c.category} v={formatINR(c.total)} />)}
                </dl>
              ) : <p className="border-t border-line px-5 py-4 text-sm text-ink-3">No expenses.</p>}
            </Card>
            <Card>
              <CardHeader icon={<CalendarCheck />} title="Bookings" />
              <dl className="space-y-2 border-t border-line px-4 py-4 text-sm sm:px-5">
                <Row k="New bookings" v={String(d.bookings.created)} />
                <Row k="Check-ins" v={String(d.bookings.checkIns)} />
                <Row k="Check-outs" v={String(d.bookings.checkOuts)} />
                <Row k="Cancelled or no-show" v={String(d.bookings.cancelled)} />
              </dl>
            </Card>
          </div>

          <Card>
            <CardHeader icon={<Banknote />} title="Cash adjustments" subtitle="Withdrawals, deposits and corrections" action={canEdit ? <Button size="sm" variant="secondary" onClick={() => setDialog("adjust")} disabled={!online} className="no-print"><Plus className="h-4 w-4" /> Add</Button> : undefined} />
            {d.adjustments.length ? (
              <ul className="divide-y divide-line border-t border-line">
                {d.adjustments.map((a) => (
                  <li key={a.id} className="flex justify-between gap-3 px-4 py-3 text-sm sm:px-5">
                    <span className="min-w-0">
                      <span className="block font-medium capitalize">{a.kind}</span>
                      <span className="block text-ink-3">{a.reason} · {formatDateTime(a.at)}{a.by_name ? ` · ${a.by_name}` : ""}</span>
                    </span>
                    <span className="tabular shrink-0 font-semibold">{a.amount_paise < 0 ? "− " : "+ "}{formatINR(Math.abs(a.amount_paise))}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="border-t border-line px-5 py-4 text-sm text-ink-3">None.</p>}
          </Card>

          {!d.closed && canClose ? (
            <div className="no-print">
              <Button size="lg" onClick={() => setDialog("close")} disabled={!online}><Lock className="h-4 w-4" /> Close {d.day === todayIST() ? "today" : "this day"}</Button>
            </div>
          ) : null}
        </>
      )}
      {dialog && d ? <ClosingDialog kind={dialog} d={d} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

function ClosingDialog({ kind, d, onClose }: { kind: "opening" | "adjust" | "close"; d: Day; onClose: () => void }) {
  const toast = useToast();
  const [amount, setAmount] = useState(kind === "opening" && d.opening !== null ? String(d.opening / 100) : "");
  const [adjKind, setAdjKind] = useState<"withdrawal" | "deposit" | "adjustment">("withdrawal");
  const [sign, setSign] = useState<"plus" | "minus">("minus");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setError(null);
    let body: Record<string, unknown>;
    if (kind === "close") body = { action: "close", day: d.day, note: reason.trim() || null };
    else {
      const p = toPaise(amount);
      if (p === null || (kind === "adjust" && p === 0)) return setError("Enter the amount");
      if (kind === "opening") body = { action: "opening", day: d.day, amountPaise: p };
      else {
        if (reason.trim().length < 3) return setError("Give a reason");
        body = { action: "adjust", day: d.day, kind: adjKind, amountPaise: adjKind === "adjustment" && sign === "minus" ? -p : p, reason: reason.trim() };
      }
    }
    setBusy(true);
    try {
      await api("/api/closing", { method: "POST", body });
      toast(kind === "close" ? "Day closed" : kind === "opening" ? "Opening cash saved" : "Adjustment recorded");
      refreshAll();
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={kind === "close" ? `Close ${formatDate(d.day)}?` : kind === "opening" ? "Opening cash" : "Cash adjustment"}
      description={kind === "close" ? "The figures are saved as they are now. Later corrections are recorded as adjustments, not edits." : kind === "opening" ? "Count the cash in the drawer at the start of the day." : d.closed ? "This day is closed, so this is recorded as a correction after closing." : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={go} loading={busy}>{kind === "close" ? "Close day" : "Save"}</Button>
        </>
      }
    >
      <div
        className="space-y-4"
        onKeyDown={(e) => {
          // Enter in an amount or reason box saves, like the Save button (a note box keeps Enter for new lines).
          if (e.key === "Enter" && !busy && (e.target as HTMLElement).tagName === "INPUT") {
            e.preventDefault();
            go();
          }
        }}
      >
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {kind === "close" ? (
          <>
            <dl className="space-y-2 text-sm">
              <Row k="Collected" v={formatINR(d.collectedTotal)} />
              <Row k="Expenses" v={formatINR(d.expenses.total)} />
              <Row k="Expected cash in drawer" v={d.cash.expectedClosing === null ? "Opening cash not entered" : formatINR(d.cash.expectedClosing)} strong />
            </dl>
            {d.pendingVerification ? <Notice tone="warn">{formatINR(d.pendingVerification)} is still waiting for verification.</Notice> : null}
            <Field label="Note" htmlFor="cl-note"><Textarea id="cl-note" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Optional, for example the cash actually counted" /></Field>
          </>
        ) : (
          <>
            {kind === "adjust" ? (
              <Field label="Type">
                <Segmented ariaLabel="Adjustment type" className="w-full" value={adjKind} onChange={setAdjKind} options={[{ value: "withdrawal", label: "Taken out" }, { value: "deposit", label: "Put in" }, { value: "adjustment", label: "Correction" }]} />
              </Field>
            ) : null}
            {kind === "adjust" && adjKind === "adjustment" ? (
              <Field label="Direction">
                <Segmented ariaLabel="Direction" className="w-full" value={sign} onChange={setSign} options={[{ value: "minus", label: "Less cash" }, { value: "plus", label: "More cash" }]} />
              </Field>
            ) : null}
            <Field label="Amount" htmlFor="cl-amt" required><MoneyInput id="cl-amt" value={amount} onChange={setAmount} autoFocus /></Field>
            {kind === "adjust" ? (
              <Field label="Reason" htmlFor="cl-r" required><Input id="cl-r" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
            ) : null}
          </>
        )}
      </div>
    </Dialog>
  );
}

interface Month {
  month: string;
  days: number;
  revenue: { stays: { total: number; count: number; room: number; extras: number; discounts: number }; cancellationCharges: { total: number; count: number; no_show: number }; total: number };
  collections: { received: number; refunded: number; net: number; byMethod: { cash: number; upi: number; bank: number; other: number } };
  expenses: { total: number; count: number; byCategory: { category: string; total: number }[] };
  net: number;
  occupancy: { nightsSold: number; nightsAvailable: number; percent: number };
  outstanding: { total: number; count: number };
  counts: { bookings: number; checkins: number };
  daily: { day: string; collected: number; refunded: number; expenses: number }[];
}

function Monthly() {
  const today = todayIST();
  const [month, setMonth] = useState(today.slice(0, 7));
  const q = useApi<Month>(`/api/reports/monthly?month=${month}`);
  const d = q.data;
  const shift = (n: number) => {
    const [y, m] = month.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(dt.toISOString().slice(0, 7));
  };
  const monthStart = `${month}-01`;
  const monthEnd = d ? addDays(monthStart, d.days - 1) : monthStart;
  const exportTo = monthEnd > today ? today : monthEnd;

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-end gap-2">
        <Button size="icon" variant="secondary" onClick={() => shift(-1)} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Button>
        <Input type="month" aria-label="Month" className="w-44" max={today.slice(0, 7)} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <Button size="icon" variant="secondary" onClick={() => shift(1)} disabled={month >= today.slice(0, 7)} aria-label="Next month"><ChevronRight className="h-4 w-4" /></Button>
        <Button variant="secondary" onClick={() => void printPage()} disabled={!d} className="ml-auto"><Printer className="h-4 w-4" /> Print</Button>
      </div>
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      {!d ? (
        q.error ? null : <Skeleton className="h-80 rounded-lg" />
      ) : (
        <>
          <h2 className="font-display text-[1.75rem] leading-9 text-ink">{formatDate(monthStart, { month: "long", year: "numeric" })}</h2>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat icon={<Wallet />} label="Money in (net of refunds)" value={formatINR(d.collections.net)} tone="ok" />
            <Stat icon={<Receipt />} label="Expenses" value={formatINR(d.expenses.total)} sub={`${d.expenses.count} entries`} />
            <Stat icon={<TrendingUp />} label="Cash flow after expenses" value={formatINR(d.net)} tone={d.net < 0 ? "bad" : undefined} />
            <Stat icon={<Percent />} label="Booked for the month" value={`${d.occupancy.percent}%`} sub={`${d.occupancy.nightsSold} of ${d.occupancy.nightsAvailable} room-nights, including future bookings`} />
          </section>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader icon={<IndianRupee />} title="Billed" subtitle="Stays checked out this month, plus cancellation charges" />
              <dl className="space-y-2 border-t border-line px-4 py-4 text-sm sm:px-5">
                <Row k={`Room and bed charges (${d.revenue.stays.count} stays)`} v={formatINR(d.revenue.stays.room)} />
                <Row k="Additional charges" v={formatINR(d.revenue.stays.extras)} />
                <Row k="Discounts" v={`− ${formatINR(d.revenue.stays.discounts)}`} />
                <Row k={`Cancellation and no-show charges (${d.revenue.cancellationCharges.count})`} v={formatINR(d.revenue.cancellationCharges.total)} />
                <Row k="Total billed" v={formatINR(d.revenue.total)} strong />
              </dl>
            </Card>
            <Card>
              <CardHeader icon={<Wallet />} title="Collected" subtitle="Verified payments received this month" />
              <dl className="space-y-2 border-t border-line px-4 py-4 text-sm sm:px-5">
                <Row k="Cash" v={formatINR(d.collections.byMethod.cash)} />
                <Row k="UPI" v={formatINR(d.collections.byMethod.upi)} />
                <Row k="Bank" v={formatINR(d.collections.byMethod.bank)} />
                <Row k="Other" v={formatINR(d.collections.byMethod.other)} />
                <Row k="Refunds paid" v={`− ${formatINR(d.collections.refunded)}`} />
                <Row k="Net collected" v={formatINR(d.collections.net)} strong />
              </dl>
            </Card>
            <Card>
              <CardHeader icon={<Receipt />} title="Expenses by category" />
              {d.expenses.byCategory.length ? (
                <dl className="space-y-2 border-t border-line px-4 py-4 text-sm sm:px-5">
                  {d.expenses.byCategory.map((c) => <Row key={c.category} k={CATEGORY_LABEL[c.category] ?? c.category} v={formatINR(c.total)} />)}
                </dl>
              ) : <p className="border-t border-line px-5 py-4 text-sm text-ink-3">No expenses.</p>}
            </Card>
            <Card>
              <CardHeader icon={<Activity />} title="Activity" />
              <dl className="space-y-2 border-t border-line px-4 py-4 text-sm sm:px-5">
                <Row k="Bookings made" v={String(d.counts.bookings)} />
                <Row k="Check-ins" v={String(d.counts.checkins)} />
                <Row k="No-shows" v={String(d.revenue.cancellationCharges.no_show)} />
                <Row k={`Balances still owed (${d.outstanding.count} guests, all months)`} v={formatINR(d.outstanding.total)} />
              </dl>
            </Card>
          </div>
          <Card>
            <CardHeader icon={<CalendarDays />} title="Day by day" />
            <div className="overflow-x-auto border-t border-line">
              <table className="w-full text-sm">
                <thead className="bg-canvas text-left text-xs text-ink-3">
                  <tr><th className="px-4 py-2 font-medium">Day</th><th className="px-4 py-2 text-right font-medium">Collected</th><th className="px-4 py-2 text-right font-medium">Refunded</th><th className="px-4 py-2 text-right font-medium">Expenses</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.daily.filter((x) => x.day <= today).map((x) => (
                    <tr key={x.day}>
                      <td className="px-4 py-2">{formatDate(x.day, { weekday: "short", day: "numeric" })}</td>
                      <td className="tabular px-4 py-2 text-right">{x.collected ? formatINR(x.collected) : "—"}</td>
                      <td className="tabular px-4 py-2 text-right">{x.refunded ? formatINR(x.refunded) : "—"}</td>
                      <td className="tabular px-4 py-2 text-right">{x.expenses ? formatINR(x.expenses) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <ExportCard defaultFrom={monthStart} defaultTo={exportTo} />
        </>
      )}
    </div>
  );
}

function ExportCard({ defaultFrom, defaultTo }: { defaultFrom: string; defaultTo: string }) {
  const [type, setType] = useState("payments");
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  return (
    <Card className="no-print">
      <CardHeader icon={<FileSpreadsheet />} title="Export to spreadsheet" subtitle="CSV file. Amounts in rupees." />
      <div className="grid gap-3 border-t border-line px-4 py-4 sm:grid-cols-4 sm:items-end sm:px-5">
        <Field label="What" htmlFor="ex-t">
          <Select id="ex-t" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="payments">Payments</option>
            <option value="expenses">Expenses</option>
            <option value="bookings">Bookings</option>
          </Select>
        </Field>
        <Field label="From" htmlFor="ex-f"><Input id="ex-f" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To" htmlFor="ex-to"><Input id="ex-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <a
          href={`/api/reports/export?type=${type}&from=${from}&to=${to}`}
          className="inline-flex h-11 lg:h-9 items-center justify-center gap-2 rounded-md bg-brand-600 px-4 text-sm font-medium text-white shadow-sm hover:bg-brand-700"
        >
          <Download className="h-4 w-4" /> Download CSV
        </a>
      </div>
    </Card>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "border-t border-line pt-2 font-semibold" : ""}`}>
      <dt className={strong ? "" : "text-ink-3"}>{k}</dt>
      <dd className="tabular">{v}</dd>
    </div>
  );
}

export default function ReportsPage() {
  return (
    <Suspense>
      <ReportsInner />
    </Suspense>
  );
}
