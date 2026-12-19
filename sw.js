// 由 tools/build-sw.mjs 產生，請勿手動修改。
const PREFIX = 'gfont-';
const VERSION = 'bc2852564dbe';
const CACHE = PREFIX + VERSION;
const FILES = ["./","index.html","css/style.css","js/theme.js","js/encoding.js","js/app.js","data/cns-map.js","manifest.webmanifest","icons/icon.svg","icons/icon-192.png","icons/icon-512.png","icons/maskable-512.png","icons/apple-touch-icon.png"];
self.addEventListener('install', (e) => e.waitUntil(
  caches.open(CACHE).then((c) => Promise.all(FILES.map(async (f) => {
    const r = await fetch(new Request(f + '?v=' + VERSION, { cache: 'reload' }));
    if (!r.ok) throw new Error(f);
    await c.put(f, r);
  })))));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async (c) =>
    (await c.match(e.request, { ignoreSearch: true })) || fetch(e.request)));
});
