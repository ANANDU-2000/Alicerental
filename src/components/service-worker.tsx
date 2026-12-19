"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { MonitorDown, RefreshCw } from "lucide-react";

/** Screens saved for offline use once someone is signed in. */
const APP_SCREENS = ["/", "/rooms", "/bookings", "/bookings/new", "/payments", "/expenses", "/reports", "/history"];
const PUBLIC = ["/login", "/setup", "/offline", "/print"];

/** Registers the service worker, keeps the main screens saved for offline use, and offers a reload when a new release is ready. */
export function ServiceWorker() {
  const path = usePathname();
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let onVisible: (() => void) | undefined;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).then((reg) => {
      const watch = (w: ServiceWorker | null) => {
        if (!w) return;
        w.addEventListener("statechange", () => {
          if (w.state === "installed" && navigator.serviceWorker.controller) setWaiting(w);
        });
      };
      if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting);
      reg.addEventListener("updatefound", () => watch(reg.installing));
      timer = setInterval(() => reg.update().catch(() => {}), 30 * 60_000);
      // Installed apps on phones (iPhone especially) are resumed rather than reopened, so also
      // look for a new release whenever the app comes back to the front.
      onVisible = () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); };
      document.addEventListener("visibilitychange", onVisible);
    }).catch(() => {});
    let reloading = false;
    const onChange = () => {
      if (reloading) return;
      reloading = true;
      location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onChange);
    return () => {
      if (timer) clearInterval(timer);
      if (onVisible) document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker.removeEventListener("controllerchange", onChange);
    };
  }, []);

  // Once signed in and online, save the main screens so the installed app opens offline.
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    if (!path || PUBLIC.some((p) => path.startsWith(p)) || !navigator.onLine) return;
    const key = "ah:warmed";
    const build = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
    if (sessionStorage.getItem(key) === build) return;
    navigator.serviceWorker.ready.then((reg) => {
      reg.active?.postMessage({ type: "warm", urls: APP_SCREENS });
      sessionStorage.setItem(key, build);
    });
  }, [path]);

  if (!waiting) return null;
  return (
    <div role="status" className="fixed inset-x-3 bottom-3 z-[60] mx-auto flex max-w-md items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-sm shadow-lg sm:bottom-5">
      <RefreshCw className="h-4 w-4 shrink-0 text-brand-700" />
      <span className="flex-1">A new version of Alico Haven is ready.</span>
      <button className="rounded-md bg-brand-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-800" onClick={() => waiting.postMessage({ type: "skip-waiting" })}>
        Reload
      </button>
    </div>
  );
}

/** Clears saved screens on sign-out so the next person on this computer starts clean. */
export function forgetSavedScreens() {
  try { sessionStorage.removeItem("ah:warmed"); } catch {}
  navigator.serviceWorker?.controller?.postMessage({ type: "signed-out" });
}

/* ---- "Install app" (Chrome and Edge on Windows, Android) ---- */
interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferred: InstallEvent | null = null;
const INSTALL_EVT = "ah:installable";
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    window.dispatchEvent(new Event(INSTALL_EVT));
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    window.dispatchEvent(new Event(INSTALL_EVT));
  });
}

/** True when the browser offers to install the app and it isn't running installed already. */
export function useInstallable() {
  const [can, setCan] = useState(false);
  useEffect(() => {
    const read = () => setCan(!!deferred && !window.matchMedia("(display-mode: standalone)").matches);
    read();
    window.addEventListener(INSTALL_EVT, read);
    return () => window.removeEventListener(INSTALL_EVT, read);
  }, []);
  return can;
}

export async function installApp() {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  window.dispatchEvent(new Event(INSTALL_EVT));
  return outcome === "accepted";
}

export function InstallButton({ className, label = "Install app on this computer" }: { className?: string; label?: string }) {
  const can = useInstallable();
  if (!can) return null;
  return (
    <button onClick={installApp} className={className}>
      <MonitorDown className="h-[18px] w-[18px]" /> {label}
    </button>
  );
}
