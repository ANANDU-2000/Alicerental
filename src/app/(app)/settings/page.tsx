"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, LogOut, UserPlus } from "lucide-react";
import { Card, CardHeader, Button, Field, Input, Textarea, Segmented, Checkbox, ErrorNote, Notice, Badge, Dialog, Select, Skeleton, PageHeader, useToast } from "@/components/ui";
import { useUser } from "@/components/shell";
import { api, useApi, refreshAll, ApiError } from "@/lib/client/api";
import { idb } from "@/lib/client/idb";
import type { Settings } from "@/lib/settings";

export default function SettingsPage() {
  const user = useUser();
  const s = useApi<Settings>("/api/settings");
  const isOwner = user?.role === "owner";

  return (
    <div className="animate-fade-in">
      <PageHeader title="Settings" subtitle={isOwner ? "Property, stay rules, staff and backups" : "Your account"} />
      <div className="grid gap-5 lg:grid-cols-2">
        {s.error && !s.data ? <ErrorNote onRetry={s.reload}>{s.error}</ErrorNote> : null}
        {isOwner ? (
          s.data ? (
            <>
              <StayRules initial={s.data.stay} />
              <Property initial={s.data.property} />
              <Staff />
              <Backup />
            </>
          ) : (
            <Skeleton className="h-64 rounded-[14px]" />
          )
        ) : s.data ? (
          <Card className="p-5 text-sm">
            <p className="font-medium">Stay rules</p>
            <p className="mt-1 text-ink-3">Billing {s.data.stay.billingMode === "nights" ? "per night" : "per 24 hours"} · check-in {s.data.stay.checkInTime} · check-out {s.data.stay.checkOutTime}. Only the owner can change settings and room prices.</p>
          </Card>
        ) : null}
        <Account />
      </div>
    </div>
  );
}

function StayRules({ initial }: { initial: Settings["stay"] }) {
  const toast = useToast();
  const [f, setF] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/settings", { method: "PUT", body: { stay: { ...f, graceMinutes: Number(f.graceMinutes) } } });
      toast("Stay rules saved");
      refreshAll();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="lg:col-span-2">
      <CardHeader title="Stay rules and billing" subtitle="Applies to new bookings. Existing bookings keep the rule they were made with." />
      <div className="space-y-4 border-t border-line px-4 py-4 sm:px-5">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {!initial.billingModeConfirmed ? (
          <Notice tone="warn">Owner decision needed: choose how a stay is charged, then tick the confirmation. Until then, bills use the setting below as a default.</Notice>
        ) : null}
        <Field label="How is a stay charged?">
          <Segmented ariaLabel="Billing mode" className="w-full sm:w-auto" value={f.billingMode} onChange={(billingMode) => setF({ ...f, billingMode })} options={[{ value: "nights", label: "Per night (calendar days)" }, { value: "hours24", label: "Per 24 hours" }]} />
        </Field>
        <p className="text-sm text-ink-3">
          {f.billingMode === "nights"
            ? "Example: in on the 10th, out on the 12th is 2 nights, whatever the arrival time."
            : `Example: in at 3 PM on the 10th, out by 3 PM on the 11th is 1 day. Each further 24 hours started, after a ${f.graceMinutes}-minute grace, counts as another day.`}
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="Check-in time" htmlFor="cit"><Input id="cit" type="time" value={f.checkInTime} onChange={(e) => setF({ ...f, checkInTime: e.target.value })} /></Field>
          <Field label="Check-out time" htmlFor="cot"><Input id="cot" type="time" value={f.checkOutTime} onChange={(e) => setF({ ...f, checkOutTime: e.target.value })} /></Field>
          <Field label="Grace (minutes)" htmlFor="gr" hint="Only for 24-hour billing">
            <Input id="gr" type="number" min={0} max={240} value={f.graceMinutes} onChange={(e) => setF({ ...f, graceMinutes: Number(e.target.value) })} />
          </Field>
        </div>
        <Checkbox id="bmc" checked={f.billingModeConfirmed} onChange={(billingModeConfirmed) => setF({ ...f, billingModeConfirmed })} label="I confirm this is how Alico Haven charges guests" />
        <div className="flex justify-end"><Button onClick={save} loading={busy}>Save stay rules</Button></div>
      </div>
    </Card>
  );
}

function Property({ initial }: { initial: Settings["property"] }) {
  const toast = useToast();
  const [f, setF] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/settings", { method: "PUT", body: { property: f } });
      toast("Property details saved");
      refreshAll();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader title="Property details" subtitle="Printed on every bill" />
      <div className="space-y-4 border-t border-line px-4 py-4 sm:px-5">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Field label="Name" htmlFor="pn" required><Input id="pn" value={f.name} onChange={set("name")} maxLength={80} /></Field>
        <Field label="Address" htmlFor="pa"><Textarea id="pa" rows={2} value={f.address} onChange={set("address")} maxLength={200} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Phone" htmlFor="pp"><Input id="pp" type="tel" value={f.phone} onChange={set("phone")} maxLength={40} /></Field>
          <Field label="Email" htmlFor="pe"><Input id="pe" type="email" value={f.email} onChange={set("email")} maxLength={80} /></Field>
        </div>
        <Field label="GSTIN" htmlFor="pg" hint="Leave empty if not registered. Bills show no tax lines."><Input id="pg" value={f.gstin} onChange={set("gstin")} maxLength={20} /></Field>
        <Field label="Note at the bottom of bills" htmlFor="pf"><Input id="pf" value={f.billFooter} onChange={set("billFooter")} maxLength={200} /></Field>
        <div className="flex justify-end"><Button onClick={save} loading={busy}>Save details</Button></div>
      </div>
    </Card>
  );
}

interface UserRow { id: number; username: string; name: string; role: "owner" | "staff"; active: boolean }

function Staff() {
  const me = useUser();
  const q = useApi<{ users: UserRow[] }>("/api/users");
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState<UserRow | null>(null);

  const toggle = async (u: UserRow) => {
    try {
      await api(`/api/users/${u.id}`, { method: "PATCH", body: { active: !u.active } });
      toast(u.active ? `${u.name} can no longer sign in` : `${u.name} can sign in again`);
      q.reload();
    } catch (e) {
      toast((e as ApiError).message, "bad");
    }
  };

  return (
    <Card>
      <CardHeader title="Staff access" subtitle="Each person signs in with their own account" action={<Button size="sm" variant="secondary" onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" /> Add</Button>} />
      {!q.data ? <div className="p-4"><Skeleton className="h-20" /></div> : (
        <ul className="divide-y divide-line border-t border-line">
          {q.data.users.map((u) => (
            <li key={u.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
              <div className="min-w-0 text-sm">
                <p className="truncate font-medium">{u.name} {u.id === me?.id ? <span className="font-normal text-ink-3">(you)</span> : null}</p>
                <p className="text-ink-3">{u.username}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge tone={u.role === "owner" ? "brand" : "neutral"}>{u.role === "owner" ? "Owner" : "Staff"}</Badge>
                {!u.active ? <Badge tone="bad">Disabled</Badge> : null}
                {u.id !== me?.id ? (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setResetting(u)}>Reset password</Button>
                    <Button size="sm" variant="ghost" onClick={() => toggle(u)}>{u.active ? "Disable" : "Enable"}</Button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding ? <AddUser onClose={() => { setAdding(false); q.reload(); }} /> : null}
      {resetting ? <ResetPassword u={resetting} onClose={() => setResetting(null)} /> : null}
    </Card>
  );
}

function AddUser({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: "", username: "", password: "", role: "staff" as "staff" | "owner" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/users", { method: "POST", body: f });
      toast(`${f.name} can now sign in as ${f.username.toLowerCase()}`);
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Add a staff account" description="Give them the username and password in person." footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy} disabled={!f.name || !f.username || f.password.length < 8}>Add account</Button></>}>
      <div className="space-y-4">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Field label="Name" htmlFor="un" required><Input id="un" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Username" htmlFor="uu" required hint="Lowercase letters and numbers"><Input id="uu" autoCapitalize="none" autoComplete="off" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
        <Field label="Password" htmlFor="up" required hint="At least 8 characters"><Input id="up" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <Field label="Access" htmlFor="ur">
          <Select id="ur" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as "staff" | "owner" })}>
            <option value="staff">Staff: bookings, check-in/out, payments</option>
            <option value="owner">Owner: everything, including prices, staff and backups</option>
          </Select>
        </Field>
      </div>
    </Dialog>
  );
}

function ResetPassword({ u, onClose }: { u: UserRow; onClose: () => void }) {
  const toast = useToast();
  const [pw, setPw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/users/${u.id}`, { method: "PATCH", body: { password: pw } });
      toast(`New password set for ${u.name}. They've been signed out everywhere.`);
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title={`Reset password for ${u.name}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy} disabled={pw.length < 8}>Set password</Button></>}>
      <div className="space-y-4">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Field label="New password" htmlFor="rp" hint="At least 8 characters"><Input id="rp" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      </div>
    </Dialog>
  );
}

function Backup() {
  return (
    <Card>
      <CardHeader title="Backups" />
      <div className="space-y-3 border-t border-line px-4 py-4 text-sm sm:px-5">
        <p className="text-ink-2">The database host keeps its own restore history. For a copy you hold yourself, download a backup file regularly, for example every week, and keep it somewhere safe.</p>
        <p className="text-ink-3">The file includes guest names and phone numbers, so store it privately.</p>
        <a href="/api/backup" className="inline-flex h-11 items-center gap-2 rounded-lg border border-line-2 bg-surface px-4 font-medium shadow-sm hover:bg-canvas">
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
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    await idb.clear("cache"); // saved guest data should not stay on a shared device
    router.replace("/login");
  };

  return (
    <Card>
      <CardHeader title="Your account" subtitle={user ? `${user.name} · ${user.username} · ${user.role === "owner" ? "Owner" : "Staff"}` : undefined} />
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
