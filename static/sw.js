/* DIGITS Attendance â€” Service Worker (offline-first)
   Caches static shell (maroon/gold) and queues scan API calls via IndexedDB fallback in page JS.
   Keep simple: cache-first for static, network-first for HTML/API.
*/
const CACHE = 'digits-v29-sw-guard';
const _inFlight = new Map();
const STATIC_ASSETS = [
  '/static/css/style.css',
  '/static/css/pixel-theme.css',
  '/static/js/script.js',
  '/static/js/offline-db.js',
  '/static/js/fragment-nav.js',
  '/static/manifest.json',
  '/static/digits_logo.PNG',
  '/static/img/digits-nav-logo.svg',
  '/static/img/pixel-sprite.svg',
  '/static/img/GIF/Tristan.gif',
  '/static/sound/UI%20sfx/8BIT%20BGM.mp3',
  '/static/sound/UI%20sfx/BUTTON%20%20CLICK.mp3',
  '/offline'
];
// Never cache dashboards — must show new events immediately
const NO_CACHE_PATHS = ['/dashboard','/officer/dashboard','/admin','/admin/officers','/generate-qr','/scan-qr','/archive','/analytics','/announcements'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(STATIC_ASSETS.map(u => new Request(u, {cache:'reload'}))).catch(()=>{}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);

  // Only handle GET
  if (req.method !== 'GET') return;

  // Never cache API scan/generate â€” let page handle offline queue
  if (url.pathname.startsWith('/api/')) return;

  // For navigation requests: network-first, fallback to cache/offline page
  // BUT never cache dashboards — they must be fresh
  if (req.mode === 'navigate' || req.headers.get('accept')?.includes('text/html')) {
    const isDashboard = NO_CACHE_PATHS.some(p => url.pathname === p || url.pathname.startsWith(p));
    if (isDashboard) return; // let browser fetch fresh, no SW cache
    e.respondWith(
      fetch(req).then(res => {
        try {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        } catch (_) {
          // Body already used (duplicate fetch event) — skip caching
        }
        return res;
      }).catch(() => caches.match(req).then(r => r || caches.match('/offline')))
    );
    return;
  }

  // For static: cache-first (dedupe concurrent fetches for the same asset)
  if (url.pathname.startsWith('/static/')) {
    if (_inFlight.has(req.url)) {
      e.respondWith(_inFlight.get(req.url));
      return;
    }
    const p = caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(res => {
        if (res && res.ok) {
          try {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
          } catch (_) {
            // Body already used (duplicate fetch event) — skip caching
          }
        }
        return res;
      });
    }).catch(() => caches.match(req).then(r => r || Response.error()));
    _inFlight.set(req.url, p);
    p.then(() => _inFlight.delete(req.url), () => _inFlight.delete(req.url));
    e.respondWith(p);
  }
});


