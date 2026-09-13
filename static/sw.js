/* DIGITS Attendance â€” Service Worker (offline-first)
   Caches static shell (maroon/gold) and queues scan API calls via IndexedDB fallback in page JS.
   Keep simple: cache-first for static, network-first for HTML/API.
*/
const CACHE = 'digits-v25-tristan-loader-10s';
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
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
        return res;
      }).catch(() => caches.match(req).then(r => r || caches.match('/offline')))
    );
    return;
  }

  // For static: cache-first
  if (url.pathname.startsWith('/static/')) {
    e.respondWith(
      caches.match(req).then(cached => cached || fetch(req).then(res => {
        caches.open(CACHE).then(c => c.put(req, res.clone()));
        return res;
      }))
    );
  }
});


