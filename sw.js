// sw.js - Service Worker para PWA (PC, Mobile e Tablet) com suporte offline e atualização segura
const CACHE_VERSION = 'gaia-dominium-v2';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './style.css',
  './design-overrides.css',
  './assets/icons/favicon-32.png',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-192.png',
  './assets/icons/icon-maskable-512.png',
  './assets/images/gaia-inicio.png',
  './assets/images/gaia_mapa.webp',
  './assets/images/gaia-capa.png',
  './assets/images/logo_gaia_dominium.webp',
  './assets/images/faccao_verde.webp',
  './assets/images/faccao_verde_icone.webp',
  './assets/images/faccao_azul.webp',
  './assets/images/faccao_azul_icone.webp',
  './assets/images/faccao_vermelha.webp',
  './assets/images/faccao_vermelha_icone.webp',
  './assets/images/faccao_amarela.webp',
  './assets/images/faccao_amarela_icone.webp',
  './js/main.js',
  './js/ai/ai-system.js',
  './js/logic/game-logic.js',
  './js/logic/logic-actions.js',
  './js/logic/logic-ai-coordinator.js',
  './js/logic/logic-dispute.js',
  './js/logic/logic-factions.js',
  './js/logic/logic-negotiation.js',
  './js/logic/logic-turn.js',
  './js/logic/turn-phase-manager.js',
  './js/state/game-config.js',
  './js/state/game-state.js',
  './js/ui/icons.js',
  './js/ui/ui-ai-blocking.js',
  './js/ui/ui-ai-feedback.js',
  './js/ui/ui-dispute.js',
  './js/ui/ui-footer-manager.js',
  './js/ui/ui-game.js',
  './js/ui/ui-manager.js',
  './js/ui/ui-mobile.js',
  './js/ui/ui-modals.js',
  './js/ui/ui-negotiation.js',
  './js/ui/ui-players.js',
  './js/ui/ui-region-renderer.js',
  './js/ui/ui-sidebar-manager.js',
  './js/utils/game-manual.js',
  './js/utils/pwa-manager.js',
  './js/utils/utils.js'
];
const CDN_ASSETS = [
  'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap',
  'https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css',
  'https://cdn.jsdelivr.net/npm/tailwindcss@2.2.19/dist/tailwind.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/animate.css/4.1.1/animate.min.css'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);

    // Install only when the local shell and its required CDN styles are cached.
    await cache.addAll([...CORE_ASSETS, ...CDN_ASSETS]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_VERSION)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isSameOrigin = url.origin === self.location.origin;
  const isVideo = url.pathname.endsWith('.mp4') || request.destination === 'video';

  // Não cachear streams parciais (HTTP 206) de vídeo
  if (isVideo || request.headers.has('range')) {
    return;
  }

  // Navegação e arquivos de código/estilo locais: Network-first com fallback para cache offline
  if (request.mode === 'navigate' || (isSameOrigin && /\.(html|js|css|webmanifest)$/i.test(url.pathname))) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          if (request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return Response.error();
        })
    );
    return;
  }

  // Assets estáticos (imagens, ícones, CDNs de estilo/fonte): Stale-While-Revalidate
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
            const copy = networkResponse.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});
