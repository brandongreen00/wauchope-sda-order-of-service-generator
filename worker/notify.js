// Notifications: per-user settings and push subscriptions, the "emails are in" check run after an
// email is stored, and Friday morning's reminder (a Cron Trigger). Off entirely until the VAPID
// secrets are set: the API says { available: false } and nothing runs.
//
// KV (binding MAIL):
//   user:<sha256 of the sign-in email>  JSON { v, ready, reminder, zone, subs: [{ endpoint, p256dh, auth, at }] },
//                                       metadata { ready, reminder, zone, n } so one list finds who to tell
//   sent:<ready|reminder>:<sabbath>:<user hash>  "1" for 10 days: each notification at most once per
//                                       user per Sabbath
// The sign-in email itself is never stored.
import { sabbathReadiness } from '../src/prefill/readiness.js';
import { loadDigestItems, digestMail, storeDigest } from './digest.js';
import { sendPush, vapidConfigured, isAllowedEndpoint, b64urlDecode, isUaPublicKey, endpointHost } from './push.js';
import { PREFIX, jsonResponse } from './routing.js';

// The two zones a user can pick and their offsets from UTC. The Friday reminder goes at 07:00 in
// the user's zone: 20:00 UTC Thursday for AEDT, 21:00 UTC Thursday for AEST (wrangler.jsonc's crons).
export const ZONES = { AEST: 10, AEDT: 11 };
export const DEFAULT_ZONE = 'AEDT';
export const REMINDER_HOUR = 7;
const FRIDAY = 5;
const MAX_DEVICES = 5;
const MARKER_TTL = 10 * 86400;
const MAX_BODY = 4096;
const BACKFILL = 3;

const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
export async function userKey(email) {
  return `user:${hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(email).trim().toLowerCase())))}`;
}

const defaults = () => ({ v: 1, ready: true, reminder: true, zone: DEFAULT_ZONE, subs: [] });
const settingsOf = (u) => ({ ready: u.ready, reminder: u.reminder, zone: u.zone });

async function readUser(env, key) {
  const raw = await env.MAIL.get(key);
  if (raw == null) return null;
  try {
    const u = JSON.parse(raw);
    return { ...defaults(), ...u, subs: Array.isArray(u.subs) ? u.subs : [] };
  } catch {
    return null;
  }
}

async function writeUser(env, key, user) {
  await env.MAIL.put(key, JSON.stringify(user), {
    metadata: { ready: user.ready, reminder: user.reminder, zone: user.zone, n: user.subs.length },
  });
}

async function listUsers(env) {
  const out = [];
  let cursor;
  for (let page = 0; page < 3; page++) {
    const res = await env.MAIL.list(cursor ? { prefix: 'user:', cursor } : { prefix: 'user:' });
    for (const k of res.keys) out.push({ key: k.name, meta: k.metadata ?? {} });
    if (res.list_complete !== false || !res.cursor) break;
    cursor = res.cursor;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Messages

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const label = (iso) => {
  const [, m, d] = iso.split('-').map(Number);
  return `Sabbath ${d} ${SHORT_MONTHS[m - 1]}`;
};

export function readyMessage(r) {
  return {
    title: 'Order of Service: emails are in',
    body: `The bulletin and the worship email for ${label(r.sabbath)} are in. The form is ready to fill.`,
    url: '/',
    tag: `ready-${r.sabbath}`,
  };
}

export function reminderMessage(r) {
  const missing = [!r.bulletin && 'the bulletin', !r.worship && 'the worship email with the hymns'].filter(Boolean).join(' or ');
  return {
    title: 'Order of Service: still waiting',
    body: `No sign yet of ${missing} for ${label(r.sabbath)}. You may want to reach out.`,
    url: '/',
    tag: `reminder-${r.sabbath}`,
  };
}

export const testMessage = () => ({
  title: 'Order of Service: test',
  body: 'Notifications are working on this device.',
  url: '/',
  tag: 'test',
});

// ---------------------------------------------------------------------------
// Sending

async function deliver(env, key, message, opts) {
  const user = await readUser(env, key);
  if (!user || !user.subs.length) return { sent: 0, failed: 0, removed: 0 };
  let sent = 0;
  let failed = 0;
  const keep = [];
  for (const sub of user.subs) {
    const r = await sendPush(sub, message, env, opts);
    if (r.ok) sent += 1;
    else {
      failed += 1;
      console.log(JSON.stringify({ kind: 'push-failed', host: endpointHost(sub.endpoint), status: r.status, gone: r.gone }));
    }
    if (!r.gone) keep.push(sub);
  }
  const removed = user.subs.length - keep.length;
  if (removed) await writeUser(env, key, { ...user, subs: keep });
  return { sent, failed, removed };
}

// At most once per user per Sabbath: the marker is written only once a device has taken it, so a
// failed send is tried again by the next email or the Friday run.
async function notifyOnce(env, kind, sabbath, key, message, opts) {
  const marker = `sent:${kind}:${sabbath}:${key.slice('user:'.length)}`;
  if ((await env.MAIL.get(marker)) != null) return { already: true };
  const r = await deliver(env, key, message, opts);
  if (r.sent > 0) await env.MAIL.put(marker, '1', { expirationTtl: MARKER_TTL });
  return r;
}

/**
 * After an email is stored: tell everyone who asked, once, when the bulletin and the worship email
 * for the coming Sabbath are both in. Parses nothing unless someone is waiting to be told.
 */
export async function runReadyCheck(env, { now = Date.now(), fresh = null, fetchImpl } = {}) {
  if (!vapidConfigured(env)) return { skipped: 'not_configured' };
  const users = (await listUsers(env)).filter((u) => u.meta.ready && u.meta.n > 0);
  if (!users.length) return { skipped: 'no_users' };
  const readiness = sabbathReadiness(await loadDigestItems(env, { now, fresh }), new Date(now));
  if (!readiness.ready) return { readiness };
  const results = [];
  for (const u of users) {
    results.push(await notifyOnce(env, 'ready', readiness.sabbath, u.key, readyMessage(readiness), { fetchImpl, ttl: 2 * 86400, now }));
  }
  return { readiness, results };
}

/** The zones in which `now` is Friday, 07:00 to 07:59. */
export function zonesAtReminderTime(now) {
  return Object.entries(ZONES)
    .filter(([, offset]) => {
      const local = new Date(now + offset * 3600000);
      return local.getUTCDay() === FRIDAY && local.getUTCHours() === REMINDER_HOUR;
    })
    .map(([zone]) => zone);
}

/**
 * Friday 07:00 in a zone: remind that zone's users if the bulletin or the worship email for
 * tomorrow is missing. If both are in, anyone not yet told gets the "emails are in" notification
 * instead (a backstop for a check that failed when the email arrived).
 */
export async function runFridayCheck(env, { now = Date.now(), fetchImpl } = {}) {
  if (!vapidConfigured(env)) return { skipped: 'not_configured' };
  const zones = zonesAtReminderTime(now);
  if (!zones.length) return { skipped: 'not_reminder_time' };
  const users = (await listUsers(env)).filter(
    (u) => u.meta.n > 0 && zones.includes(u.meta.zone ?? DEFAULT_ZONE) && (u.meta.ready || u.meta.reminder),
  );
  if (!users.length) return { skipped: 'no_users' };
  const readiness = sabbathReadiness(await loadDigestItems(env, { now, backfill: BACKFILL }), new Date(now));
  const results = [];
  for (const u of users) {
    if (readiness.ready && u.meta.ready) {
      results.push(await notifyOnce(env, 'ready', readiness.sabbath, u.key, readyMessage(readiness), { fetchImpl, ttl: 2 * 86400, now }));
    } else if (!readiness.ready && u.meta.reminder) {
      results.push(await notifyOnce(env, 'reminder', readiness.sabbath, u.key, reminderMessage(readiness), { fetchImpl, ttl: 12 * 3600, now }));
    }
  }
  return { zones, readiness, results };
}

/**
 * Called by intake once an email is stored ({ key, kind, receivedAt, bytes }): keeps its digest and
 * runs the ready check. Does nothing while notifications are not configured.
 */
export async function afterMailStored(rec, env, { now = Date.now(), fetchImpl } = {}) {
  if (!vapidConfigured(env)) return { skipped: 'not_configured' };
  const digest = await digestMail(rec.bytes);
  await storeDigest(env, rec.key, rec, digest);
  const fresh = { id: rec.key.slice('mail:'.length), kind: rec.kind, receivedAt: rec.receivedAt, digest };
  return runReadyCheck(env, { now, fresh, fetchImpl });
}

// ---------------------------------------------------------------------------
// API: /api/notify (GET), /api/notify/settings (PUT), /api/notify/subscription (PUT, DELETE),
// /api/notify/test (POST). Reached only after the Access check; `auth.email` is the signed-in user.

const BASE = `${PREFIX}/api/notify`;
export const isNotifyPath = (path) => path === BASE || path.startsWith(`${BASE}/`);

function checkWrite(request) {
  // Same-origin only: browsers send Sec-Fetch-Site and Origin on these requests, and a JSON
  // body makes any cross-origin attempt a CORS preflight, which this Worker never answers.
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin') return 'cross_site';
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return 'cross_site';
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') ?? '')) return 'bad_content_type';
  return null;
}

async function readJson(request) {
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY) return { error: 'too_large' };
  const text = await request.text();
  if (text.length > MAX_BODY) return { error: 'too_large' };
  if (!text) return { value: {} };
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? { value } : { error: 'bad_json' };
  } catch {
    return { error: 'bad_json' };
  }
}

function applySettings(user, s) {
  if (s == null) return null;
  if (typeof s !== 'object') return 'bad_settings';
  const next = { ...user };
  if ('ready' in s) {
    if (typeof s.ready !== 'boolean') return 'bad_settings';
    next.ready = s.ready;
  }
  if ('reminder' in s) {
    if (typeof s.reminder !== 'boolean') return 'bad_settings';
    next.reminder = s.reminder;
  }
  if ('zone' in s) {
    if (!Object.hasOwn(ZONES, s.zone)) return 'bad_settings';
    next.zone = s.zone;
  }
  Object.assign(user, next);
  return null;
}

function validSubscription(sub) {
  if (!sub || typeof sub !== 'object' || !isAllowedEndpoint(sub.endpoint)) return null;
  const { p256dh, auth } = sub.keys ?? {};
  try {
    if (!isUaPublicKey(b64urlDecode(p256dh)) || b64urlDecode(auth).length !== 16) return null;
  } catch {
    return null;
  }
  return { endpoint: sub.endpoint, p256dh, auth };
}

const view = (user) => ({ available: true, settings: settingsOf(user), devices: user.subs.length });

export async function handleNotifyApi(path, request, env, auth, { fetchImpl } = {}) {
  const sub = path.slice(BASE.length);
  const routes = { '': ['GET'], '/settings': ['PUT'], '/subscription': ['PUT', 'DELETE'], '/test': ['POST'] };
  const allowed = routes[sub];
  if (!allowed) return jsonResponse({ error: 'not_found' }, 404);
  if (!allowed.includes(request.method)) return jsonResponse({ error: 'method_not_allowed' }, 405, { Allow: allowed.join(', ') });

  const configured = vapidConfigured(env);
  if (request.method === 'GET') {
    if (!configured) return jsonResponse({ available: false });
    const user = (await readUser(env, await userKey(auth.email))) ?? defaults();
    return jsonResponse({ ...view(user), publicKey: env.VAPID_PUBLIC_KEY });
  }

  const refused = checkWrite(request);
  if (refused) return jsonResponse({ error: refused }, refused === 'cross_site' ? 403 : 415);
  if (!configured) return jsonResponse({ error: 'not_configured' }, 503);
  const body = await readJson(request);
  if (body.error) return jsonResponse({ error: body.error }, body.error === 'too_large' ? 413 : 400);

  const key = await userKey(auth.email);
  const user = (await readUser(env, key)) ?? defaults();

  if (sub === '/test') {
    if (!user.subs.length) return jsonResponse({ error: 'no_devices' }, 409);
    const r = await deliver(env, key, testMessage(), { fetchImpl, ttl: 300 });
    return jsonResponse({ ...r, devices: user.subs.length - r.removed });
  }

  if (sub === '/settings') {
    const bad = applySettings(user, body.value);
    if (bad) return jsonResponse({ error: bad }, 400);
    await writeUser(env, key, user);
    return jsonResponse(view(user));
  }

  // /subscription
  if (request.method === 'DELETE') {
    const endpoint = body.value.endpoint;
    const before = user.subs.length;
    user.subs = user.subs.filter((s) => s.endpoint !== endpoint);
    if (user.subs.length !== before) await writeUser(env, key, user);
    return jsonResponse(view(user));
  }
  const subscription = validSubscription(body.value.subscription);
  if (!subscription) return jsonResponse({ error: 'bad_subscription' }, 400);
  const bad = applySettings(user, body.value.settings);
  if (bad) return jsonResponse({ error: bad }, 400);
  // Newest last; the same endpoint replaces its old keys; at most MAX_DEVICES (the oldest go).
  user.subs = [...user.subs.filter((s) => s.endpoint !== subscription.endpoint), { ...subscription, at: new Date().toISOString() }].slice(-MAX_DEVICES);
  await writeUser(env, key, user);
  return jsonResponse(view(user));
}

/** One log line for a run of a check, with no user detail. */
export function logRun(kind, result) {
  const sent = (result?.results ?? []).reduce((n, r) => n + (r.sent ?? 0), 0);
  console.log(JSON.stringify({ kind, skipped: result?.skipped ?? null, zones: result?.zones ?? null, readiness: result?.readiness ?? null, users: result?.results?.length ?? 0, sent }));
}
