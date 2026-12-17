"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button, Field, Input, ErrorNote, Spinner } from "@/components/ui";
import { AuthFrame } from "@/components/auth-frame";
import { api } from "@/lib/client/api";

export default function SetupPage() {
  const router = useRouter();
  const [state, setState] = useState<{ needsSetup: boolean; configured: boolean } | null>(null);
  const [form, setForm] = useState({ setupToken: "", name: "", username: "", password: "", confirm: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ needsSetup: boolean; configured: boolean }>("/api/setup").then(setState).catch((e) => setError(e.message));
  }, []);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (form.password !== form.confirm) return setError("The two passwords do not match");
    setBusy(true);
    try {
      await api("/api/setup", { method: "POST", body: { setupToken: form.setupToken.trim(), name: form.name, username: form.username, password: form.password } });
      router.replace("/settings");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <AuthFrame title="Set up Alico Haven" subtitle="Create the owner account. This works only once.">
      {!state && !error ? (
        <div className="flex justify-center py-6"><Spinner /></div>
      ) : state && !state.needsSetup ? (
        <div className="space-y-4 text-sm">
          <p>Setup is already complete.</p>
          <Link href="/login" className="font-medium text-brand-700 underline">Go to sign in</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          {state && !state.configured ? <ErrorNote>The server has no SETUP_TOKEN yet, so setup cannot finish.</ErrorNote> : null}
          <Field label="Setup code" htmlFor="token" hint="The SETUP_TOKEN value in the Vercel project's environment variables.">
            <Input id="token" autoComplete="off" autoCapitalize="none" value={form.setupToken} onChange={set("setupToken")} />
          </Field>
          <Field label="Your name" htmlFor="name">
            <Input id="name" autoComplete="name" value={form.name} onChange={set("name")} />
          </Field>
          <Field label="Username" htmlFor="username" hint="Lowercase letters and numbers, for signing in.">
            <Input id="username" autoComplete="username" autoCapitalize="none" value={form.username} onChange={set("username")} />
          </Field>
          <Field label="Password" htmlFor="password" hint="At least 8 characters.">
            <Input id="password" type="password" autoComplete="new-password" value={form.password} onChange={set("password")} />
          </Field>
          <Field label="Confirm password" htmlFor="confirm">
            <Input id="confirm" type="password" autoComplete="new-password" value={form.confirm} onChange={set("confirm")} />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!form.setupToken || !form.name || !form.username || !form.password}>
            Create owner account
          </Button>
        </form>
      )}
    </AuthFrame>
  );
}
