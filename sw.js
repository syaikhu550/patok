// Naikkan VERSION setiap kali berkas aplikasi berubah.
const VERSION = 'patok-v12';
const TILES = 'patok-tiles';
const MAX_TILES = 1500;
const SHELL = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'js/app.js', 'js/device.js', 'js/guide.js', 'js/video.js', 'video/poster.jpg', 'js/icons.js', 'vendor/barlow/barlow-latin-400-normal.woff2', 'vendor/barlow/barlow-latin-500-normal.woff2', 'vendor/barlow/barlow-latin-600-normal.woff2', 'vendor/barlow/barlow-latin-700-normal.woff2', 'js/geo.js', 'js/io.js', 'js/store.js', 'js/tools.js', 'js/media.js', 'js/calc.js', 'js/checklists.js', 'js/plans.js', 'js/dxf.js', 'js/mbtiles.js', 'js/raster.js', 'js/survey.js', 'js/instruments.js', 'js/canal.js', 'js/rtk.js', 'js/forms.js', 'js/field.js', 'js/canalui.js', 'js/chart.js', 'js/surface.js', 'js/surfaceui.js', 'js/view3d.js', 'js/grid.js', 'js/geopdf.js', 'vendor/delaunator/delaunator.js', 'vendor/pdfjs/pdf.js', 'vendor/pdfjs/pdf.worker.js', 'vendor/pdfjs/wasm/openjpeg.wasm', 'vendor/pdfjs/wasm/jbig2.wasm', 'vendor/pdfjs/wasm/qcms_bg.wasm', 'vendor/geotiff/geotiff.js',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-180.png'];

self.addEventListener('install', (e) => e.waitUntil(
  caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('patok-') && k !== VERSION && k !== TILES) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.hostname === 'tile.openstreetmap.org') e.respondWith(tile(e));
  else if (url.href.startsWith(self.registration.scope)) {
    e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
  }
});

// Peta jalan yang pernah dilihat tetap tersedia saat sinyal hilang.
async function tile(e) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(e.request);
  const fresh = hit && Date.now() - Date.parse(hit.headers.get('date') || 0) < 7 * 864e5;
  if (fresh) return hit;
  try {
    const r = await fetch(e.request);
    if (r.ok) e.waitUntil(cache.put(e.request, r.clone()).then(() => trim(cache)));
    return r;
  } catch (err) { if (hit) return hit; throw err; }
}
async function trim(cache) {
  if (Math.random() > 0.05) return;
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_TILES)).map((k) => cache.delete(k)));
}
