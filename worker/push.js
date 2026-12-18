// Web Push from the Worker with WebCrypto only (no dependency):
//   - the message is encrypted for the browser's subscription keys with "aes128gcm"
//     (RFC 8291, Message Encryption for Web Push, on RFC 8188's content coding);
//   - the Worker identifies itself with a VAPID token (RFC 8292): an ES256 JWT for the push
//     service's origin, sent as "Authorization: vapid t=<jwt>, k=<public key>".
// Secrets: VAPID_PUBLIC_KEY (base64url, the 65-byte uncompressed P-256 point) and
// VAPID_PRIVATE_KEY (base64url, the 32-byte private scalar). scripts/generate-vapid-keys.mjs makes both.
// An endpoint is a capability URL: it is never logged, only its host.

const enc = new TextEncoder();

export function b64urlEncode(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(str) {
  const s = String(str ?? '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('not base64url');
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

// HKDF (RFC 5869) with one block of output, which is all RFC 8291 needs (at most 32 bytes).
async function hkdf(salt, ikm, info, length) {
  const prk = await hmac(salt, ikm);
  return (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, length);
}

/** A P-256 public key's JWK coordinates from its 65-byte uncompressed point. */
function pointToJwk(point) {
  if (point.length !== 65 || point[0] !== 4) throw new Error('bad P-256 public key');
  return { kty: 'EC', crv: 'P-256', x: b64urlEncode(point.slice(1, 33)), y: b64urlEncode(point.slice(33, 65)) };
}

export const isUaPublicKey = (bytes) => bytes instanceof Uint8Array && bytes.length === 65 && bytes[0] === 4;

/**
 * Encrypts `plaintext` for one subscription (RFC 8291 section 3.4, one record, rs 4096).
 * `asKeys` and `salt` are for the RFC's worked example in tests; normally both are fresh per message.
 * @returns {Promise<Uint8Array>} the request body: header (salt, rs, keyid) then the ciphertext
 */
export async function encryptPayload(plaintext, { p256dh, auth }, { asKeys, salt } = {}) {
  const uaPublic = b64urlDecode(p256dh);
  const authSecret = b64urlDecode(auth);
  if (!isUaPublicKey(uaPublic) || authSecret.length !== 16) throw new Error('bad subscription keys');
  const data = typeof plaintext === 'string' ? enc.encode(plaintext) : plaintext;
  if (data.length > 3993) throw new Error('payload too large'); // 4096 - 16 (tag) - 1 (delimiter) - 86 (header)

  let asPrivate;
  let asPublic;
  if (asKeys) {
    asPublic = b64urlDecode(asKeys.publicKey);
    asPrivate = await crypto.subtle.importKey('jwk', { ...pointToJwk(asPublic), d: asKeys.privateKey }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  } else {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    asPrivate = pair.privateKey;
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  }
  const saltBytes = salt ? b64urlDecode(salt) : crypto.getRandomValues(new Uint8Array(16));

  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPrivate, 256));
  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const cek = await hkdf(saltBytes, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(saltBytes, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  const key = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const padded = concat(data, new Uint8Array([2])); // 0x02: the last (and only) record
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, key, padded));
  const header = concat(saltBytes, new Uint8Array([0, 0, 0x10, 0]), new Uint8Array([asPublic.length]), asPublic);
  return concat(header, ciphertext);
}

const vapidKeyCache = new Map(); // private key text -> CryptoKey
const jwtCache = new Map(); // audience -> { token, exp }
const JWT_LIFETIME_S = 12 * 3600; // RFC 8292: at most 24 hours
const JWT_REUSE_MARGIN_S = 3600; // Apple: don't refresh the JWT more than once an hour

export function vapidConfigured(env) {
  try {
    return isUaPublicKey(b64urlDecode(env?.VAPID_PUBLIC_KEY)) && b64urlDecode(env?.VAPID_PRIVATE_KEY).length === 32;
  } catch {
    return false;
  }
}

async function signingKey(env) {
  const id = `${env.VAPID_PUBLIC_KEY}|${env.VAPID_PRIVATE_KEY}`;
  let key = vapidKeyCache.get(id);
  if (!key) {
    const jwk = { ...pointToJwk(b64urlDecode(env.VAPID_PUBLIC_KEY)), d: env.VAPID_PRIVATE_KEY };
    key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    vapidKeyCache.set(id, key);
  }
  return key;
}

// The VAPID subject must be a mailto: or https: URL (RFC 8292 section 2.1; Apple refuses
// anything else with BadJwtToken). The app's own address keeps an email out of the repo.
export const DEFAULT_VAPID_SUBJECT = 'https://worship.brandongreen.app';

/** The Authorization header value for a push to `endpoint` (RFC 8292 section 3). */
export async function vapidAuthorization(endpoint, env, now = Date.now()) {
  const aud = new URL(endpoint).origin;
  const nowS = Math.floor(now / 1000);
  const cacheKey = `${env.VAPID_PUBLIC_KEY}|${aud}`;
  const cached = jwtCache.get(cacheKey);
  let token = cached && cached.exp - nowS > JWT_REUSE_MARGIN_S && cached.iat <= nowS ? cached.token : null;
  if (!token) {
    const subject = /^(mailto:|https:)/.test(env.VAPID_SUBJECT ?? '') ? env.VAPID_SUBJECT : DEFAULT_VAPID_SUBJECT;
    const exp = nowS + JWT_LIFETIME_S;
    const head = b64urlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const body = b64urlEncode(enc.encode(JSON.stringify({ aud, exp, sub: subject })));
    // WebCrypto's ECDSA signature is r || s (64 bytes), the form JWS ES256 uses.
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await signingKey(env), enc.encode(`${head}.${body}`));
    token = `${head}.${body}.${b64urlEncode(sig)}`;
    jwtCache.set(cacheKey, { token, exp, iat: nowS });
  }
  return `vapid t=${token}, k=${env.VAPID_PUBLIC_KEY}`;
}

// The push services the Worker will post to. A subscription's endpoint comes from the browser, so
// without this list a signed-in user could make the Worker post to any URL.
// Apple: https://*.push.apple.com (developer.apple.com, "Sending web push notifications in web apps
// and browsers"); Chrome: fcm.googleapis.com; Firefox: updates.push.services.mozilla.com;
// Edge: *.notify.windows.com.
const PUSH_HOSTS = ['push.apple.com', 'fcm.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com'];
const MAX_ENDPOINT = 1024;

export function isAllowedEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > MAX_ENDPOINT) return false;
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

export const endpointHost = (endpoint) => {
  try {
    return new URL(endpoint).hostname;
  } catch {
    return null;
  }
};

/**
 * Sends one notification. `message` is { title, body, url, tag } (the service worker shows it).
 * @returns {Promise<{ok: boolean, status: number, gone: boolean}>} gone: the subscription has
 *   expired or was removed (404/410) and should be forgotten.
 */
export async function sendPush(sub, message, env, { fetchImpl = fetch, ttl = 86400, urgency = 'high', now = Date.now() } = {}) {
  if (!isAllowedEndpoint(sub?.endpoint)) return { ok: false, status: 0, gone: true };
  try {
    const body = await encryptPayload(JSON.stringify(message), sub);
    const res = await fetchImpl(sub.endpoint, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Authorization: await vapidAuthorization(sub.endpoint, env, now),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(ttl),
        Urgency: urgency,
      },
      body,
    });
    const gone = res.status === 404 || res.status === 410;
    return { ok: res.status >= 200 && res.status < 300, status: res.status, gone };
  } catch (err) {
    console.log(JSON.stringify({ kind: 'push-error', host: endpointHost(sub.endpoint), error: String(err?.message ?? err) }));
    return { ok: false, status: 0, gone: false };
  }
}

/** Test seam: forget cached keys and tokens. */
export function resetPushCaches() {
  vapidKeyCache.clear();
  jwtCache.clear();
}
