// Ține aplicația disponibilă și fără internet. Șterge doar versiunile vechi ale aplicației, nu și modelul de subtitrare descărcat.
const CACHE = 'regizor-v49';
const FILES = ['./', 'index.html', 'style.css', 'js/app.js', 'js/auto.js', 'js/db.js', 'js/lot.js', 'js/styles.js', 'js/lexicon.js', 'js/lexicon_ai.js', 'js/formats.js', 'js/harta.js', 'js/dirijor.js', 'js/stiluri.js', 'fonts/Anton-Regular.ttf', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k.startsWith('regizor-')).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const c = r.clone(); caches.open(CACHE).then(ca => ca.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
