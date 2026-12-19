"use client";

import { useState } from "react";
import { UserPlus, KeyRound, ShieldCheck, Pencil } from "lucide-react";
import { Button, Card, CardHeader, Field, Input, Segmented, ErrorNote, Notice, Badge, Dialog, Skeleton, PageHeader, EmptyState, useToast, cn } from "@/components/ui";
import { useCan, useUser, Avatar } from "@/components/shell";
import { api, useApi, refreshAll, ApiError, useOnline } from "@/lib/client/api";
import { MODULES, ACTION_LABEL, ACTION_HINT, RECEPTION_PRESET, CLEANING_PRESET, ACCOUNTS_PRESET, type Module, type Action, type Permissions } from "@/lib/permissions";
import { formatDateTime } from "@/lib/time";

interface UserRow { id: number; staff_id: string; username: string; name: string; phone: string | null; role: "owner" | "staff"; permissions: Permissions; active: boolean; version: number; created_at: string; last_active: string | null }

export default function StaffPage() {
  const canView = useCan("staff", "view");
  const canManage = useCan("staff", "manage");
  const me = useUser();
  const online = useOnline();
  const q = useApi<{ users: UserRow[] }>(canView ? "/api/users" : null);
  const [edit, setEdit] = useState<UserRow | "new" | null>(null);
  const [reset, setReset] = useState<UserRow | null>(null);
  const [toggle, setToggle] = useState<UserRow | null>(null);

  if (!canView) return <Notice tone="warn">You don&apos;t have access to staff accounts.</Notice>;
  return (
    <div className="animate-rise">
      <PageHeader
        title="Staff"
        subtitle="Each person signs in with their own account, so every action is recorded under their Staff ID."
        actions={canManage ? <Button onClick={() => setEdit("new")} disabled={!online}><UserPlus className="h-4 w-4" /> Add staff</Button> : null}
      />
      {q.error && !q.data ? <ErrorNote onRetry={q.reload}>{q.error}</ErrorNote> : null}
      <Card>
        {!q.data ? (
          <div className="space-y-3 p-4">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
        ) : q.data.users.length ? (
          <ul className="divide-y divide-line">
            {[...q.data.users].sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner")).map((u) => (
              <li key={u.id} className={cn("flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5", !u.active && "opacity-60")}>
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <Avatar name={u.name} />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 font-semibold text-ink">
                      {u.name}
                      {u.role === "owner" ? <Badge tone="brand">Owner</Badge> : null}
                      {!u.active ? <Badge tone="bad">No access</Badge> : null}
                      {me?.id === u.id ? <Badge>You</Badge> : null}
                    </p>
                    <p className="tabular mt-0.5 text-meta text-ink-3">{u.staff_id} · {u.username}</p>
                    <p className="mt-0.5 text-meta text-ink-2">
                      {u.role === "owner" ? "Full access" : summary(u.permissions)}
                      <span className="text-ink-3">{u.last_active ? ` · last active ${formatDateTime(u.last_active)}` : " · not active yet"}</span>
                    </p>
                  </div>
                </div>
                {canManage ? (
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setEdit(u)} disabled={!online}><Pencil className="h-4 w-4" /> Edit</Button>
                    <Button size="sm" variant="secondary" onClick={() => setReset(u)} disabled={!online} aria-label={`Reset password for ${u.name}`}><KeyRound className="h-4 w-4" /></Button>
                    {me?.id !== u.id ? (
                      <Button size="sm" variant={u.active ? "danger" : "secondary"} onClick={() => setToggle(u)} disabled={!online}>{u.active ? "Remove access" : "Restore access"}</Button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<ShieldCheck className="h-5 w-5" />} title="No staff yet" />
        )}
      </Card>
      {edit ? <UserDialog u={edit === "new" ? null : edit} onClose={() => setEdit(null)} /> : null}
      {reset ? <ResetDialog u={reset} onClose={() => setReset(null)} /> : null}
      {toggle ? <ToggleDialog u={toggle} onClose={() => setToggle(null)} /> : null}
    </div>
  );
}

function summary(p: Permissions) {
  const mods = (Object.keys(MODULES) as Module[]).filter((m) => (p?.[m] ?? []).length);
  if (!mods.length) return "No access to any section";
  return mods.map((m) => MODULES[m].label).slice(0, 4).join(", ") + (mods.length > 4 ? ` and ${mods.length - 4} more` : "");
}

function UserDialog({ u, onClose }: { u: UserRow | null; onClose: () => void }) {
  const toast = useToast();
  const me = useUser();
  const [name, setName] = useState(u?.name ?? "");
  const [username, setUsername] = useState(u?.username ?? "");
  const [phone, setPhone] = useState(u?.phone ?? "");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"owner" | "staff">(u?.role ?? "staff");
  const [perms, setPerms] = useState<Permissions>(u?.permissions ?? RECEPTION_PRESET);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isSelf = u?.id === me?.id;

  const toggle = (m: Module, a: Action) => {
    setPerms((p) => {
      const cur = new Set(p[m] ?? []);
      if (cur.has(a)) cur.delete(a);
      else {
        cur.add(a);
        if (a !== "view" && (MODULES[m].actions as readonly string[]).includes("view")) cur.add("view");
      }
      return { ...p, [m]: Array.from(cur) };
    });
  };

  const save = async () => {
    setError(null);
    if (!name.trim()) return setError("Enter a name");
    if (!u && !/^[a-z0-9._-]{3,32}$/.test(username.trim().toLowerCase())) return setError("Username: 3–32 letters, numbers, dot, dash or underscore");
    if (!u && password.length < 8) return setError("Password must be at least 8 characters");
    setBusy(true);
    try {
      if (u) {
        await api(`/api/users/${u.id}`, { method: "PATCH", body: { version: u.version, name: name.trim(), phone: phone.trim() || null, ...(isSelf ? {} : { role, permissions: perms }) } });
        toast(`${name.trim()} updated`);
      } else {
        const res = await api<{ staffId: string }>("/api/users", { method: "POST", body: { name: name.trim(), username: username.trim().toLowerCase(), phone: phone.trim() || null, password, role, permissions: perms } });
        toast(`${name.trim()} added as ${res.staffId}`);
      }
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
      wide
      onOpenChange={(v) => !v && onClose()}
      title={u ? `Edit ${u.name} (${u.staff_id})` : "Add staff"}
      description={u ? "Permission changes apply from their next action." : "They sign in with this username and password. Share the password with them in person."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy}>{u ? "Save" : "Add staff"}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" htmlFor="u-name" required><Input id="u-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
          <Field label="Phone" htmlFor="u-phone"><Input id="u-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} /></Field>
          {!u ? (
            <>
              <Field label="Username" htmlFor="u-user" required><Input id="u-user" autoCapitalize="none" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={32} /></Field>
              <Field label="Password" htmlFor="u-pw" required hint="At least 8 characters"><Input id="u-pw" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={128} /></Field>
            </>
          ) : null}
        </div>
        {!isSelf ? (
          <>
            <Field label="Role">
              <Segmented ariaLabel="Role" className="w-full sm:w-72" value={role} onChange={setRole} options={[{ value: "staff", label: "Staff" }, { value: "owner", label: "Owner (full access)" }]} />
            </Field>
            {role === "staff" ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-ink-3">Start from:</span>
                  <Button size="sm" variant="secondary" onClick={() => setPerms(RECEPTION_PRESET)}>Reception</Button>
                  <Button size="sm" variant="secondary" onClick={() => setPerms(CLEANING_PRESET)}>Cleaning</Button>
                  <Button size="sm" variant="secondary" onClick={() => setPerms(ACCOUNTS_PRESET)}>Accounts</Button>
                  <Button size="sm" variant="ghost" onClick={() => setPerms({})}>Clear all</Button>
                </div>
                <div className="overflow-hidden rounded-md border border-line">
                  {(Object.keys(MODULES) as Module[]).map((m) => (
                    <div key={m} className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2 last:border-0">
                      <span className="text-sm font-medium">{MODULES[m].label}</span>
                      <span className="flex flex-wrap gap-1.5">
                        {(MODULES[m].actions as readonly Action[]).map((a) => {
                          const on = (perms[m] ?? []).includes(a);
                          return (
                            <button
                              key={a}
                              type="button"
                              aria-pressed={on}
                              onClick={() => toggle(m, a)}
                              title={ACTION_HINT[m]?.[a]}
                              className={cn("h-8 rounded-md border px-2.5 text-xs font-medium", on ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line-2 bg-surface text-ink-3")}
                            >
                              {ACTION_HINT[m]?.[a] ?? ACTION_LABEL[a]}
                            </button>
                          );
                        })}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-ink-3">The server checks these on every action, so hidden buttons can&apos;t be bypassed.</p>
              </div>
            ) : (
              <Notice tone="warn">An owner can do everything, including changing prices, staff and settings.</Notice>
            )}
          </>
        ) : (
          <Notice tone="info">You can&apos;t change your own role or permissions.</Notice>
        )}
      </div>
    </Dialog>
  );
}

function ResetDialog({ u, onClose }: { u: UserRow; onClose: () => void }) {
  const toast = useToast();
  const [pw, setPw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (pw.length < 8) return setError("Password must be at least 8 characters");
    setBusy(true);
    try {
      await api(`/api/users/${u.id}`, { method: "PATCH", body: { version: u.version, password: pw } });
      toast(`Password reset for ${u.name}. They are signed out everywhere.`);
      refreshAll();
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title={`New password for ${u.name}`} description="They'll be signed out on every device and must use the new password." footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={go} loading={busy}>Reset password</Button></>}>
      <div className="space-y-3">
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Field label="New password" htmlFor="rp" hint="At least 8 characters"><Input id="rp" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} maxLength={128} autoFocus /></Field>
      </div>
    </Dialog>
  );
}

function ToggleDialog({ u, onClose }: { u: UserRow; onClose: () => void }) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await api(`/api/users/${u.id}`, { method: "PATCH", body: { version: u.version, active: !u.active } });
      toast(u.active ? `${u.name} can no longer sign in` : `${u.name} can sign in again`);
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
      title={u.active ? `Remove ${u.name}'s access?` : `Restore ${u.name}'s access?`}
      description={u.active ? "They are signed out at once. Their past actions stay in the records under their Staff ID." : "They can sign in again with their existing password."}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={u.active ? "danger" : "primary"} onClick={go} loading={busy}>{u.active ? "Remove access" : "Restore access"}</Button></>}
    >
      {error ? <ErrorNote>{error}</ErrorNote> : <span />}
    </Dialog>
  );
}
