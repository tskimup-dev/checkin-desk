// 오프라인 동작용 서비스 워커
// 페이지를 고친 뒤 다시 올릴 때는 아래 VERSION 숫자를 올려 주세요.
const VERSION = 'v98';
const CACHE = 'checkin-desk-' + VERSION;
const SHELL = ['./admin.html', './admin-ext.js', './config.js', './cert.html', './qr.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 페이지: 인터넷이 되면 최신본, 안 되면 그 페이지의 저장본 (페이지마다 따로 저장)
  if (req.mode === 'navigate') {
    const key = url.origin + url.pathname;
    e.respondWith((async () => {
      try {
        const r = await fetch(req, { cache: 'no-cache' });   // 브라우저 임시 저장본 말고 서버 최신본 확인
        if (r.ok) (await caches.open(CACHE)).put(key, r.clone());
        return r;
      } catch (err) {
        return (await caches.match(key)) || (await caches.match('./admin.html'));
      }
    })());
    return;
  }

  // 아이콘 등: 저장본 우선
  if (url.origin === location.origin) {
    e.respondWith((async () => {
      const hit = await caches.match(req.url);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) (await caches.open(CACHE)).put(req.url, r.clone());
      return r;
    })());
  }
});
