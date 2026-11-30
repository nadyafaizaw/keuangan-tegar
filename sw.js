/* Service worker: membuat aplikasi bisa dibuka cepat dan tetap tampil saat sinyal buruk.
   Data keuangan TIDAK pernah disimpan di sini; hanya berkas tampilan aplikasi. */
const CACHE = 'keuangan-v1';
const ASET = [
  './',
  './index.html',
  './css/style.css',
  './js/config.js',
  './js/app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASET)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // permintaan ke Google Apps Script tidak disentuh

  // Utamakan versi terbaru dari jaringan, cadangkan ke cache bila offline
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const salinan = res.clone();
          caches.open(CACHE).then((c) => c.put(req, salinan));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
  );
});
