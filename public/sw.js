const CACHE = "spliceit-shell-v7";
const SHELL = [
  ...[/* build assets */],

  "/app.html",
  "/theme-init.js",
  "/start.js",
  "/credits.html",
  "/legal.css",
  "/fonts/OpenMono-Regular.woff2",
  "/fonts/OpenMono-Bold.woff2",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith("spliceit-shell-") && key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
    return;
  }

  if (request.mode === "navigate") {
    // A legal page or an error response must never replace the offline SPA.
    const shell = url.pathname === "/" || /^\/(dashboard|login|groups|expenses|balances|notifications|settings)(\/|$)/.test(url.pathname);
    const fallback = shell ? "/app.html" : url.pathname === "/credits" ? "/credits.html" : url.pathname;
    event.respondWith(
      fetch(request).then(async response => {
        if (response.ok && !response.redirected && !shell && !url.search) {
          const cache = await caches.open(CACHE);
          await cache.put(fallback, response.clone()).catch(() => {});
        }
        return response;
      }).catch(async () => (await caches.match(fallback)) || Response.error()),
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, {ignoreVary: url.pathname.startsWith("/assets/")})),
  );
});

self.addEventListener("push",event=>{
  event.waitUntil(self.registration.showNotification("Spliceit",{
    body:"You have a payment reminder. Open Balances to review it.",
    tag:"spliceit-reminder",icon:"/icon-192.png"
  }));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/balances"));
});
