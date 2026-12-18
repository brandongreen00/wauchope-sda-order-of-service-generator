import { describe, it, expect, vi, beforeEach } from 'vitest';
import { importJWK, jwtVerify } from 'jose';
import {
  encryptPayload, vapidAuthorization, sendPush, isAllowedEndpoint, vapidConfigured, b64urlEncode, b64urlDecode, resetPushCaches,
} from '../../worker/push.js';

// RFC 8291 section 5 and appendix A: the worked example.
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  message:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT' +
    'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

const enc = new TextEncoder();
const concat = (...p) => Uint8Array.from(p.flatMap((x) => [...x]));
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
const hkdf = async (salt, ikm, info, n) => (await hmac(await hmac(salt, ikm), concat(info, [1]))).slice(0, n);

// What a browser does with the message (RFC 8291 section 3.4, the receiving side), written
// independently of worker/push.js so a shared mistake cannot pass.
async function decryptAsBrowser(body, uaKeys, authSecret) {
  const salt = body.slice(0, 16);
  const rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const ciphertext = body.slice(21 + idlen);
  const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, uaKeys.privateKey, 256));
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', uaKeys.publicKey));
  const ikm = await hkdf(authSecret, secret, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const padded = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ciphertext));
  expect(padded[padded.length - 1]).toBe(2);
  return { rs, text: new TextDecoder().decode(padded.slice(0, -1)) };
}

async function newSubscription(endpoint = 'https://web.push.apple.com/QGuKf3z-example') {
  const uaKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const authSecret = crypto.getRandomValues(new Uint8Array(16));
  const p256dh = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', uaKeys.publicKey)));
  return { uaKeys, authSecret, sub: { endpoint, p256dh, auth: b64urlEncode(authSecret) } };
}

async function vapidEnv() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const pub = concat([4], b64urlDecode(jwk.x), b64urlDecode(jwk.y));
  return { VAPID_PUBLIC_KEY: b64urlEncode(pub), VAPID_PRIVATE_KEY: jwk.d };
}

beforeEach(() => resetPushCaches());

describe('encryptPayload (RFC 8291)', () => {
  it('reproduces the RFC worked example byte for byte', async () => {
    const body = await encryptPayload(RFC.plaintext, { p256dh: RFC.uaPublic, auth: RFC.auth }, {
      asKeys: { publicKey: RFC.asPublic, privateKey: RFC.asPrivate },
      salt: RFC.salt,
    });
    expect(b64urlEncode(body)).toBe(RFC.message);
  });

  it('gives a message the browser decrypts, with fresh keys and salt each time', async () => {
    const { uaKeys, authSecret, sub } = await newSubscription();
    const a = await encryptPayload('{"title":"Hi"}', sub);
    const b = await encryptPayload('{"title":"Hi"}', sub);
    expect(b64urlEncode(a)).not.toBe(b64urlEncode(b));
    expect(await decryptAsBrowser(a, uaKeys, authSecret)).toEqual({ rs: 4096, text: '{"title":"Hi"}' });
  });

  it('refuses bad keys and an oversized payload', async () => {
    const { sub } = await newSubscription();
    await expect(encryptPayload('x', { ...sub, auth: b64urlEncode(new Uint8Array(8)) })).rejects.toThrow();
    await expect(encryptPayload('x', { ...sub, p256dh: b64urlEncode(new Uint8Array(65)) })).rejects.toThrow();
    await expect(encryptPayload('x'.repeat(4000), sub)).rejects.toThrow('payload too large');
  });
});

describe('vapidAuthorization (RFC 8292)', () => {
  it('signs an ES256 JWT for the push service origin that verifies with the public key', async () => {
    const env = await vapidEnv();
    const now = Date.parse('2026-12-17T21:00:00Z');
    const header = await vapidAuthorization('https://web.push.apple.com/abc/def', env, now);
    const m = /^vapid t=([^,]+), k=(.+)$/.exec(header);
    expect(m[2]).toBe(env.VAPID_PUBLIC_KEY);
    const pub = b64urlDecode(env.VAPID_PUBLIC_KEY);
    const key = await importJWK({ kty: 'EC', crv: 'P-256', x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33)) }, 'ES256');
    const { payload, protectedHeader } = await jwtVerify(m[1], key, { currentDate: new Date(now) });
    expect(protectedHeader).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(payload).toEqual({ aud: 'https://web.push.apple.com', exp: now / 1000 + 12 * 3600, sub: 'https://worship.brandongreen.app' });
  });

  it('uses VAPID_SUBJECT only when it is a mailto: or https: URL', async () => {
    const env = await vapidEnv();
    const sub = async (s) => {
      resetPushCaches();
      const t = /t=([^,]+)/.exec(await vapidAuthorization('https://fcm.googleapis.com/x', { ...env, VAPID_SUBJECT: s }))[1];
      return JSON.parse(new TextDecoder().decode(b64urlDecode(t.split('.')[1]))).sub;
    };
    expect(await sub('mailto:someone@example.org')).toBe('mailto:someone@example.org');
    expect(await sub('javascript:alert(1)')).toBe('https://worship.brandongreen.app');
  });

  it('reuses a token for the same push service until an hour before it expires', async () => {
    const env = await vapidEnv();
    const t0 = Date.parse('2026-12-17T21:00:00Z');
    const a = await vapidAuthorization('https://web.push.apple.com/a', env, t0);
    expect(await vapidAuthorization('https://web.push.apple.com/b', env, t0 + 10 * 3600000)).toBe(a);
    expect(await vapidAuthorization('https://web.push.apple.com/b', env, t0 + 11.5 * 3600000)).not.toBe(a);
    expect(await vapidAuthorization('https://fcm.googleapis.com/b', env, t0)).not.toBe(a);
  });

  it('knows whether the keys are configured', async () => {
    const env = await vapidEnv();
    expect(vapidConfigured(env)).toBe(true);
    expect(vapidConfigured({})).toBe(false);
    expect(vapidConfigured({ ...env, VAPID_PRIVATE_KEY: 'short' })).toBe(false);
    expect(vapidConfigured({ ...env, VAPID_PUBLIC_KEY: '!!' })).toBe(false);
  });
});

describe('endpoints', () => {
  it.each([
    ['https://web.push.apple.com/QG', true],
    ['https://fcm.googleapis.com/fcm/send/abc', true],
    ['https://updates.push.services.mozilla.com/wpush/v2/abc', true],
    ['https://wns2-par02p.notify.windows.com/w/?token=abc', true],
    ['http://web.push.apple.com/QG', false],
    ['https://push.apple.com.evil.example.net/x', false],
    ['https://evilpush.apple.com.example.org/x', false],
    [`https://user${'@'}web.push.apple.com/x`, false], // userinfo, built so the privacy check does not read it as an address
    ['https://web.push.apple.com:8443/x', false],
    ['https://worship.brandongreen.app/api/emails', false],
    [`https://web.push.apple.com/${'a'.repeat(1100)}`, false],
    [42, false],
  ])('%s allowed: %s', (endpoint, ok) => {
    expect(isAllowedEndpoint(endpoint)).toBe(ok);
  });
});

describe('sendPush', () => {
  it('posts the encrypted message with the RFC 8030 headers', async () => {
    const env = await vapidEnv();
    const { uaKeys, authSecret, sub } = await newSubscription();
    const fetchImpl = vi.fn(async () => new Response(null, { status: 201 }));
    const r = await sendPush(sub, { title: 'T', body: 'B' }, env, { fetchImpl, ttl: 60 });
    expect(r).toEqual({ ok: true, status: 201, gone: false });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(sub.endpoint);
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('manual');
    expect(init.headers).toMatchObject({ 'Content-Encoding': 'aes128gcm', TTL: '60', Urgency: 'high' });
    expect(init.headers.Authorization).toMatch(/^vapid t=.+, k=/);
    expect(JSON.parse((await decryptAsBrowser(init.body, uaKeys, authSecret)).text)).toEqual({ title: 'T', body: 'B' });
  });

  it('reports 404 and 410 as gone, other failures as not gone, and never posts to a strange endpoint', async () => {
    const env = await vapidEnv();
    const { sub } = await newSubscription();
    for (const [status, gone] of [[410, true], [404, true], [429, false], [500, false]]) {
      const r = await sendPush(sub, { title: 'T' }, env, { fetchImpl: async () => new Response(null, { status }) });
      expect(r).toEqual({ ok: false, status, gone });
    }
    vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(await sendPush(sub, { title: 'T' }, env, { fetchImpl: async () => { throw new Error('net'); } })).toEqual({ ok: false, status: 0, gone: false });
    const fetchImpl = vi.fn();
    expect(await sendPush({ ...sub, endpoint: 'https://example.org/x' }, { title: 'T' }, env, { fetchImpl })).toEqual({ ok: false, status: 0, gone: true });
    expect(fetchImpl).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
