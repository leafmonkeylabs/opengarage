// Service worker: makes the garage installable and lets it open offline with the last data it saw.
//
// - Pages, scripts and styles: network first (so a deploy is picked up at once and modules never mix
//   versions), falling back to the cached copy when offline or when the network takes too long.
// - three.js and icons: cache first (large and rarely change).
// - The garage's own data (/api/garage and each vehicle's /api/v/<id>/state, /catalog, /kb…; the id is part of the
//   address, so one vehicle's saved copy is never shown for another): network first, cached copy offline,
//   marked with an X-Garage-Offline header so the page can say it is showing saved data.
// - Everything else (sign-in, uploads, files, MCP, changes): straight to the network, never cached.
const VERSION = 'v2';      // raise this when the caching rules change
const SHELL = `opengarage-shell-${VERSION}`;
const ASSETS = `opengarage-assets-${VERSION}`;
const DATA = 'opengarage-data';
const PRECACHE = ['/', '/index.html', '/login.html', '/js/login.js', '/css/app.css', '/manifest.webmanifest',
  '/icons/icon-192.png', '/icons/icon.svg', '/icons/apple-touch-icon.png'];
const NETWORK_TIMEOUT = 4000;

self.addEventListener('install', (event) => {
  self.skipWaiting();             // only the caching rules change between versions; pages fetch fresh files anyway
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).catch(() => {}));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL, ASSETS, DATA]);
    for (const key of await caches.keys()) if (!keep.has(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
  if (event.data === 'clear-data') event.waitUntil(caches.delete(DATA));
});

const DATA_PATHS = [/^\/api\/garage$/, /^\/api\/v\/[a-z0-9-]+\/(state|catalog|kb(\/.*)?)$/];
const ASSET_PATHS = [/^\/vendor\//, /^\/icons\//];
const NEVER = [/^\/auth\//, /^\/oauth\//, /^\/mcp/, /^\/files\//, /^\/pack\//, /^\/manuals\//, /^\/calendar\.ics/,
  /^\/\.well-known\//, /^\/api\//];

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (DATA_PATHS.some((re) => re.test(path))) return event.respondWith(dataFirst(req));
  if (NEVER.some((re) => re.test(path))) return;
  if (ASSET_PATHS.some((re) => re.test(path))) return event.respondWith(cacheFirst(req));
  if (req.mode === 'navigate') return event.respondWith(networkFirst(req, '/index.html', path === '/login.html'));
  event.respondWith(networkFirst(req));
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((r) => { clearTimeout(t); resolve(r); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function networkFirst(req, fallback, noFallback) {
  const cache = await caches.open(SHELL);
  const net = fetch(req).then((res) => {
    if (res.ok && res.type === 'basic' && !res.redirected) cache.put(req, res.clone());
    return res;
  });
  try {
    return await withTimeout(net, NETWORK_TIMEOUT);
  } catch {
    const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' })
      || (fallback && !noFallback ? await cache.match(fallback) : null);
    if (hit) return hit;
    return net.catch(() => new Response('Offline, and this page has not been opened before.',
      { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function dataFirst(req) {
  const cache = await caches.open(DATA);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    else if (res.status === 401) await caches.delete(DATA);     // signed out: forget the saved copy
    return res;
  } catch {
    const hit = await cache.match(req);
    if (!hit) return new Response(JSON.stringify({ error: 'Offline, and nothing is saved on this device yet.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } });
    const headers = new Headers(hit.headers);
    headers.set('X-Garage-Offline', hit.headers.get('Date') || '1');
    return new Response(await hit.blob(), { status: 200, headers });
  }
}
