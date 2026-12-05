// Increment this version on every deployment that changes a precached file.
const VERSION = 'a-0.1.0';
const PREFIX = `ofdm-shell:${self.registration.scope}:`;
const CACHE = PREFIX + VERSION;
const FILES = [
  'index.html', 'ubicacion.html', 'ruta.html', 'contexto.html',
  'css/site.css', 'css/app.css', 'js/app.js', 'manifest.webmanifest', 'icons/app-192.png', 'icons/app-512.png',
  'js/shell.js', 'js/location-page.js', 'js/route-page.js', 'js/context-page.js',
  'js/geometry.js', 'js/catalog.js', 'js/storage.js', 'js/routing.js', 'js/context.js',
  'data/catalogo.json', 'data/recorrido.json',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'vendor/leaflet/images/layers.png', 'vendor/leaflet/images/layers-2x.png',
  'vendor/leaflet/images/marker-icon.png', 'vendor/leaflet/images/marker-icon-2x.png',
  'vendor/leaflet/images/marker-shadow.png',
];
const absolute = path => new URL(path, self.registration.scope).href;
const files = new Set(FILES.map(absolute));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll([...files].map(url => new Request(url, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== CACHE && key.startsWith(PREFIX)).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  const key = url.href === self.registration.scope ? absolute('index.html') : url.href;
  if (!files.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(key) || fetch(event.request);
  })());
});
