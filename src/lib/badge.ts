// The number on the SHERO icon on the home screen = unread notifications. iPhone (once notifications are allowed) and
// installed apps on computers show the number; Android shows its own dot while a notification is waiting.
// push-sw.js adds to the same count while the app is closed.
export async function setBadge(n: number) {
  try {
    if ('caches' in window) await (await caches.open('shero-badge')).put('/__badge', new Response(String(n)));
    const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    await (n > 0 ? nav.setAppBadge?.(n) : nav.clearAppBadge?.());
  } catch { /* not supported or not allowed */ }
}
