'use strict';

/*
 * mOne Service Worker (hardened)
 * Security guarantees:
 * - Caches ONLY same-origin static app-shell assets with HTTP 200 (res.type === 'basic').
 * - NEVER caches /api/* responses, auth data, cross-origin APIs, or errors.
 * - Cleans up old caches on activation so users never stay stuck on stale code.
 * - Uses network-first for HTML navigation so updates land reliably while staying offline-safe.
 */

const CACHE_NAME = 'mone-shell-v2';
const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './config.js',
  './utils.js',
  './data.js',
  './app.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function isCacheableStaticResponse(response) {
  return Boolean(response && response.ok && response.status === 200 && response.type === 'basic');
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Never intercept or cache cross-origin calls or backend API routes.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return;

  // Network-first for HTML navigations so security/app updates arrive immediately.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isCacheableStaticResponse(response)) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('./index.html').then((cached) => cached || new Response(
          'mOne is offline. Open once online to cache the app shell.',
          { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
        )))
    );
    return;
  }

  // Cache-first strictly for static same-origin assets.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (isCacheableStaticResponse(response)) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => new Response('', { status: 503, statusText: 'Offline' }));
    })
  );
});