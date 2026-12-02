const CACHE = 'emmanuel-v6';
const STATIC = ['/styles.css', '/script.js', '/manifest.json'];

self.addEventListener('install', e => {
    e.waitUntil(caches.open(CACHE).then(c => c.addAll(STATIC)));
    self.skipWaiting();
});

self.addEventListener('activate', e => {
    e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
    self.clients.claim();
});

self.addEventListener('fetch', e => {
    const url = e.request.url;
    if (
        e.request.mode === 'navigate' ||
        url.includes('data.json') ||
        url.includes('sitemap.xml') ||
        url.includes('/message/')
    ) {
        e.respondWith(fetch(e.request, { cache: 'no-store' }));
        return;
    }
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => {
        const clone = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
        return res;
    })));
});
