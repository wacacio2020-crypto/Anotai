// Service worker do Anotaí: deixa o app abrir offline.
const VER = 'anotai-v5';
const SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'db.js', 'sync.js', 'drive.js', 'lock.js',
  'features.js', 'extras.js', 'ponte.js', 'export.js', 'templates.js', 'version.js',
  'firebase-config.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VER).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('anotai-v') && k !== VER).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Bibliotecas do Firebase (CDN do Google): cache primeiro.
  if (url.hostname === 'www.gstatic.com') {
    e.respondWith(
      caches.open(VER).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      })
    );
    return;
  }

  // Arquivos do próprio app: rede primeiro (pega atualizações), cache se offline.
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(VER).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('index.html')))
    );
  }
  // Firestore, Drive e login passam direto, sem cache.
});
