/* Serves the service worker with this release's version baked in, so every deploy installs a new
   worker, clears the previous release's files and lets open windows offer "Reload to update". */
const VERSION = `ah-${process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"}`;

const CODE = String.raw`
const VERSION = ${JSON.stringify(VERSION)};
const PAGES = VERSION + "-pages";
const ASSETS = VERSION + "-assets";
const PRECACHE = ["/offline", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(PAGES).then((c) => c.addAll(PRECACHE)).then(() => {
    // First install takes over at once. An update waits until the user chooses to reload,
    // so a page from the old release never loses the files it still needs.
    if (!self.registration.active) return self.skipWaiting();
  }));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function cacheAsset(url) {
  const cache = await caches.open(ASSETS);
  if (await cache.match(url)) return;
  const res = await fetch(url);
  if (res.ok) await cache.put(url, res);
}

/* Saves the app's main screens and the files they load, so the installed app opens offline
   even on screens not visited yet. Only pages that load while signed in are kept. */
async function warm(urls) {
  const pages = await caches.open(PAGES);
  for (const url of urls) {
    try {
      const res = await fetch(url, { credentials: "include", cache: "no-store" });
      if (!res.ok || res.redirected) continue;
      const html = await res.clone().text();
      await pages.put(url, res);
      const assets = new Set(html.match(/\/_next\/static\/[^"'\s)\\]+/g) || []);
      for (const a of assets) await cacheAsset(a).catch(() => {});
    } catch {}
  }
}

self.addEventListener("message", (event) => {
  const msg = event.data || {};
  if (msg.type === "skip-waiting") self.skipWaiting();
  if (msg.type === "warm" && Array.isArray(msg.urls)) event.waitUntil(warm(msg.urls));
  if (msg.type === "signed-out") event.waitUntil(caches.delete(PAGES).then(() => caches.open(PAGES)).then((c) => c.addAll(PRECACHE)));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // data lives in IndexedDB; the network decides

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/assets/") || url.pathname.startsWith("/fonts/")) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(ASSETS).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) { const copy = res.clone(); caches.open(PAGES).then((c) => c.put(url.pathname, copy)); }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(PAGES);
          return (await cache.match(url.pathname)) || (await cache.match("/offline")) || Response.error();
        }),
    );
  }
});
`;

export function GET() {
  return new Response(CODE, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Service-Worker-Allowed": "/",
    },
  });
}
