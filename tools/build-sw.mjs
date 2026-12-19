// 依目前檔案內容產生 sw.js。任何網頁檔案修改後都要重跑：node tools/build-sw.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url);
const files = ['index.html', 'css/style.css', 'js/encoding.js', 'js/app.js', 'data/cns-map.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];
const h = createHash('sha256');
for (const f of files) h.update(f).update(readFileSync(new URL(f, root)));
const version = h.digest('hex').slice(0, 12);
writeFileSync(new URL('sw.js', root), `// 由 tools/build-sw.mjs 產生，請勿手動修改。
const PREFIX = 'gfont-';
const CACHE = PREFIX + '${version}';
const FILES = ${JSON.stringify(['./', ...files])};
self.addEventListener('install', (e) => e.waitUntil(
  caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))));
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
`);
console.log('sw.js', version);
