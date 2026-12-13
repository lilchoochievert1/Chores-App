// Service Worker for Home chores: offline app-shell caching + Web Push notifications.
const CACHE = 'chores-v3';
const SHELL = [
  './',
  './index.html',
  './fb.js',
  './firebase-config.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon.svg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first for same-origin GETs so GitHub Pages updates appear immediately, falling back to cache offline.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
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
