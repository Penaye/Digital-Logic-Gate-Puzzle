/**
 * sw.js — Offline-First Service Worker (Cache-First strategy for static assets).
 * Compatible with root hosting and GitHub Pages subdirectory paths (`./...`).
 */

const CACHE_NAME = 'dlgp-static-cache-v3';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './assets/icon-192.svg',
  './assets/icon-512.svg',
  './css/tokens.css',
  './css/layout.css',
  './css/circuit.css',
  './js/main.js',
  './js/engine/gates.js',
  './js/engine/graph.js',
  './js/engine/subcircuit.js',
  './js/engine/evaluator.js',
  './js/data/levels.js',
  './js/data/storage.js',
  './js/sync/crossDeviceSync.js',
  './js/ui/canvas.js',
  './js/ui/pointer.js',
  './js/ui/hud.js',
  './js/ui/editor.js',
  './js/ui/history.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Cache-First strategy for static offline play, populating cache dynamically on miss
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(request)
        .then((networkResponse) => {
          if (
            networkResponse &&
            networkResponse.status === 200 &&
            networkResponse.type === 'basic'
          ) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        })
        .catch(() => {
          if (request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return new Response('Offline', { status: 503 });
        });
    })
  );
});
