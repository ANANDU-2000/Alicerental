"use client";

import { useEffect, useRef, useState } from "react";
import { useToast, cn } from "@/components/ui";
import { useCan } from "@/components/shell";
import { formatINR } from "@/lib/money";

const KEY = "ah.sound";
const EVERY_MS = 60_000;
/** Stop looking after 10 idle minutes, so an open tab doesn't keep the free database awake all night. */
const IDLE_MS = 10 * 60_000;

interface Snap {
  today: string;
  arrivals: { id: number; guest_name: string; room_number: string }[];
  departures: { id: number; guest_name: string; room_number: string; check_out: string }[];
  money: { pendingVerify: { id: number; guest_name: string; amount_paise: number; method: string }[] } | null;
}

/** A short, soft two-note chime made in the browser: no sound file to download. */
function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    [[880, 0], [1318.5, 0.16]].forEach(([f, t]) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0, now + t);
      g.gain.linearRampToValueAtTime(0.07, now + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.45);
      o.connect(g).connect(ctx.destination);
      o.start(now + t);
      o.stop(now + t + 0.5);
    });
    setTimeout(() => ctx.close(), 1200);
  } catch {
    // Sound is a nicety; a browser that blocks it still shows the alert.
  }
}

export function useSound() {
  const [on, setOn] = useState(true);
  useEffect(() => { setOn(localStorage.getItem(KEY) !== "0"); }, []);
  const toggle = () => setOn((v) => { localStorage.setItem(KEY, v ? "0" : "1"); if (!v) chime(); return !v; });
  return { on, toggle };
}

/**
 * Staff alerts: every minute, while someone is using the app, the front desk looks for something new that needs a person
 * (a booking for today, a UPI payment to confirm, a guest past check-out) and shows it once,
 * with a soft chime unless the sound is switched off.
 */
export function StaffAlerts() {
  const canDash = useCan("dashboard", "view");
  const canBook = useCan("bookings", "view");
  const toast = useToast();
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!canDash || !canBook) return;
    let stop = false;
    let active = Date.now();
    const touch = () => { active = Date.now(); };
    const events = ["pointerdown", "keydown", "scroll", "visibilitychange"];
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const look = async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine || Date.now() - active > IDLE_MS) return;
      const res = await fetch("/api/dashboard", { credentials: "same-origin" }).catch(() => null);
      if (!res?.ok || stop) return;
      const d = (await res.json()) as Snap;
      const items: [string, string][] = [
        ...d.arrivals.map((b) => [`a${b.id}`, `New booking for today: ${b.guest_name}, room ${b.room_number}`] as [string, string]),
        ...(d.money?.pendingVerify ?? []).map((p) => [`p${p.id}`, `${formatINR(p.amount_paise)} ${p.method === "upi" ? "UPI" : "bank"} from ${p.guest_name} is waiting to be confirmed`] as [string, string]),
        ...d.departures.filter((b) => b.check_out < d.today).map((b) => [`o${b.id}`, `${b.guest_name}, room ${b.room_number}, is past check-out`] as [string, string]),
      ];
      if (!seen.current) { seen.current = new Set(items.map(([k]) => k)); return; }
      const fresh = items.filter(([k]) => !seen.current!.has(k));
      fresh.forEach(([k]) => seen.current!.add(k));
      if (!fresh.length) return;
      fresh.slice(0, 3).forEach(([, text]) => toast(text, "info"));
      if (localStorage.getItem(KEY) !== "0") chime();
    };
    look();
    const t = setInterval(look, EVERY_MS);
    return () => { stop = true; clearInterval(t); events.forEach((e) => window.removeEventListener(e, touch)); };
  }, [canDash, canBook, toast]);
  return null;
}

export function SoundToggle({ className }: { className?: string }) {
  const { on, toggle } = useSound();
  return (
    <button onClick={toggle} aria-pressed={on} title={on ? "Alert sound on" : "Alert sound off"} aria-label={on ? "Turn alert sound off" : "Turn alert sound on"}
      className={cn("press flex h-9 w-9 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-black/[0.06]", className)}>
      <svg viewBox="0 0 24 24" width={19} height={19} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15z" />
        <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
        {on ? null : <path d="M4 4l16 16" />}
      </svg>
    </button>
  );
}
