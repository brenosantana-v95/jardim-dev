/* Service worker: só a CASCA do app (HTML, CSS, JS, ícones). Respostas da API nunca passam por aqui
 * (são POST para outra origem) e nada de dado do paciente é guardado.
 * A versão é trocada pelo scripts/publicar-pwa.sh (hash dos arquivos); a troca faz o app mostrar
 * "Nova versão disponível". */
var VERSAO = 'c0bcbe68d2cf';
var CACHE = 'jt-casca-' + VERSAO;
var CASCA = [
  './', 'index.html', 'config.js', 'manifest.webmanifest', 'css/estilos.css',
  'js/api.js', 'js/precarga.js', 'js/app.js', 'js/iniciar.js',
  'js/telas/agenda.js', 'js/telas/pacientes.js', 'js/telas/funcionarios.js', 'js/telas/frequencia.js',
  'js/telas/orcamentos.js', 'js/telas/custohora.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', function (e) {
  /* Sem skipWaiting aqui: a página mostra "Nova versão disponível" e o usuário decide.
   * cache:"reload" fura o cache HTTP do GitHub Pages (max-age=600); senão a versão nova guardaria arquivos velhos. */
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(CASCA.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (nomes) {
    return Promise.all(nomes.filter(function (n) { return n.indexOf('jt-casca-') === 0 && n !== CACHE; })
      .map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('message', function (e) {
  if (e.data && e.data.tipo === 'pular') self.skipWaiting();
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;   // Google (login, fontes) e a API: direto na rede
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) {
    if (hit) return hit;
    if (req.mode === 'navigate') return caches.match('index.html').then(function (h) { return h || fetch(req); });
    return fetch(req);
  }));
});
