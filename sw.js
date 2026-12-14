// نبّهني: يشتغل في الخلفية حتى والتطبيق مقفل، ويعرض إشعارات الجوال
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data?.text() }; }
  const title = data.title || 'نبّهني';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || 'عندك وثائق تحتاج انتباهك',
    icon: 'icons/icon-192.png',
    badge: 'icons/badge-96.png',
    dir: 'rtl',
    lang: 'ar',
    tag: 'nabbihni',
    renotify: true,
    data: { url: data.url || 'documents.html' }
  }));
});

// الضغط على الإشعار يفتح «وثائقي»
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || 'documents.html', self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.registration.scope)) { await w.focus(); return w.navigate(target); }
    }
    return self.clients.openWindow(target);
  })());
});
