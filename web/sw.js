// Bump when any public file changes to keep the release coherent offline.
const VERSION = 'v1.5.0';
const PREFIX = `ofdm-shell:${self.registration.scope}:`;
const CACHE = PREFIX + VERSION;
const CORE = [
  'index.html', 'css/app.css', 'css/map.css', 'css/games.css', 'css/editorial.css',
  'manifest.webmanifest', 'icons/app-192.png', 'icons/app-512.png',
  'js/app.js', 'js/shell.js', 'js/context.js', 'js/explore-view.js', 'js/view.js',
  'js/recommendations.js', 'js/identity.js', 'js/location-tracking.js', 'js/games-view.js', 'js/map-view.js',
  'js/geometry.js', 'js/storage.js', 'js/routing.js', 'js/places.js', 'js/mazo.js', 'js/mazo-view.js', 'js/streets.js', 'js/walk.js', 'js/walk-panels.js',
  'data/experiencias.json', 'data/walking.json', 'data/cartas.json', 'data/calles.json', 'data/utiles.json',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'vendor/leaflet/images/layers.png', 'vendor/leaflet/images/layers-2x.png',
  'vendor/leaflet/images/marker-icon.png', 'vendor/leaflet/images/marker-icon-2x.png',
  'vendor/leaflet/images/marker-shadow.png',
];
const MEDIA = [
  'media/baraja-editorial.webp',
  'media/botanical-1910-bhl.webp',
  'media/botanical-entrance-laura-patino-960.webp',
  'media/botanical-garden-arcibel.webp',
  'media/botanical-sculpture-rios-960.webp',
  'media/pasaje-carlos-gardel-pia-waugh-960.webp',
];
const absolute = path => new URL(path, self.registration.scope).href;
const media = new Set(MEDIA.map(absolute));
const files = new Set([...CORE.map(absolute), ...media]);

// Las versiones hasta 1.2.0 no sabían pedir la actualización y quedaban ancladas hasta cerrar
// todas las pestañas. Sólo en ese salto la versión nueva se activa sola y recarga una vez.
const LEGACY = ['v0.1.0', 'v1.0.0', 'v1.1.0-beta.1', 'v1.1.0', 'v1.2.0'].map(version => PREFIX + version);
const fromLegacy = async () => (await caches.keys()).some(key => LEGACY.includes(key));

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  // La página sólo ofrece actualizar si la copia en espera es realmente más nueva.
  if (event.data?.type === 'GET_VERSION') event.ports[0]?.postMessage(VERSION);
});

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const reload = url => new Request(url, {cache:'reload'});
    await cache.addAll(CORE.map(absolute).map(reload));
    await Promise.allSettled([...media].map(url=>cache.add(reload(url))));
    if (await fromLegacy()) await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const migrating = await fromLegacy();
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== CACHE && key.startsWith(PREFIX)).map(key => caches.delete(key)));
    await self.clients.claim();
    if (!migrating) return;
    for (const client of await self.clients.matchAll({type:'window'})) {
      const url = new URL(client.url);
      if (!url.href.startsWith(self.registration.scope)) continue;
      url.searchParams.set('version', VERSION);
      // Sin esperar: la navegación se atiende recién cuando termina la activación.
      client.navigate(url.href).catch(() => {});
    }
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  url.hash = '';
  const key = url.href === self.registration.scope ? absolute('index.html') : url.href;
  if (!files.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const stored = await cache.match(key);
    if (stored) return stored;
    const response = await fetch(event.request);
    if (media.has(key) && response.ok && response.type === 'basic') await cache.put(key,response.clone()).catch(()=>{});
    return response;
  })());
});
