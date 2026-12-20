// Service worker: deixa o app instalável, abre rápido e recebe o lembrete do dia 1.
// Ao mudar arquivos do app, aumente a VERSAO para os celulares baixarem a nova.
const VERSAO = 'lm-v7';
const ARQUIVOS = ['./', './index.html', './css/app.css', './js/app.js', './js/calculo.js', './js/config.js',
  './js/vendor/supabase.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/logo-256.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Arquivos do app: tenta a internet primeiro (sempre a versão nova); sem internet, usa a cópia.
// Dados do Supabase não passam por aqui.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(VERSAO).then((c) => c.put(e.request, copia)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: 'LM machine', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'LM machine', {
    body: d.body || '',
    icon: './icons/icon-192.png',
    badge: './icons/badge-96.png',
    tag: 'repasses',
    renotify: true,
    data: { url: d.url || './#pagar' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const alvo = new URL(e.notification.data?.url || './#pagar', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((abertas) => {
    for (const w of abertas) if ('navigate' in w) return w.navigate(alvo).then((c) => c && c.focus());
    return self.clients.openWindow(alvo);
  }));
});
