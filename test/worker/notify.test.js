import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import worker, { createFetchHandler } from '../../worker/index.js';
import {
  handleNotifyApi, runReadyCheck, runFridayCheck, afterMailStored, zonesAtReminderTime, userKey, readyMessage, reminderMessage,
} from '../../worker/notify.js';
import { b64urlEncode, b64urlDecode, resetPushCaches } from '../../worker/push.js';
import { messageKey } from '../../worker/intake.js';
import { parseRawHeaders } from '../../worker/headers.js';

const ORIGIN = 'https://worship.brandongreen.app';
const EMAIL = 'friend@example.org';
const fixture = (p) => new Uint8Array(readFileSync(new URL(`../fixtures/${p}`, import.meta.url)));
// Sydney summer time (AEDT, UTC+11).
const aedt = (iso, h = 10, m = 0) => Date.parse(`${iso}T00:00:00Z`) + (h * 60 + m) * 60000 - 11 * 3600000;

function makeKv() {
  const store = new Map();
  const toText = (v) => (typeof v === 'string' ? v : new TextDecoder().decode(v));
  return {
    store,
    get: vi.fn(async (k, type) => {
      if (!store.has(k)) return null;
      const v = store.get(k).value;
      if (type === 'arrayBuffer') return typeof v === 'string' ? new TextEncoder().encode(v).buffer : v.slice().buffer;
      return toText(v);
    }),
    put: vi.fn(async (k, value, options = {}) => {
      store.set(k, { value: value instanceof ArrayBuffer ? new Uint8Array(value) : value, options });
    }),
    list: vi.fn(async ({ prefix }) => ({
      keys: [...store.entries()].filter(([k]) => k.startsWith(prefix)).map(([name, v]) => ({ name, metadata: v.options.metadata })),
      list_complete: true,
    })),
  };
}

async function vapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const pub = Uint8Array.from([4, ...b64urlDecode(jwk.x), ...b64urlDecode(jwk.y)]);
  return { VAPID_PUBLIC_KEY: b64urlEncode(pub), VAPID_PRIVATE_KEY: jwk.d };
}

async function subscription(endpoint = 'https://web.push.apple.com/device-1') {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return {
    endpoint,
    keys: { p256dh: b64urlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))), auth: b64urlEncode(crypto.getRandomValues(new Uint8Array(16))) },
  };
}

let env;
let pushes;
const accept = async (url) => {
  pushes.push(url);
  return new Response(null, { status: 201 });
};
const fetchImpl = vi.fn(accept);
beforeEach(async () => {
  resetPushCaches();
  env = { MAIL: makeKv(), ...(await vapidKeys()) };
  pushes = [];
  fetchImpl.mockReset();
  fetchImpl.mockImplementation(accept);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function api(path, { method = 'GET', body, headers = {}, email = EMAIL, envOverride } = {}) {
  const h = { 'Sec-Fetch-Site': 'same-origin', Origin: ORIGIN, ...headers };
  if (body !== undefined && !('Content-Type' in headers)) h['Content-Type'] = 'application/json';
  const request = new Request(`${ORIGIN}${path}`, { method, headers: h, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  return handleNotifyApi(path, request, envOverride ?? env, { ok: true, email }, { fetchImpl });
}
const json = async (res) => ({ status: res.status, body: await res.json() });

async function subscribe(email = EMAIL, settings, endpoint) {
  const sub = await subscription(endpoint);
  const res = await api('/api/notify/subscription', { method: 'PUT', body: { subscription: sub, settings }, email });
  expect(res.status).toBe(200);
  return sub;
}

describe('notify API', () => {
  it('says unavailable, and refuses changes, while the VAPID secrets are missing', async () => {
    const bare = { MAIL: makeKv() };
    expect(await json(await api('/api/notify', { envOverride: bare }))).toEqual({ status: 200, body: { available: false } });
    const r = await api('/api/notify/settings', { method: 'PUT', body: { ready: false }, envOverride: bare });
    expect(r.status).toBe(503);
    expect(bare.MAIL.put).not.toHaveBeenCalled();
  });

  it('gives defaults and the public key to a new user without writing anything', async () => {
    const { status, body } = await json(await api('/api/notify'));
    expect(status).toBe(200);
    expect(body).toEqual({ available: true, publicKey: env.VAPID_PUBLIC_KEY, settings: { ready: true, reminder: true, zone: 'AEDT' }, devices: 0 });
    expect(env.MAIL.put).not.toHaveBeenCalled();
  });

  it('stores a subscription and settings under a hash of the email, never the email', async () => {
    await subscribe(EMAIL, { zone: 'AEST', reminder: false });
    const key = await userKey(EMAIL);
    expect(key).toMatch(/^user:[0-9a-f]{64}$/);
    const saved = env.MAIL.store.get(key);
    expect(saved.value).not.toContain(EMAIL);
    expect(JSON.parse(saved.value)).toMatchObject({ ready: true, reminder: false, zone: 'AEST', subs: [{ endpoint: 'https://web.push.apple.com/device-1' }] });
    expect(saved.options.metadata).toEqual({ ready: true, reminder: false, zone: 'AEST', n: 1 });
    expect(env.MAIL.put).toHaveBeenCalledTimes(1); // one write: subscription and settings together
    expect((await json(await api('/api/notify', { email: 'FRIEND@example.org' }))).body).toMatchObject({ settings: { zone: 'AEST', reminder: false }, devices: 1 });
  });

  it('keeps one entry per endpoint and at most five devices', async () => {
    for (let i = 0; i < 7; i++) await subscribe(EMAIL, undefined, `https://fcm.googleapis.com/fcm/send/d${i}`);
    await subscribe(EMAIL, undefined, 'https://fcm.googleapis.com/fcm/send/d6');
    const subs = JSON.parse(env.MAIL.store.get(await userKey(EMAIL)).value).subs.map((s) => s.endpoint.slice(-2));
    expect(subs).toEqual(['d2', 'd3', 'd4', 'd5', 'd6']);
  });

  it('refuses a bad subscription', async () => {
    const good = await subscription();
    for (const s of [
      { ...good, endpoint: 'https://example.org/collect' },
      { ...good, endpoint: 'http://web.push.apple.com/x' },
      { ...good, keys: { ...good.keys, p256dh: 'abc' } },
      { ...good, keys: { ...good.keys, auth: b64urlEncode(new Uint8Array(4)) } },
      null,
    ]) {
      const r = await api('/api/notify/subscription', { method: 'PUT', body: { subscription: s } });
      expect(await json(r)).toEqual({ status: 400, body: { error: 'bad_subscription' } });
    }
    expect(env.MAIL.put).not.toHaveBeenCalled();
  });

  it('changes settings, checking each value', async () => {
    const ok = await json(await api('/api/notify/settings', { method: 'PUT', body: { ready: false, zone: 'AEST' } }));
    expect(ok).toEqual({ status: 200, body: { available: true, settings: { ready: false, reminder: true, zone: 'AEST' }, devices: 0 } });
    for (const bad of [{ ready: 'yes' }, { zone: 'UTC' }, { zone: 'toString' }, { reminder: 1 }]) {
      expect((await api('/api/notify/settings', { method: 'PUT', body: bad })).status).toBe(400);
    }
  });

  it('forgets a device', async () => {
    const sub = await subscribe();
    const r = await json(await api('/api/notify/subscription', { method: 'DELETE', body: { endpoint: sub.endpoint } }));
    expect(r.body.devices).toBe(0);
  });

  it('refuses cross-site writes, non-JSON bodies, big bodies and wrong methods', async () => {
    const body = { ready: false };
    expect((await api('/api/notify/settings', { method: 'PUT', body, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403);
    expect((await api('/api/notify/settings', { method: 'PUT', body, headers: { 'Sec-Fetch-Site': 'same-site' } })).status).toBe(403);
    expect((await api('/api/notify/settings', { method: 'PUT', body, headers: { Origin: 'https://evil.example.net' } })).status).toBe(403);
    expect((await api('/api/notify/settings', { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain' } })).status).toBe(415);
    expect((await api('/api/notify/settings', { method: 'PUT', body: 'x'.repeat(5000) })).status).toBe(413);
    expect((await api('/api/notify/settings', { method: 'PUT', body: '[1]' })).status).toBe(400);
    expect((await api('/api/notify/settings', { method: 'POST', body })).status).toBe(405);
    expect((await api('/api/notify/test', { method: 'GET' })).status).toBe(405);
    expect((await api('/api/notify/other')).status).toBe(404);
    expect(env.MAIL.put).not.toHaveBeenCalled();
  });

  it('sends a test notification to each of the user\'s devices and drops one that has gone', async () => {
    await subscribe(EMAIL, undefined, 'https://web.push.apple.com/one');
    await subscribe(EMAIL, undefined, 'https://web.push.apple.com/two');
    fetchImpl.mockImplementation(async (url) => new Response(null, { status: url.endsWith('two') ? 410 : 201 }));
    const r = await json(await api('/api/notify/test', { method: 'POST', body: {} }));
    expect(r).toEqual({ status: 200, body: { sent: 1, failed: 1, removed: 1, devices: 1 } });
    expect(JSON.parse(env.MAIL.store.get(await userKey(EMAIL)).value).subs).toHaveLength(1);
  });

  it('says so when a test is asked for with no device', async () => {
    expect(await json(await api('/api/notify/test', { method: 'POST', body: {} }))).toEqual({ status: 409, body: { error: 'no_devices' } });
  });

  it('is reached through the Worker only after the sign-in check, for GET and for writes', async () => {
    const handler = createFetchHandler({ verify: async () => ({ ok: false, reason: 'x' }) });
    const res = await handler(new Request(`${ORIGIN}/api/notify`), { ...env, ASSETS: { fetch: vi.fn() } }, {});
    expect(res.status).toBe(401);
    const signedIn = createFetchHandler({ verify: async () => ({ ok: true, email: EMAIL }) });
    const put = new Request(`${ORIGIN}/api/notify/settings`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' }, body: '{"zone":"AEST"}',
    });
    expect((await signedIn(put, { ...env, ASSETS: { fetch: vi.fn() } }, {})).status).toBe(200);
    // The email API still refuses writes.
    expect((await signedIn(new Request(`${ORIGIN}/api/emails`, { method: 'POST' }), { ...env, ASSETS: { fetch: vi.fn() } }, {})).status).toBe(405);
  });
});

// Saves a fixture as intake would, without its digest.
async function saveMail(file, kind, receivedAtMs) {
  const bytes = fixture(file);
  const key = await messageKey(parseRawHeaders(bytes.buffer), bytes);
  await env.MAIL.put(key, bytes.slice().buffer, { metadata: { kind, receivedAt: new Date(receivedAtMs).toISOString(), subject: 's', date: 'd' } });
  return { key, kind, receivedAt: new Date(receivedAtMs).toISOString(), bytes };
}
const sentMarkers = () => [...env.MAIL.store.keys()].filter((k) => k.startsWith('sent:'));

describe('the "emails are in" check', () => {
  it('tells each user once, when the second of the two emails arrives', async () => {
    await subscribe('a@example.org');
    await subscribe('b@example.org', { ready: false }, 'https://web.push.apple.com/b');
    const bulletin = await saveMail('bulletins/2026-12-12.eml', 'bulletin', aedt('2026-12-09', 20));
    let r = await afterMailStored(bulletin, env, { now: aedt('2026-12-09', 20, 1), fetchImpl });
    expect(r.readiness).toEqual({ sabbath: '2026-12-12', bulletin: true, worship: false, ready: false });
    expect(pushes).toEqual([]);

    const pastor = await saveMail('pastor/1-2026-12-12-opening-before-closing.eml', 'pastor', aedt('2026-12-10', 9));
    r = await afterMailStored(pastor, env, { now: aedt('2026-12-10', 9, 1), fetchImpl });
    expect(r.readiness.ready).toBe(true);
    expect(pushes).toEqual(['https://web.push.apple.com/device-1']); // b@ asked not to be told
    expect(sentMarkers()).toEqual([`sent:ready:2026-12-12:${(await userKey('a@example.org')).slice(5)}`]);
    expect(env.MAIL.store.get(sentMarkers()[0]).options.expirationTtl).toBe(864000);

    // A correction later in the week: no second notification.
    const again = await saveMail('forwarded/owner-inline-forward-of-pastor.eml', 'forward', aedt('2026-12-10', 12));
    await afterMailStored(again, env, { now: aedt('2026-12-10', 12, 1), fetchImpl });
    expect(pushes).toHaveLength(1);
  });

  it('keeps a digest for each stored email, under the mail key\'s hash, without parsing when no one is subscribed', async () => {
    const bulletin = await saveMail('bulletins/2026-12-12.eml', 'bulletin', aedt('2026-12-09', 20));
    const r = await afterMailStored(bulletin, env, { now: aedt('2026-12-09', 20, 1), fetchImpl });
    expect(r).toEqual({ skipped: 'no_users' });
    const digest = env.MAIL.store.get(`digest:${bulletin.key.slice(5)}`);
    expect(digest.options.metadata).toMatchObject({ kind: 'bulletin', d: { bulletin: { thisWeek: { date: '2026-12-12' } } } });
    expect(JSON.stringify(digest.options.metadata).length).toBeLessThan(1024); // KV's metadata limit
  });

  it('does nothing at all without the VAPID secrets', async () => {
    const bare = { MAIL: makeKv() };
    const r = await afterMailStored({ key: `mail:${'a'.repeat(64)}`, kind: 'bulletin', receivedAt: new Date().toISOString(), bytes: fixture('bulletins/2026-12-12.eml') }, bare);
    expect(r).toEqual({ skipped: 'not_configured' });
    expect(bare.MAIL.put).not.toHaveBeenCalled();
    expect(bare.MAIL.list).not.toHaveBeenCalled();
  });

  it('tries again with the next email when no device took the notification', async () => {
    await subscribe();
    await afterMailStored(await saveMail('bulletins/2026-12-12.eml', 'bulletin', aedt('2026-12-09', 20)), env, { now: aedt('2026-12-09', 21), fetchImpl });
    const down = vi.fn(async () => new Response(null, { status: 503 }));
    await afterMailStored(await saveMail('pastor/1-2026-12-12-opening-before-closing.eml', 'pastor', aedt('2026-12-10', 9)), env, { now: aedt('2026-12-10', 9, 1), fetchImpl: down });
    expect(down).toHaveBeenCalledTimes(1);
    expect(sentMarkers()).toEqual([]);
    await runReadyCheck(env, { now: aedt('2026-12-10', 10), fetchImpl });
    expect(pushes).toHaveLength(1);
    expect(sentMarkers()).toHaveLength(1);
  });

  it('runs from the email handler after the email is stored, in waitUntil', async () => {
    await subscribe();
    vi.setSystemTime(new Date(aedt('2026-12-10', 9)));
    try {
      const waits = [];
      const ctx = { waitUntil: (p) => waits.push(p) };
      const fullEnv = {
        ...env,
        INTAKE_MODE: 'verified', INBOUND_ADDRESS: 'intake@example.org', OWNER_ADDRESS: 'owner@example.org',
        BULLETIN_FROM: 'bulletin@send.example.com', PASTOR_FROM: 'pastor@church.example.org',
        BULLETIN_DKIM_DOMAINS: 'send.example.com', PASTOR_DKIM_DOMAINS: 'church.example.org', OWNER_DKIM_DOMAINS: 'example.org',
      };
      const message = (bytes) => ({
        to: 'intake@example.org', from: 'x@example.org', rawSize: bytes.length,
        raw: new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } }),
        setReject: vi.fn(), forward: vi.fn(),
      });
      const realFetch = globalThis.fetch;
      globalThis.fetch = fetchImpl;
      try {
        await worker.email(message(fixture('bulletins/2026-12-12.eml')), fullEnv, ctx);
        await worker.email(message(fixture('pastor/1-2026-12-12-opening-before-closing.eml')), fullEnv, ctx);
        expect(waits).toHaveLength(2);
        await Promise.all(waits);
      } finally {
        globalThis.fetch = realFetch;
      }
      expect(pushes).toEqual(['https://web.push.apple.com/device-1']);
      expect([...env.MAIL.store.keys()].filter((k) => k.startsWith('digest:'))).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Friday morning', () => {
  it('finds the zones whose clock reads Friday 07:xx', () => {
    expect(zonesAtReminderTime(Date.parse('2026-12-17T20:00:00Z'))).toEqual(['AEDT']);
    expect(zonesAtReminderTime(Date.parse('2026-12-17T21:00:00Z'))).toEqual(['AEST']);
    expect(zonesAtReminderTime(Date.parse('2026-12-17T22:00:00Z'))).toEqual([]);
    expect(zonesAtReminderTime(Date.parse('2026-12-10T20:00:00Z'))).toEqual(['AEDT']);
    expect(zonesAtReminderTime(Date.parse('2026-12-16T20:00:00Z'))).toEqual([]); // a Thursday morning
  });

  it('reminds each zone\'s users at their own 07:00, once, naming what is missing', async () => {
    await subscribe('summer@example.org', { zone: 'AEDT' });
    await subscribe('qld@example.org', { zone: 'AEST' }, 'https://web.push.apple.com/qld');
    await subscribe('quiet@example.org', { zone: 'AEDT', reminder: false }, 'https://web.push.apple.com/quiet');
    await saveMail('bulletins/2026-12-12.eml', 'bulletin', aedt('2026-12-09', 20)); // no digest yet: backfilled

    const aedtRun = await runFridayCheck(env, { now: Date.parse('2026-12-10T20:00:00Z'), fetchImpl });
    expect(aedtRun.readiness).toEqual({ sabbath: '2026-12-12', bulletin: true, worship: false, ready: false });
    expect(pushes).toEqual(['https://web.push.apple.com/device-1']);
    expect([...env.MAIL.store.keys()].filter((k) => k.startsWith('digest:'))).toHaveLength(1);

    await runFridayCheck(env, { now: Date.parse('2026-12-10T20:00:00Z'), fetchImpl }); // a repeated run
    await runFridayCheck(env, { now: Date.parse('2026-12-10T21:00:00Z'), fetchImpl });
    expect(pushes).toEqual(['https://web.push.apple.com/device-1', 'https://web.push.apple.com/qld']);
  });

  it('sends the "emails are in" notification instead when both are in and the user was not told', async () => {
    await subscribe();
    await saveMail('bulletins/2026-12-12.eml', 'bulletin', aedt('2026-12-09', 20));
    await saveMail('pastor/1-2026-12-12-opening-before-closing.eml', 'pastor', aedt('2026-12-10', 9));
    const r = await runFridayCheck(env, { now: Date.parse('2026-12-10T20:00:00Z'), fetchImpl });
    expect(r.readiness.ready).toBe(true);
    expect(sentMarkers()[0]).toMatch(/^sent:ready:2026-12-12:/);
  });

  it('does nothing outside reminder time or with no one subscribed', async () => {
    expect(await runFridayCheck(env, { now: Date.parse('2026-12-10T22:00:00Z'), fetchImpl })).toEqual({ skipped: 'not_reminder_time' });
    expect(await runFridayCheck(env, { now: Date.parse('2026-12-10T20:00:00Z'), fetchImpl })).toEqual({ skipped: 'no_users' });
  });

  it('runs from the scheduled handler', async () => {
    const waits = [];
    await worker.scheduled({ cron: '0 20 * * THU', scheduledTime: Date.parse('2026-12-10T20:00:00Z') }, env, { waitUntil: (p) => waits.push(p) });
    expect(waits).toHaveLength(1);
    await Promise.all(waits);
    expect(JSON.parse(console.log.mock.calls.at(-1)[0])).toMatchObject({ kind: 'notify-friday', skipped: 'no_users' });
  });

  it('words the messages', () => {
    expect(readyMessage({ sabbath: '2026-12-19' }).body).toBe('The bulletin and the worship email for Sabbath 19 Dec are in. The form is ready to fill.');
    expect(reminderMessage({ sabbath: '2026-12-19', bulletin: false, worship: true }).body).toBe('No sign yet of the bulletin for Sabbath 19 Dec. You may want to reach out.');
    expect(reminderMessage({ sabbath: '2026-12-19', bulletin: false, worship: false }).body).toBe(
      'No sign yet of the bulletin or the worship email with the hymns for Sabbath 19 Dec. You may want to reach out.',
    );
  });
});
