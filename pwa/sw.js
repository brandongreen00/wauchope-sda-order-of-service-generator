// The Cloudflare copy's service worker: shows the Worker's push notifications and opens the app
// when one is tapped. It has no fetch handler, so it never caches or changes a page load.
// Safari revokes push permission from a site that receives a push and shows nothing, so every
// push shows a notification (developer.apple.com, "Sending web push notifications in web apps
// and browsers").

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const scope = () => self.registration.scope;

// Only a path inside the app is opened; anything else opens the app's start page.
function appUrl(path) {
  try {
    const url = new URL(typeof path === 'string' ? path : '', scope());
    return url.href.startsWith(scope()) ? url.href : scope();
  } catch {
    return scope();
  }
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Order of Service';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag: typeof data.tag === 'string' ? data.tag : undefined,
      icon: new URL('icons/icon-192.png', scope()).href,
      data: { url: appUrl(data.url) },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = appUrl(event.notification.data?.url);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => w.url.startsWith(scope()) && 'focus' in w);
      return open ? open.focus() : self.clients.openWindow(url);
    }),
  );
});
