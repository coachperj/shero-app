// Shows SHERO push notifications and opens the right screen when tapped.
// Number on the app icon. The count is kept in a small cache so it also goes up while the app is closed;
// the app sets the exact unread number when it opens (src/lib/badge.ts).
async function addBadge() {
  if (!self.navigator.setAppBadge) return;
  try {
    const c = await caches.open('shero-badge'); const r = await c.match('/__badge');
    const n = (r ? Number(await r.text()) || 0 : 0) + 1;
    await c.put('/__badge', new Response(String(n))); await self.navigator.setAppBadge(n);
  } catch { /* not allowed on this device */ }
}
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(Promise.all([addBadge(), self.registration.showNotification(d.title || 'SHERO', { body: d.body || '', icon: '/icon-192.png', badge: '/badge-96.png', data: { url: d.url || '/' } })]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data && e.notification.data.url || '/';
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) { c.navigate(url); return c.focus(); }
    return clients.openWindow(url);
  }));
});
