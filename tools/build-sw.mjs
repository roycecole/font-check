// 依目前檔案內容產生 sw.js，並在 index.html 的 css、js 網址加上版本，避免 CDN 快取造成新舊混用。
// 任何網頁檔案修改後都要重跑：node tools/build-sw.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url);
const files = ['index.html', 'css/style.css', 'js/theme.js', 'js/encoding.js', 'js/app.js', 'data/cns-map.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];
const h = createHash('sha256');
const page = new URL('index.html', root);
const html = readFileSync(page, 'utf8').replace(/((?:href|src)="(?:css|js)\/[^"?]+)(?:\?v=[0-9a-f]+)?"/g, '$1"');
for (const f of files) h.update(f).update(f === 'index.html' ? html : readFileSync(new URL(f, root)));
const version = h.digest('hex').slice(0, 12);
writeFileSync(page, html.replace(/((?:href|src)="(?:css|js)\/[^"]+)"/g, `$1?v=${version}"`));
writeFileSync(new URL('sw.js', root), `// 由 tools/build-sw.mjs 產生，請勿手動修改。
const PREFIX = 'gfont-';
const VERSION = '${version}';
const CACHE = PREFIX + VERSION;
const FILES = ${JSON.stringify(['./', ...files])};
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
`);
console.log('sw.js', version);
