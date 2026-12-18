"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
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
      const r = await api<{ home?: string }>("/api/auth/login", { method: "POST", body: { username: u, password: p } });
      // Start every sign-in from live data: a copy saved under an earlier session can be out of date.
      await idb.clear("cache");
      router.replace(next ? safeNext(next) : safeNext(r.home ?? "/"));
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
        <p className="rounded-md bg-info-50 px-4 py-3 text-sm text-info-700">
          No accounts exist yet. <Link href="/setup" className="font-medium underline">Set up the owner account</Link>.
        </p>
      ) : null}
      {demo ? (
        <div className="rounded-lg border border-warn-200/80 bg-warn-50/70 p-3">
          <p className="px-1 text-meta font-semibold text-warn-800">Test copy · tap an account to sign in</p>
          <ul className="mt-2.5 grid gap-1.5">
            {demo.map((a) => (
              <li key={a.username}>
                <button type="button" disabled={busy} className="group flex w-full items-center gap-3 rounded-md border border-transparent bg-surface px-3 py-2.5 text-left shadow-[0_1px_2px_rgba(16,20,26,0.05)] transition-[border-color,transform] hover:border-brand-200 active:scale-[0.99] disabled:opacity-60" onClick={() => { setUsername(a.username); void signIn(a.username, a.password); }}>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700">{a.name.replace(/^Demo\s+/, "").slice(0, 2).toUpperCase()}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{a.name}</span>
                    <span className="block truncate text-xs text-ink-3">{a.username}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-ink-3 transition-transform group-hover:translate-x-0.5" />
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
      <p className="text-center text-xs text-ink-3">Forgot your password? Ask the owner to reset it.</p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <AuthFrame title="Welcome back" subtitle="Sign in to Alico Haven">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthFrame>
  );
}

/** Only same-site paths: "/x" is fine; "//host", "/\host" and anything with a scheme are not. */
function safeNext(next: string | null) {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  try {
    const u = new URL(next, "https://alico.invalid");
    return u.host === "alico.invalid" ? u.pathname + u.search + u.hash : "/";
  } catch {
    return "/";
  }
}
