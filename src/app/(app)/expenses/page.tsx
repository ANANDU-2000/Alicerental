"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, Receipt, Zap, Droplets, Sparkles, Wrench, Users, Package, CircleDollarSign, Search, Paperclip, Trash2, RotateCcw, Pencil, Tags, CalendarDays, IndianRupee, SlidersHorizontal } from "lucide-react";
import { Button, Card, CardHeader, PageHeader, Segmented, Field, Input, Select, Textarea, MoneyInput, Skeleton, ErrorNote, EmptyState, Badge, Dialog, Stat, useToast, cn } from "@/components/ui";
import { CachedNote } from "@/components/cached-note";
import { useCan, useUser } from "@/components/shell";
import { METHOD_LABEL } from "@/components/booking-bits";
import { api, ApiError, newRef, refreshAll, uploadFile, useApi, useOnline } from "@/lib/client/api";
import { saveDraft } from "@/lib/client/drafts";
import { formatINR, rupees, toPaise } from "@/lib/money";
import { addDays, formatDate, formatDateTime, todayIST } from "@/lib/time";
import { CATEGORY_LABEL } from "@/lib/labels";


interface Expense {
  id: number;
  created_by: number | null;
  title: string;
  category: string;
  amount_paise: number;
  spent_on: string;
  method: "cash" | "upi" | "bank" | "other";
  notes: string | null;
  receipt_file: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  delete_reason: string | null;
  created_by_name: string | null;
  created_by_staff: string | null;
  updated_by_name: string | null;
  deleted_by_name: string | null;
}
interface Data { from: string; to: string; items: Expense[]; byCategory: { category: string; total: number }[] | null; byDay: { day: string; total: number }[] | null; total: number | null; ownOnly?: boolean }

type Range = "today" | "week" | "month" | "custom";

function ExpensesInner() {
  const params = useSearchParams();
  const router = useRouter();
  const canCreate = useCan("expenses", "create");
  const online = useOnline();
  const today = todayIST();
  const full = useCan("reports", "view");
  const [range, setRange] = useState<Range>(full ? "month" : "today");
  const [custom, setCustom] = useState({ from: addDays(today, -30), to: today });
  const [category, setCategory] = useState("");
  const [method, setMethod] = useState("");
  const [deleted, setDeleted] = useState(false);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(false);
  const [qText, setQText] = useState("");
  const [editing, setEditing] = useState<Expense | "new" | null>(null);
  const [removing, setRemoving] = useState<Expense | null>(null);

  const { from, to } = useMemo(() => {
    if (range === "today") return { from: today, to: today };
    if (range === "week") return { from: addDays(today, -6), to: today };
    if (range === "month") return { from: `${today.slice(0, 8)}01`, to: today };
    return custom;
  }, [range, custom, today]);

  useEffect(() => {
    const t = setTimeout(() => setQText(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    if (params.get("new") === "1" && canCreate) {
      setEditing("new");
      router.replace("/expenses", { scroll: false });
    }
  }, [params, canCreate, router]);

  const q = useApi<Data>(to >= from ? `/api/expenses?from=${from}&to=${to}&category=${category}&method=${method}&deleted=${deleted ? 1 : 0}&q=${encodeURIComponent(qText)}` : null);
  const d = q.data;

  return (
    <div className="animate-rise">
      <PageHeader
        title="Expenses"
        subtitle={full ? "Money spent running the guest house. Deleted expenses are kept and can be restored." : "Add what you spend today. You can fix your own entries on the same day; the owner sees the totals."}
        actions={canCreate ? <Button onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add expense</Button> : null}
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-full overflow-x-auto sm:w-auto">
          <Segmented ariaLabel="Date range" className="min-w-full sm:min-w-0" value={range} onChange={setRange} options={[{ value: "today", label: "Today" }, { value: "week", label: "7 days" }, { value: "month", label: "This month" }, { value: "custom", label: "Custom" }]} />
        </div>
        {range === "custom" ? (
          <div className="flex gap-2">
            <Field label="From" htmlFor="ef"><Input id="ef" type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></Field>
            <Field label="To" htmlFor="et"><Input id="et" type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></Field>
          </div>
        ) : null}
        <div className={cn("grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto", !filters && "max-sm:hidden")}>
          <Select aria-label="Category" className="sm:w-44" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select aria-label="Paid by" className="sm:w-40" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="">All methods</option>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="bank">Bank</option>
            <option value="other">Other</option>
          </Select>
        </div>
        <div className="flex w-full gap-2 sm:w-52">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
            <Input aria-label="Search expenses" placeholder="Search" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Button variant="secondary" size="icon" className="sm:hidden" aria-expanded={filters} aria-label="Category and payment filters" onClick={() => setFilters((f) => !f)}><SlidersHorizontal className="h-4 w-4" /></Button>
        </div>
        <label className={cn("flex h-11 items-center gap-2 text-sm text-ink-2 lg:h-9", !filters && "max-sm:hidden")}>
          <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={deleted} onChange={(e) => setDeleted(e.target.checked)} /> Show deleted
        </label>
      </div>

      <CachedNote show={q.fromCache} at={q.cachedAt} updating={q.updating} />
      {q.error && !d ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      {!d ? (
        q.error ? null : <Skeleton className="h-64 rounded-lg" />
      ) : (
        <div className="grid items-start gap-4 *:min-w-0 lg:grid-cols-5">
          <div className={d.total === null ? "space-y-5 lg:col-span-5 lg:max-w-3xl" : "space-y-5 lg:col-span-3"}>
            {/* Phones see the total before the list; the side column with it comes after the list there */}
            {d.total !== null ? <div className="lg:hidden"><Stat icon={<IndianRupee />} label={deleted ? "Deleted total" : "Total spent"} value={formatINR(d.total)} sub={`${d.items.length} expense${d.items.length === 1 ? "" : "s"}`} /></div> : null}
            <Card>
              <CardHeader icon={<Receipt />} title={deleted ? "Deleted expenses" : d.ownOnly ? "Expenses you added" : "Expenses"} subtitle={from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`} />
              {d.items.length ? (
                <ul className="divide-y divide-line border-t border-line">
                  {d.items.map((e) => (
                    <ExpenseItem key={e.id} e={e} onEdit={() => setEditing(e)} onRemove={() => setRemoving(e)} />
                  ))}
                </ul>
              ) : (
                <EmptyState icon={<Receipt className="h-5 w-5" />} title={deleted ? "No deleted expenses" : "No expenses in this period"} />
              )}
            </Card>
          </div>
          {d.total === null ? null : <div className="space-y-5 lg:col-span-2">
            <div className="hidden lg:block"><Stat icon={<IndianRupee />} label={deleted ? "Deleted total" : "Total spent"} value={formatINR(d.total!)} sub={`${d.items.length} expense${d.items.length === 1 ? "" : "s"}`} /></div>
            <Card>
              <CardHeader icon={<Tags />} title="By category" />
              {d.byCategory!.length ? (
                <ul className="space-y-3 border-t border-line px-4 py-4 text-sm sm:px-5">
                  {d.byCategory!.map((c) => {
                    const max = Math.max(...d.byCategory!.map((x) => x.total), 1);
                    return (
                      <li key={c.category}>
                        <div className="flex justify-between gap-3">
                          <span className="text-ink-2">{CATEGORY_LABEL[c.category] ?? c.category}</span>
                          <span className="tabular font-medium">{formatINR(c.total)}</span>
                        </div>
                        <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-sunken">
                          <div className="h-full rounded-full bg-brand-500/70" style={{ width: `${(c.total / max) * 100}%` }} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="border-t border-line px-5 py-4 text-sm text-ink-3">Nothing yet.</p>}
            </Card>
            {d.byDay!.length > 1 ? (
              <Card>
                <CardHeader icon={<CalendarDays />} title="By day" />
                <ul className="max-h-72 space-y-2 overflow-y-auto border-t border-line px-4 py-4 text-sm sm:px-5">
                  {d.byDay!.map((x) => (
                    <li key={x.day} className="flex justify-between gap-3">
                      <span className="text-ink-2">{formatDate(x.day, { weekday: "short", day: "numeric", month: "short" })}</span>
                      <span className="tabular font-medium">{formatINR(x.total)}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
          </div>}
        </div>
      )}
      {editing ? <ExpenseDialog e={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      {removing ? <RemoveDialog e={removing} onClose={() => setRemoving(null)} /> : null}
    </div>
  );
}

const CATEGORY_ICON: Record<string, typeof Zap> = { electricity: Zap, water: Droplets, cleaning: Sparkles, maintenance: Wrench, staff: Users, supplies: Package, other: CircleDollarSign };

function CategoryIcon({ category }: { category: string }) {
  const Icon = CATEGORY_ICON[category] ?? CircleDollarSign;
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-sunken text-ink-2" aria-hidden>
      <Icon className="h-[18px] w-[18px]" />
    </span>
  );
}

function ExpenseItem({ e, onEdit, onRemove }: { e: Expense; onEdit: () => void; onRemove: () => void }) {
  const me = useUser();
  const full = useCan("reports", "view");
  // Staff fix only their own expense, on the day they added it; the server checks the same rule.
  const ownToday = !!me && e.created_by === me.id && e.spent_on === todayIST() && todayIST(new Date(e.created_at)) === todayIST();
  const canEdit = (useCan("expenses", "edit") && full) || (!full && ownToday);
  const canDelete = useCan("expenses", "delete");
  return (
    <li className={`flex items-center gap-3 px-4 py-2.5 sm:px-5 ${e.deleted_at ? "opacity-70" : ""}`}>
      <CategoryIcon category={e.category} />
      <div className="min-w-0 flex-1 text-sm">
        <p className="truncate font-semibold text-ink">{e.title} {e.deleted_at ? <Badge tone="bad" className="ml-1">Deleted</Badge> : null}</p>
        <p className="truncate text-meta text-ink-3">
          {formatDate(e.spent_on, { day: "numeric", month: "short" })} · {CATEGORY_LABEL[e.category]} · {METHOD_LABEL[e.method]} · {e.created_by_name ?? "—"}{e.created_by_staff ? ` (${e.created_by_staff})` : ""}
          {e.updated_by_name && e.updated_at !== e.created_at ? ` · edited by ${e.updated_by_name}` : ""}
          {e.notes ? ` · ${e.notes}` : ""}
        </p>
        {e.deleted_at ? <p className="text-xs text-bad-700">Deleted {formatDateTime(e.deleted_at)}{e.deleted_by_name ? ` by ${e.deleted_by_name}` : ""}{e.delete_reason ? ` · ${e.delete_reason}` : ""}</p> : null}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5 sm:flex-row sm:items-center sm:gap-2">
        <span className="tabular font-semibold sm:order-2 sm:w-24 sm:text-right">{formatINR(e.amount_paise)}</span>
        <span className="-mr-2 flex items-center gap-0.5 sm:mr-0">
          {e.receipt_file ? (
            <a href={`/api/files/${e.receipt_file}`} target="_blank" rel="noopener" className="flex h-10 w-10 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-sand-100 lg:h-8 lg:w-8 hover:text-ink" aria-label="Open receipt" title="Receipt"><Paperclip className="h-4 w-4" /></a>
          ) : null}
          {!e.deleted_at && canEdit ? <button onClick={onEdit} className="flex h-10 w-10 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-sand-100 lg:h-8 lg:w-8 hover:text-ink" aria-label={`Edit ${e.title}`}><Pencil className="h-4 w-4" /></button> : null}
          {!e.deleted_at && canDelete ? <button onClick={onRemove} className="flex h-10 w-10 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-sand-100 lg:h-8 lg:w-8 hover:text-bad-700" aria-label={`Delete ${e.title}`}><Trash2 className="h-4 w-4" /></button> : null}
          {e.deleted_at && canEdit ? <button onClick={onRemove} className="inline-flex h-10 items-center gap-1 rounded-md px-2 text-xs font-medium text-brand-700 hover:bg-brand-50 lg:h-8" aria-label={`Restore ${e.title}`}><RotateCcw className="h-3.5 w-3.5" /> Restore</button> : null}
        </span>
      </div>
    </li>
  );
}

function ExpenseDialog({ e, onClose }: { e: Expense | null; onClose: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(e?.title ?? "");
  const [category, setCategory] = useState(e?.category ?? "supplies");
  const [amount, setAmount] = useState(e ? rupees(e.amount_paise) : "");
  const [spentOn, setSpentOn] = useState(e?.spent_on ?? todayIST());
  const [method, setMethod] = useState<Expense["method"]>(e?.method ?? "cash");
  const [notes, setNotes] = useState(e?.notes ?? "");
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [receipt, setReceipt] = useState<string | null>(e?.receipt_file ?? null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ref] = useState(newRef);
  const fileRef = useRef<HTMLInputElement>(null);
  const online = useOnline();
  const offlineNew = !e && !online;

  const upload = async (f: File | undefined) => {
    if (!f) return;
    setUploading(true);
    setError(null);
    try {
      setReceipt(await uploadFile("expense_receipt", f));
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const save = async () => {
    const paise = toPaise(amount);
    // Problems show under the field they belong to, and the first one gets the focus.
    const fe: Record<string, string> = {};
    if (!title.trim()) fe.title = "Enter what the expense was for";
    if (!paise || paise <= 0) fe.amount = "Enter the amount";
    if (spentOn > todayIST()) fe.date = "The date can't be in the future";
    setFieldErr(fe);
    const first = Object.keys(fe)[0];
    if (first || !paise) return document.getElementById({ title: "ex-title", amount: "ex-amt", date: "ex-date" }[first ?? "amount"]!)?.focus();
    setBusy(true);
    setError(null);
    const body = { title: title.trim(), category, amountPaise: paise, spentOn, method, notes: notes.trim() || null, receiptFile: receipt };
    const keepAsDraft = async () => {
      const { receiptFile: _r, ...payload } = body;
      await saveDraft({ id: ref, kind: "expense", savedAt: Date.now(), status: "pending", payload });
      toast("Saved on this device. It is added when you're back online.", "info");
      onClose();
    };
    if (offlineNew) return keepAsDraft();
    try {
      if (e) await api(`/api/expenses/${e.id}`, { method: "PATCH", body: { ...body, version: e.version } });
      else await api("/api/expenses", { method: "POST", body: { ...body, clientRef: ref } });
      toast(e ? "Expense updated" : `Expense of ${formatINR(paise)} added`);
      refreshAll();
      onClose();
    } catch (err) {
      if (!e && (err as ApiError).status === 0) return keepAsDraft();
      setError((err as ApiError).message);
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={e ? "Edit expense" : "Add expense"}
      description={e ? "Changes are kept in the history." : "Money spent on the guest house, like bills or supplies."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy} disabled={uploading || (!!e && !online)}>{e ? "Save changes" : offlineNew ? "Save on this device" : "Add expense"}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {offlineNew ? <p className="rounded-md bg-warn-50 px-3 py-2 text-sm text-warn-700">You&apos;re offline. This expense is kept on this device and added when you&apos;re back online. Attach a receipt after it syncs.</p> : null}
        {e && !online ? <p className="rounded-md bg-warn-50 px-3 py-2 text-sm text-warn-700">You&apos;re offline. Changes to a saved expense need a connection.</p> : null}
        <Field label="What for" htmlFor="ex-title" required error={fieldErr.title}>
          <Input id="ex-title" value={title} onChange={(x) => setTitle(x.target.value)} maxLength={120} placeholder="Electricity bill, cleaning supplies…" autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" htmlFor="ex-amt" required error={fieldErr.amount}><MoneyInput id="ex-amt" value={amount} onChange={setAmount} /></Field>
          <Field label="Date" htmlFor="ex-date" required error={fieldErr.date}><Input id="ex-date" type="date" max={todayIST()} value={spentOn} onChange={(x) => setSpentOn(x.target.value)} /></Field>
        </div>
        <Field label="Category" htmlFor="ex-cat">
          <Select id="ex-cat" value={category} onChange={(x) => setCategory(x.target.value)}>
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Paid by">
          <Segmented ariaLabel="Paid by" className="w-full" value={method} onChange={setMethod} options={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }, { value: "other", label: "Other" }]} />
        </Field>
        <Field label="Notes" htmlFor="ex-notes"><Textarea id="ex-notes" rows={2} value={notes} onChange={(x) => setNotes(x.target.value)} maxLength={500} placeholder="Optional" /></Field>
        <div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={(x) => upload(x.target.files?.[0])} />
          {receipt ? (
            <div className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-2 text-sm">
              <a href={`/api/files/${receipt}`} target="_blank" rel="noopener" className="inline-flex items-center gap-2 font-medium text-brand-700"><Paperclip className="h-4 w-4" /> Receipt attached</a>
              <button type="button" className="text-ink-3 hover:text-bad-700" onClick={() => setReceipt(null)}>Remove</button>
            </div>
          ) : (
            <Button variant="secondary" className="w-full" onClick={() => fileRef.current?.click()} loading={uploading} disabled={!online}><Paperclip className="h-4 w-4" /> Attach receipt photo or PDF</Button>
          )}
          <p className="mt-1 text-xs text-ink-3">Optional. Up to 2 MB.</p>
        </div>
      </div>
    </Dialog>
  );
}

function RemoveDialog({ e, onClose }: { e: Expense; onClose: () => void }) {
  const toast = useToast();
  const restore = !!e.deleted_at;
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!restore && reason.trim().length < 3) return setError("Give a reason for deleting this expense");
    setBusy(true);
    try {
      await api(`/api/expenses/${e.id}/delete`, { method: "POST", body: { version: e.version, restore, reason: reason.trim() || null } });
      toast(restore ? "Expense restored" : "Expense deleted. It can be restored from Show deleted.");
      refreshAll();
      onClose();
    } catch (err) {
      setError((err as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={restore ? `Restore "${e.title}"?` : `Delete "${e.title}"?`}
      description={restore ? `${formatINR(e.amount_paise)} goes back into the totals.` : `${formatINR(e.amount_paise)} is taken out of the totals. The record is kept and can be restored.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant={restore ? "primary" : "danger"} onClick={go} loading={busy}>{restore ? "Restore" : "Delete"}</Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {!restore ? (
          <Field label="Reason" htmlFor="del-r" required>
            <Input id="del-r" value={reason} onChange={(x) => setReason(x.target.value)} maxLength={200} autoFocus />
          </Field>
        ) : null}
      </div>
    </Dialog>
  );
}

export default function ExpensesPage() {
  return (
    <Suspense>
      <ExpensesInner />
    </Suspense>
  );
}
