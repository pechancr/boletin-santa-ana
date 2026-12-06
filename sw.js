/* ¡Diay! Santa Ana — service worker. Lo genera plantilla/generar.py. */
var VERSION = 'diay-20261205212941';
var PRECARGA = ["/", "/ediciones/", "/assets/boletin.css?v=ae59c392", "/assets/boletin.js?v=c6c8c37f", "/assets/logo-claro.png", "/assets/logo-oscuro.png", "/assets/icono-192.png", "/assets/fuentes/anton-latin-ext.woff2", "/assets/fuentes/anton-latin.woff2", "/assets/fuentes/inter-latin-ext.woff2", "/assets/fuentes/inter-latin.woff2", "/assets/fuentes/newsreader-italica-latin-ext.woff2", "/assets/fuentes/newsreader-italica-latin.woff2", "/assets/fuentes/newsreader-latin-ext.woff2", "/assets/fuentes/newsreader-latin.woff2", "/ediciones/2026-12/", "/ediciones/2026-12/desde-los-barrios.html", "/ediciones/2026-12/desde-el-concejo.html", "/ediciones/2026-12/otros-territorios.html", "/ediciones/2026-12/entrevista-del-mes.html", "/ediciones/2026-12/sabias-que.html", "/ediciones/2026-12/opinion.html", "/ediciones/2026-12/opinion-otro-camino.html", "/ediciones/2026-12/servicio-comunal.html", "/ediciones/2026-12/servicio-comunal-bienestar-animal.html", "/ediciones/2026-12/servicio-comunal-regalos.html", "/ediciones/2026-12/servicio-comunal-pisav.html", "/ediciones/2026-12/en-alianza.html", "/ediciones/2026-12/agenda.html"];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    return Promise.all(PRECARGA.map(function (u) { return c.add(u).catch(function () {}); }));
  }));
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (claves) {
    return Promise.all(claves.filter(function (k) { return k !== VERSION; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

/* Primero la red; sin conexion, la copia. Solo lo del propio sitio. */
self.addEventListener('fetch', function (e) {
  var r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  /* Una pagina se guarda sin lo que va despues del «?»: cada enlace compartido
     trae su etiqueta (?utm_source=...) y guardaba una copia distinta de la misma nota. */
  var clave = r.mode === 'navigate' ? r.url.split('?')[0].split('#')[0] : r;
  e.respondWith(fetch(r).then(function (resp) {
    if (resp.ok) {
      var copia = resp.clone();
      caches.open(VERSION).then(function (c) { c.put(clave, copia); });
    }
    return resp;
  }).catch(function () {
    return caches.match(r, { ignoreSearch: true }).then(function (guardada) {
      return guardada || (r.mode === 'navigate' ? caches.match('/') : undefined);
    });
  }));
});
