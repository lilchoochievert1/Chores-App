// Service Worker for Home chores: offline app-shell caching + Web Push notifications.
const CACHE = 'chores-v5';
const SDK_CACHE = 'chores-sdk-v1';
const FB_VER = '10.12.2';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './rules.js',
  './app.js',
  './fb.js',
  './firebase-config.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon.svg'
];
const SDK_URLS = [
  `https://www.gstatic.com/firebasejs/${FB_VER}/firebase-app.js`,
  `https://www.gstatic.com/firebasejs/${FB_VER}/firebase-auth.js`,
  `https://www.gstatic.com/firebasejs/${FB_VER}/firebase-firestore.js`
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    Promise.all([
      caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))),
      // Pre-warm core Firebase SDK entrypoints (best-effort so offline/flaky installs still succeed).
      caches.open(SDK_CACHE).then((c) => Promise.allSettled(SDK_URLS.map((u) => c.add(u))))
    ]).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SDK_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const isCacheableAsset = (url) =>
  (url.origin === 'https://www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) ||
  url.origin === 'https://fonts.googleapis.com' ||
  url.origin === 'https://fonts.gstatic.com';

// Network-first for same-origin GETs so GitHub Pages updates appear immediately, falling back to cache offline.
// Cache-first for immutable versioned Firebase SDK modules and Google Fonts so the PWA boots offline.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (isCacheableAsset(url)) {
    e.respondWith(
      caches.open(SDK_CACHE).then((c) =>
        c.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
          if (res && (res.ok || res.type === 'opaque')) c.put(e.request, res.clone());
          return res;
        }))
      )
    );
    return;
  }
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    // no-cache: always check for a newer copy, so the page and its scripts never get out of step.
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((m) => m || (e.request.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});

self.addEventListener('push', (e) => {
  let payload = {};
  try { payload = e.data ? e.data.json() : {}; } catch (_) { payload = { notification: { body: e.data?.text() } }; }
  const n = payload.notification || {};
  const d = payload.data || {};
  const title = n.title || d.title || 'Home chores';
  const body = n.body || d.body || 'You have a chore reminder';
  const url = d.url || './#today';
  e.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: './icon-192.png',
      badge: './icon-192.png',
      tag: d.tag || 'home-chores',
      data: { url },
      // Shown on Android and desktop; iPhones ignore these, so tapping opens the same choices in the app.
      actions: d.taskId ? [{ action: 'done', title: 'Done' }, { action: 'snooze', title: 'Snooze 1 hr' }] : []
    })
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  let target = new URL(e.notification.data?.url || './#today', self.location.href).href;
  if (e.action && target.includes('#task=')) target += `&do=${e.action}`;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && 'focus' in c) {
          c.postMessage({ type: 'open', url: target });
          return c.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
