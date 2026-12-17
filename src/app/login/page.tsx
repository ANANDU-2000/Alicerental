"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button, Field, Input, ErrorNote } from "@/components/ui";
import { AuthFrame } from "@/components/auth-frame";
import { api } from "@/lib/client/api";
import { idb } from "@/lib/client/idb";

function LoginForm() {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [demo, setDemo] = useState<{ username: string; name: string; role: string; password: string }[] | null>(null);

  useEffect(() => {
    api<{ needsSetup: boolean; demoAccounts?: { username: string; name: string; role: string; password: string }[] }>("/api/setup")
      .then((r) => {
        setNeedsSetup(r.needsSetup);
        if (r.demoAccounts) setDemo(r.demoAccounts);
      })
      .catch(() => {});
  }, []);

  const signIn = async (u: string, p: string) => {
    setError(null);
    setBusy(true);
    try {
      await api("/api/auth/login", { method: "POST", body: { username: u, password: p } });
      // Start every sign-in from live data: a copy saved under an earlier session can be out of date.
      await idb.clear("cache");
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void signIn(username, password);
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {needsSetup ? (
        <p className="rounded-lg bg-info-50 px-4 py-3 text-sm text-info-700">
          No accounts exist yet. <Link href="/setup" className="font-medium underline">Set up the owner account</Link>.
        </p>
      ) : null}
      {demo ? (
        <div className="rounded-lg border border-warn-200 bg-warn-50 px-4 py-3 text-sm">
          <p className="font-semibold text-warn-800">Test copy. Tap an account to sign in as that person.</p>
          <ul className="mt-2 space-y-1.5">
            {demo.map((a) => (
              <li key={a.username}>
                <button type="button" disabled={busy} className="w-full rounded-md bg-surface px-3 py-2 text-left hover:bg-canvas disabled:opacity-60" onClick={() => { setUsername(a.username); void signIn(a.username, a.password); }}>
                  <span className="font-medium">{a.name}</span> <span className="text-ink-3">· {a.username}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <Field label="Username" htmlFor="username">
        <Input id="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" value={username} onChange={(e) => setUsername(e.target.value)} required />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!username || !password}>Sign in</Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <AuthFrame title="Sign in" subtitle="Staff access to Alico Haven">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthFrame>
  );
}
