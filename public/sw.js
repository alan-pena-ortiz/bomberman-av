// Red primero (para recibir actualizaciones al instante) con caché de respaldo para jugar vs bots sin conexión.
const CACHE = 'cn-bomber-__VERSION__';
const ASSETS = ['./', 'index.html', 'style.css?v=__VERSION__', 'game.js?v=__VERSION__', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// Solo se guarda lo que responde el propio juego (lleva la cabecera x-cnb). Si el servidor está dormido,
// Render contesta con su pantalla de "despertando": en ese caso se abre la copia guardada del juego al instante
// (se puede jugar vs bots y el modo online espera a que el servidor despierte).
const ours = (res) => res && res.ok && res.headers.get('x-cnb') === '1';

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/ws') || url.pathname === '/healthz') return;
  const cached = () => caches.match(e.request, { ignoreSearch: url.pathname === '/' }).then((r) => r || (e.request.mode === 'navigate' ? caches.match('index.html') : undefined));
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (ours(res)) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
          return res;
        }
        return cached().then((r) => r || res);
      })
      .catch(() => cached().then((r) => r || Response.error())),
  );
});
