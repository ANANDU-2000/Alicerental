"use client";

import { forgetSavedScreens } from "@/components/service-worker";
import { DesktopPanel } from "@/components/desktop-panel";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, LogOut, Users, BarChart3, QrCode, RotateCcw, ChevronRight, Clock, BedDouble, Building2, FlaskConical, DatabaseBackup, UserRound } from "lucide-react";
import { Card, CardHeader, Button, Field, Input, Textarea, Segmented, Checkbox, ErrorNote, Skeleton, PageHeader, MoneyInput, useToast } from "@/components/ui";
import { useCan, useDemo, useUser } from "@/components/shell";
import { api, useApi, refreshAll, ApiError, uploadFile } from "@/lib/client/api";
import { idb } from "@/lib/client/idb";
import { rupees, toPaise } from "@/lib/money";
import type { Settings } from "@/lib/settings";

export default function SettingsPage() {
  const user = useUser();
  const demo = useDemo();
  const s = useApi<Settings>("/api/settings");
  const canSettings = useCan("settings", "edit");
  const canPricing = useCan("pricing", "edit");
  const canStaff = useCan("staff", "view");
  const canReports = useCan("reports", "view");
  const canClosing = useCan("closing", "view");
  const isOwner = user?.role === "owner";

  return (
    <div className="animate-rise">
      <PageHeader title={canSettings ? "Business settings" : "My account"} subtitle={canSettings ? "Business settings, staff, reports and your account." : "Your login and the guest house's stay rules."} />
      {isOwner ? <DatabaseUpdate /> : null}
      {canStaff || canReports || canClosing ? (
        <div className="mb-5 grid gap-3 sm:grid-cols-2">
          {canStaff ? <HubLink href="/staff" icon={<Users className="h-5 w-5" />} title="Staff" sub="Accounts, Staff IDs and permissions" /> : null}
          {canReports || canClosing ? <HubLink href="/reports" icon={<BarChart3 className="h-5 w-5" />} title="Reports" sub="Daily closing, monthly report, exports" /> : null}
        </div>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-2">
        {s.error && !s.data ? <ErrorNote onRetry={s.reload}>{s.error}</ErrorNote> : null}
        {!s.data ? (
          <Skeleton className="h-64 rounded-lg" />
        ) : (
          <>
            {canSettings ? <StayRules initial={s.data.stay} /> : <ReadOnlyStay s={s.data} />}
            {canPricing ? <Pricing initial={s.data.pricing} /> : null}
            {canSettings ? <Property initial={s.data.property} /> : null}
            {canSettings ? <UpiSettings initial={s.data.payments} /> : null}
          </>
        )}
        <DesktopPanel isOwner={isOwner} />
        {isOwner ? <Backup /> : null}
        {isOwner && demo ? <DemoReset /> : null}
        {isOwner && !demo ? <EraseAll /> : null}
        <Account />
      </div>
    </div>
  );
}

function HubLink({ href, icon, title, sub }: { href: string; icon: React.ReactNode; title: string; sub: string }) {
  return (
    <Link href={href} className="flex min-w-0 items-center gap-3 rounded-lg border border-line bg-surface p-4 shadow-card hover:bg-canvas">
      <span className="flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        <span className="block truncate text-sm text-ink-3">{sub}</span>
      </span>
      <ChevronRight className="h-4 w-4 text-ink-3" />
    </Link>
  );
}

function ReadOnlyStay({ s }: { s: Settings }) {
  return (
    <Card className="p-5 text-sm">
      <p className="font-medium">Stay rules</p>
      <p className="mt-1 text-ink-3">
        Billing {s.stay.billingMode === "nights" ? "per night" : "per 24 hours"} · check-in from {s.stay.checkInTime} · check-out by {s.stay.checkOutTime}.
        Room price covers {s.pricing.baseOccupancy} guests. Only the owner can change settings and prices.
      </p>
    </Card>
  );
}

function useSaver() {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (body: Partial<Settings>, msg: string) => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/settings", { method: "PUT", body });
      toast(msg);
      refreshAll();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, save, setError };
}

function StayRules({ initial }: { initial: Settings["stay"] }) {
  const [f, setF] = useState(initial);
  const { error, busy, save } = useSaver();
  return (
    <Card>
      <CardHeader icon={<Clock />} title="Stay rules" subtitle="New bookings use these. Existing bookings keep the rules they were made with." />
      <div className="space-y-4 border-t border-line px-4 py-4 sm:px-5">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Field label="How a stay is charged" hint={f.billingMode === "nights" ? "Each calendar night is one charge, whatever the check-in time." : "Each 24 hours from check-in is one charge, after the grace minutes."}>
          <Segmented ariaLabel="Billing" className="w-full" value={f.billingMode} onChange={(billingMode) => setF({ ...f, billingMode })} options={[{ value: "nights", label: "Per night" }, { value: "hours24", label: "Per 24 hours" }]} />
        </Field>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="Check-in from" htmlFor="st-in"><Input id="st-in" type="time" value={f.checkInTime} onChange={(e) => setF({ ...f, checkInTime: e.target.value })} /></Field>
          <Field label="Check-out by" htmlFor="st-out"><Input id="st-out" type="time" value={f.checkOutTime} onChange={(e) => setF({ ...f, checkOutTime: e.target.value })} /></Field>
          <Field label="Grace (min)" htmlFor="st-g"><Input id="st-g" type="number" inputMode="numeric" min={0} max={240} value={f.graceMinutes} onChange={(e) => setF({ ...f, graceMinutes: Number(e.target.value) || 0 })} /></Field>
        </div>
        <Checkbox id="st-ok" checked={f.billingModeConfirmed} onChange={(v) => setF({ ...f, billingModeConfirmed: v })} label="I confirm this billing rule is correct for Alico Haven" description="Until this is ticked, booking screens show that the rule is waiting for confirmation." />
        <Checkbox id="st-fl" checked={f.floorsConfirmed} onChange={(v) => setF({ ...f, floorsConfirmed: v })} label="The floor of each room on the Rooms page is correct" />
        <div className="flex justify-end"><Button onClick={() => save({ stay: f }, "Stay rules saved")} loading={busy}>Save</Button></div>
      </div>
    </Card>
  );
}

function Pricing({ initial }: { initial: Settings["pricing"] }) {
  const [base, setBase] = useState(String(initial.baseOccupancy));
  const [bed, setBed] = useState(initial.extraBedPaise ? rupees(initial.extraBedPaise) : "");
  const [guest, setGuest] = useState(initial.extraGuestPaise ? rupees(initial.extraGuestPaise) : "");
  const [confirmed, setConfirmed] = useState(initial.confirmed);
  const { error, busy, save, setError } = useSaver();
  const go = () => {
    const b = toPaise(bed || "0");
    const g = toPaise(guest || "0");
    const n = Number(base);
    if (b === null || g === null || !(n >= 1 && n <= 6)) return setError("Check the values");
    save({ pricing: { baseOccupancy: n, extraBedPaise: b, extraGuestPaise: g, confirmed } }, "Charges saved");
  };
  return (
    <Card>
      <CardHeader icon={<BedDouble />} title="Guest and extra bed charges" subtitle="Room prices are set on each room. These apply to new bookings." />
      <div className="space-y-4 border-t border-line px-4 py-4 sm:px-5">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Guests in room price" htmlFor="pr-b"><Input id="pr-b" type="number" inputMode="numeric" min={1} max={6} value={base} onChange={(e) => setBase(e.target.value)} /></Field>
          <Field label="Extra bed per night" htmlFor="pr-bed"><MoneyInput id="pr-bed" value={bed} onChange={setBed} placeholder="0" /></Field>
          <Field label="Extra adult, no bed" htmlFor="pr-g" hint="Per night"><MoneyInput id="pr-g" value={guest} onChange={setGuest} placeholder="0" /></Field>
        </div>
        <p className="text-xs text-ink-3">Children are not charged unless you add an extra bed. Leave a charge at 0 if you don&apos;t charge it.</p>
        <Checkbox id="pr-ok" checked={confirmed} onChange={setConfirmed} label="I confirm these charges are correct" />
        <div className="flex justify-end"><Button onClick={go} loading={busy}>Save</Button></div>
      </div>
    </Card>
  );
}

function Property({ initial }: { initial: Settings["property"] }) {
  const [f, setF] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { error, busy, save, setError } = useSaver();
  const set = (k: keyof Settings["property"]) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const id = await uploadFile("logo", file);
      setF((x) => ({ ...x, logoFileId: id }));
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  return (
    <Card>
      <CardHeader icon={<Building2 />} title="Business details" subtitle="Printed at the top of every bill, receipt and invoice. Only filled-in lines are printed." />
      <div className="space-y-4 border-t border-line px-4 py-4 sm:px-5">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        <div className="flex flex-wrap items-center gap-3">
          {f.logoFileId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/files/${f.logoFileId}`} alt="Logo" className="h-16 w-28 rounded-md border border-line bg-white object-contain p-1" />
          ) : (
            <span className="flex h-16 w-28 items-center justify-center rounded-md border border-dashed border-line-2 text-xs text-ink-3">No logo</span>
          )}
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()} loading={uploading}>{f.logoFileId ? "Change logo" : "Upload logo"}</Button>
            {f.logoFileId ? <Button variant="ghost" size="sm" onClick={() => setF({ ...f, logoFileId: null })}>Remove</Button> : null}
          </div>
          <p className="w-full text-xs text-ink-3">PNG or JPEG, up to 2 MB. A simple dark logo prints best on thermal paper.</p>
        </div>
        <Field label="Business name" htmlFor="pp-n" required><Input id="pp-n" value={f.name} onChange={set("name")} maxLength={80} /></Field>
        <Field label="Full address" htmlFor="pp-a" hint="One line each: building, street, town, district and PIN."><Textarea id="pp-a" rows={3} value={f.address} onChange={set("address")} maxLength={300} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Phone" htmlFor="pp-p"><Input id="pp-p" type="tel" value={f.phone} onChange={set("phone")} maxLength={40} /></Field>
          <Field label="WhatsApp" htmlFor="pp-w"><Input id="pp-w" type="tel" value={f.whatsapp} onChange={set("whatsapp")} maxLength={20} /></Field>
          <Field label="Email" htmlFor="pp-e"><Input id="pp-e" type="email" value={f.email} onChange={set("email")} maxLength={80} /></Field>
          <Field label="GSTIN" htmlFor="pp-g" hint="Only if registered. No tax is added to bills."><Input id="pp-g" value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={20} /></Field>
        </div>
        <Field label="Thank-you line" htmlFor="pp-f" hint="Printed at the bottom of bills and invoices."><Input id="pp-f" value={f.billFooter} onChange={set("billFooter")} maxLength={200} placeholder="Thank you for staying with us!" /></Field>
        <div className="flex justify-end"><Button onClick={() => save({ property: f }, "Business details saved")} loading={busy}>Save</Button></div>
      </div>
    </Card>
  );
}

function UpiSettings({ initial }: { initial: Settings["payments"] }) {
  const [f, setF] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { error, busy, save, setError } = useSaver();
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const id = await uploadFile("upi_qr", file);
      setF((x) => ({ ...x, qrFileId: id }));
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  return (
    <Card>
      <CardHeader icon={<QrCode />} title="UPI" subtitle="Staff show this QR to guests. Showing it never marks a payment as received." />
      <div className="space-y-4 border-t border-line px-4 py-4 sm:px-5">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="UPI ID" htmlFor="upi-id"><Input id="upi-id" value={f.upiId} onChange={(e) => setF({ ...f, upiId: e.target.value.trim() })} maxLength={80} placeholder="name@bank" /></Field>
          <Field label="Name shown" htmlFor="upi-n"><Input id="upi-n" value={f.upiName} onChange={(e) => setF({ ...f, upiName: e.target.value })} maxLength={80} /></Field>
        </div>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        <div className="flex flex-wrap items-center gap-3">
          {f.qrFileId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/files/${f.qrFileId}`} alt="UPI QR" className="h-28 w-28 rounded-md border border-line bg-white object-contain p-1" />
          ) : (
            <span className="flex h-28 w-28 items-center justify-center rounded-md border border-dashed border-line-2 text-ink-3"><QrCode className="h-8 w-8" /></span>
          )}
          <div className="flex flex-col gap-2">
            <Button variant="secondary" onClick={() => fileRef.current?.click()} loading={uploading}>{f.qrFileId ? "Replace QR image" : "Upload QR image"}</Button>
            {f.qrFileId ? <Button variant="ghost" onClick={() => setF({ ...f, qrFileId: null })}>Remove</Button> : null}
          </div>
        </div>
        <p className="text-xs text-ink-3">Use the QR image from your bank or UPI app. JPEG, PNG or WebP, up to 2 MB.</p>
        <div className="flex justify-end"><Button onClick={() => save({ payments: f }, "UPI details saved")} loading={busy} disabled={uploading}>Save</Button></div>
      </div>
    </Card>
  );
}

function DemoReset() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await api("/api/demo/reset", { method: "POST" });
      await idb.clear("cache");
      toast("Demo data reset");
      refreshAll();
      setSure(false);
    } catch (e) {
      toast((e as ApiError).message, "bad");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader icon={<FlaskConical />} title="Demo data" subtitle="This is the practice copy. Resetting never touches the real guest house." />
      <div className="space-y-3 border-t border-line px-4 py-4 text-sm sm:px-5">
        <Checkbox id="demo-sure" checked={sure} onChange={setSure} label="Replace all demo bookings, payments and expenses with fresh sample data" />
        <Button variant="secondary" onClick={go} loading={busy} disabled={!sure}><RotateCcw className="h-4 w-4" /> Reset demo</Button>
      </div>
    </Card>
  );
}

function Backup() {
  return (
    <Card>
      <CardHeader icon={<DatabaseBackup />} title="Backups" />
      <div className="space-y-3 border-t border-line px-4 py-4 text-sm sm:px-5">
        <p className="text-ink-2">The database host keeps its own restore history. For a copy you hold yourself, download a backup file regularly, for example every week, and keep it somewhere safe.</p>
        <p className="text-ink-3">The file includes guest names and phone numbers, so store it privately.</p>
        <a href="/api/backup" className="inline-flex h-11 lg:h-9 items-center gap-2 rounded-md border border-line-2 bg-surface px-4 font-medium shadow-sm hover:bg-canvas">
          <Download className="h-4 w-4" /> Download backup
        </a>
      </div>
    </Card>
  );
}

function Account() {
  const user = useUser();
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState({ current: "", next: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [installable, setInstallable] = useState<Event | null>(null);

  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setInstallable(e); };
    window.addEventListener("beforeinstallprompt", h);
    return () => window.removeEventListener("beforeinstallprompt", h);
  }, []);

  const change = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/password", { method: "POST", body: f });
      toast("Password changed");
      setF({ current: "", next: "" });
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    // Drafts are sent under the signed-in person's name, so they must sync before someone else signs in.
    const drafts = await idb.all("drafts");
    if (drafts.length) {
      toast(`${drafts.length} draft${drafts.length === 1 ? " hasn't" : "s haven't"} synced yet. Go online and sync before signing out.`, "bad");
      return;
    }
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    await idb.clear("cache"); // saved guest data should not stay on a shared device
    forgetSavedScreens();
    try { localStorage.removeItem("ah:lastSync"); } catch {}
    router.replace("/login");
  };

  return (
    <Card>
      <CardHeader icon={<UserRound />} title="Your account" subtitle={user ? `${user.name} · ${user.username} · ${user.role === "owner" ? "Owner" : "Staff"}` : undefined} />
      <div className="space-y-4 border-t border-line px-4 py-4 sm:px-5">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Current password" htmlFor="cp"><Input id="cp" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
          <Field label="New password" htmlFor="np" hint="At least 8 characters"><Input id="np" type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
        </div>
        <div className="flex flex-wrap justify-between gap-2">
          <div className="flex gap-2">
            <Button variant="secondary" onClick={signOut}><LogOut className="h-4 w-4" /> Sign out</Button>
            {installable ? <Button variant="subtle" onClick={() => (installable as unknown as { prompt: () => void }).prompt()}>Install app</Button> : null}
          </div>
          <Button onClick={change} loading={busy} disabled={!f.current || f.next.length < 8}>Change password</Button>
        </div>
      </div>
    </Card>
  );
}

/** Shown to the owner when a new version needs a small database update (new columns only). */
function DatabaseUpdate() {
  const q = useApi<{ pending: string[] }>("/api/admin/update");
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!q.data?.pending.length) return null;
  const apply = async () => {
    setBusy(true);
    try {
      const r = await api<{ applied: string[] }>("/api/admin/update", { method: "POST" });
      toast(r.applied.length ? "Database updated. Everything is ready." : "Nothing to update");
      q.reload();
      refreshAll();
    } catch (e) {
      toast((e as ApiError).message, "bad");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="mb-5 border-warn-200 bg-warn-50">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <p className="text-body font-semibold text-ink">A database update is ready</p>
          <p className="text-meta text-ink-2">This version adds guest ID photos. The update only adds new fields; nothing is removed. Download a backup first.</p>
        </div>
        <div className="flex gap-2">
          <a href="/api/backup" className="inline-flex h-9 items-center rounded-md border border-line-2 bg-surface px-3 text-button text-ink hover:bg-raised">Download backup</a>
          <Button onClick={apply} loading={busy}>Apply update</Button>
        </div>
      </div>
    </Card>
  );
}

function EraseAll() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/admin/erase", { method: "POST", body: { confirm: text } });
      await idb.clear("drafts");
      forgetSavedScreens();
      window.location.href = "/setup";
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <Card className="border-bad-200">
      <CardHeader title="Erase everything and start fresh" />
      <div className="space-y-3 px-5 pb-5 text-sm">
        <p className="text-ink-2">Removes every account (yours too), room, price, booking, payment, expense, photo and history entry. The app then opens on first-time setup. This cannot be undone, so download a backup first if you might need any of it.</p>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Field label="Type ERASE EVERYTHING to confirm" htmlFor="erase-confirm">
          <Input id="erase-confirm" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        </Field>
        <Button variant="danger" onClick={go} loading={busy} disabled={text !== "ERASE EVERYTHING"}>Erase everything</Button>
      </div>
    </Card>
  );
}
