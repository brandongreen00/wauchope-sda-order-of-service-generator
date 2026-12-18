// The browser side of notifications (Cloudflare copy only; reached through dynamic imports).
// Push needs a service worker, the Push API and the Notifications API. On iPhone and iPad they
// exist only in a web app opened from the Home Screen (iOS 16.4 or later; WebKit blog, "Web Push
// for Web Apps on iOS and iPadOS"), so Safari itself is told how to add the app.

export const ZONE_LABELS = { AEDT: 'AEDT (UTC+11)', AEST: 'AEST (UTC+10)' };

function isAppleMobile(nav) {
  return /iPad|iPhone|iPod/.test(nav.userAgent ?? '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
}

function isStandalone(win) {
  return Boolean(win.matchMedia?.('(display-mode: standalone)')?.matches || win.navigator.standalone === true);
}

/**
 * What this browser can do.
 * @returns {'ok' | 'ios-add-to-home-screen' | 'unsupported' | 'denied'}
 */
export function pushSupport(win = window) {
  const nav = win.navigator;
  const has = 'serviceWorker' in nav && 'PushManager' in win && 'Notification' in win;
  if (!has) return isAppleMobile(nav) && !isStandalone(win) ? 'ios-add-to-home-screen' : 'unsupported';
  if (win.Notification.permission === 'denied') return 'denied';
  return 'ok';
}

/** The zone to offer first: the device's own when it is one of the two, else AEDT. */
export function guessZone(now = new Date()) {
  const offset = -now.getTimezoneOffset();
  return offset === 600 ? 'AEST' : 'AEDT';
}

function urlBase64ToBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function call(fetchImpl, url, { method = 'GET', body } = {}) {
  const res = await fetchImpl(url, {
    method,
    redirect: 'manual',
    credentials: 'same-origin',
    headers: body === undefined ? undefined : JSON_HEADERS,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.type === 'opaqueredirect' || res.status === 401 || (res.status >= 300 && res.status < 400)) {
    const err = new Error('signed_out');
    err.code = 'signed_out';
    throw err;
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    // A login page served with 200 is not JSON.
    const err = new Error('signed_out');
    err.code = 'signed_out';
    throw err;
  }
  if (!res.ok) {
    const err = new Error(data?.error ?? `HTTP ${res.status}`);
    err.code = data?.error ?? 'http';
    throw err;
  }
  return data;
}

export function createNotifyClient({ base = '/', fetchImpl = (...a) => fetch(...a), win = typeof window === 'undefined' ? undefined : window } = {}) {
  const api = `${base}api/notify`;
  const nav = win?.navigator;

  // The settings writes go one at a time, at least a second apart: KV takes one write a second to a key.
  let queue = Promise.resolve();
  let lastWrite = 0;
  const serial = (fn) => {
    const run = queue.then(async () => {
      const wait = lastWrite + 1100 - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      try {
        return await fn();
      } finally {
        lastWrite = Date.now();
      }
    });
    queue = run.catch(() => {});
    return run;
  };

  // Kept once known, so a tap on "Turn on" reaches pushManager.subscribe with no await before it.
  let known = null;
  async function registration() {
    await nav.serviceWorker.register(`${base}sw.js`, { scope: base });
    known = await nav.serviceWorker.ready;
    return known;
  }

  return {
    config: () => call(fetchImpl, api),

    /** The service worker's current subscription on this device, or null. Registers the worker. */
    async currentSubscription() {
      const reg = await registration();
      return reg.pushManager.getSubscription();
    },

    /**
     * Must run straight from a tap: Safari allows the permission prompt only from a user gesture
     * (developer.apple.com: "call the push subscription method immediately from the gesture's
     * event handler code"). pushManager.subscribe asks for the permission itself, and gives back
     * the existing subscription when there is one with the same key (Push API, subscribe()).
     */
    async turnOn({ publicKey, settings }) {
      const reg = known ?? (await nav.serviceWorker.ready);
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(publicKey) });
      return serial(() => call(fetchImpl, `${api}/subscription`, { method: 'PUT', body: { subscription: sub.toJSON(), settings } }));
    },

    /** Puts this device's subscription back on the server (it may have been dropped). */
    resync: (sub) => serial(() => call(fetchImpl, `${api}/subscription`, { method: 'PUT', body: { subscription: sub.toJSON() } })),

    async turnOff() {
      const reg = await nav.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) return null;
      const { endpoint } = sub;
      await sub.unsubscribe();
      return serial(() => call(fetchImpl, `${api}/subscription`, { method: 'DELETE', body: { endpoint } }));
    },

    saveSettings: (settings) => serial(() => call(fetchImpl, `${api}/settings`, { method: 'PUT', body: settings })),

    sendTest: () => call(fetchImpl, `${api}/test`, { method: 'POST', body: {} }),
  };
}
