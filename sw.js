/* Guarda o app inteiro no aparelho para abrir sem internet.
   AO PUBLICAR QUALQUER MUDANÇA, AUMENTE O NÚMERO ABAIXO. Sem isso o iPhone continua na versão antiga. */
const VERSAO = 'livros-v3';
const ARQUIVOS = ['./', 'index.html', 'estilo.css', 'sugestoes.js', 'ferramentas.js', 'app.js', 'manifest.webmanifest',
  'atkinson-400.woff2', 'atkinson-700.woff2',
  'icone-180.png', 'icone-192.png', 'icone-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS.map(a => new Request(a, { cache: 'reload' })))));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(l => Promise.all(l.filter(n => n.startsWith('livros-') && n !== VERSAO).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

/* A versão nova só assume quando a usuária toca em "Atualizar agora" (ou fecha e reabre o app). */
self.addEventListener('message', e => { if (e.data === 'ativar') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (!e.request.url.startsWith(self.registration.scope)) return;
  const alvo = e.request.mode === 'navigate' ? 'index.html' : e.request;
  e.respondWith(caches.open(VERSAO).then(c => c.match(alvo, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
