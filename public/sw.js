const CACHE_VERSION = 'eleve-push-v1';

try {
  importScripts('/push-format.js');
} catch {
  // Sem o arquivo de apoio o push continua funcionando com o formato básico abaixo.
}

/** Só endereços da própria origem; qualquer outra coisa (outro domínio, esquema estranho, URL inválida) volta ao painel. */
function safeTarget(value) {
  try {
    const parsed = new URL(String(value || '/dashboard').replace(/[\u0000-\u001f\u007f]/g, ''), self.location.origin);
    if (parsed.origin !== self.location.origin) return '/dashboard';
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return '/dashboard';
  }
}

// Só a página de 'sem conexão' fica guardada. NENHUM dado autenticado, resposta de API ou página do sistema é guardado (privacidade).
const OFFLINE_CACHE = 'eleve-offline-v1';
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(OFFLINE_CACHE).then((cache) => cache.add('/offline.html')).catch(() => undefined).then(() => self.skipWaiting()));
});
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(async () => (await caches.match('/offline.html')) || Response.error()));
});
self.addEventListener('activate', (event) => event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== OFFLINE_CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim())));

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'ELEVE Gestão Imobiliária', body: event.data?.text?.() || 'Você tem uma nova notificação.' };
  }

  // Texto curto e seguro (título 60, corpo 180, só caminhos internos); sem o arquivo de apoio, vale o formato antigo.
  const format = self.elevePushFormat;
  if (format) {
    const { title, options } = format.normalizePayload(payload);
    event.waitUntil(self.registration.showNotification(title, options));
    return;
  }

  const title = payload.title || 'ELEVE Gestão Imobiliária';
  const body = payload.body || 'Você tem uma nova notificação.';
  const url = payload.url || payload.path || '/dashboard';
  const tag = payload.tag || `eleve-${Date.now()}`;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: payload.icon || '/favicon.png',
      badge: payload.badge || '/favicon.png',
      tag,
      renotify: true,
      requireInteraction: Boolean(payload.requireInteraction),
      data: { url: safeTarget(url) },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = safeTarget(event.notification.data?.url);

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((client) => 'focus' in client && client.url.startsWith(self.location.origin));
      // Quem está na versão mobile (/mobile) continua nela ao tocar na notificação.
      const inMobile = existing ? new URL(existing.url).pathname.startsWith('/mobile') : false;
      const parsed = new URL(targetUrl, self.location.origin);
      if (inMobile && !parsed.pathname.startsWith('/mobile')) parsed.pathname = '/mobile' + (parsed.pathname === '/' ? '' : parsed.pathname);
      const absoluteUrl = parsed.href;
      if (existing) {
        return existing.focus().then(() => existing.navigate(absoluteUrl));
      }
      return self.clients.openWindow(absoluteUrl);
    }),
  );
});

self.addEventListener('pushsubscriptionchange', () => {
  // Browsers differ on support for this event. The application re-syncs the
  // subscription whenever an authenticated page is opened.
});

void CACHE_VERSION;
