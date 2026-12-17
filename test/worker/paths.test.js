import { describe, it, expect, vi, afterEach } from 'vitest';
import { generateKeyPair, SignJWT, exportJWK } from 'jose';
import { createFetchHandler } from '../../worker/index.js';
import worker from '../../worker/index.js';
import { classifyPath, legacyRedirectTarget } from '../../worker/routing.js';

const P = '';
const navigation = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' };
const call = async (path, { headers = {}, method = 'GET', ok = true, assets } = {}) => {
  const verify = vi.fn(async () => (ok ? { ok: true, email: 'o@example.org' } : { ok: false, reason: 'x' }));
  const ASSETS = { fetch: assets ?? vi.fn(async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } })) };
  const handler = createFetchHandler({ verify });
  const res = await handler(new Request(`https://worship.brandongreen.app${path}`, { headers, method }), { ASSETS }, {});
  return { res, verify, ASSETS };
};
const expectSecurityHeaders = (res) => {
  expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
  expect(res.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
  expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
  expect(res.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
};

describe('path guard', () => {
  it.each([
    `${P}/%2F`, `${P}/a%5cb`, `${P}/a%2fb`,
    `//assets/x.js`, `${P}//x`, `${P}/..%2f`, `${P}/a%00b`,
  ])('404 for %s without checking sign-in', async (path) => {
    const { res, verify, ASSETS } = await call(path);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
    expect(verify).not.toHaveBeenCalled();
    expect(ASSETS.fetch).not.toHaveBeenCalled();
    expectSecurityHeaders(res);
  });
  // new URL() already folds /a/../b and /%2e%2e/x into a clean path before a request reaches the Worker; the guard still refuses them.
  it.each(['/%2e%2e/x', '/%2E%2e/x', '/a/../b', '/a/%2e/b'])('classifyPath rejects %s', (path) => {
    expect(classifyPath(path)).toEqual({ kind: 'reject' });
  });
  it('does not redirect on the app host: the old path is just a path there', async () => {
    const { res } = await call('/order-of-service-generator/x');
    expect(res.headers.get('Location')).toBeNull();
    expect(res.status).toBe(200);
  });
});

describe('the old address redirects', () => {
  const OLD = 'https://brandongreen.app';
  const NEW = 'https://worship.brandongreen.app';
  // Straight to the default export with no token and no ASSETS/KV: nothing may be touched.
  const old = (path, init = {}) => worker.fetch(new Request(`${OLD}${path}`, init), { ASSETS: { fetch: vi.fn() } });
  it.each([
    ['/order-of-service-generator', `${NEW}/`],
    ['/order-of-service-generator/', `${NEW}/`],
    ['/order-of-service-generator?a=1', `${NEW}/?a=1`],
    ['/order-of-service-generator/?from=login', `${NEW}/?from=login`],
    ['/order-of-service-generator/assets/index-abc.js', `${NEW}/assets/index-abc.js`],
    ['/order-of-service-generator/api/emails?x=1&y=2', `${NEW}/api/emails?x=1&y=2`],
  ])('301 for %s to %s, without a sign-in', async (path, location) => {
    const res = await old(path);
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe(location);
    expectSecurityHeaders(res);
  });
  it('redirects whatever the method and any cross-site header (a redirect reveals nothing)', async () => {
    const res = await old('/order-of-service-generator/api/ping', { method: 'POST', headers: { 'Sec-Fetch-Site': 'cross-site' } });
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe(`${NEW}/api/ping`);
  });
  it('never calls the sign-in check or the assets', async () => {
    const verify = vi.fn();
    const ASSETS = { fetch: vi.fn() };
    const handler = createFetchHandler({ verify });
    const res = await handler(new Request(`${OLD}/order-of-service-generator/x`), { ASSETS }, {});
    expect(res.status).toBe(301);
    expect(verify).not.toHaveBeenCalled();
    expect(ASSETS.fetch).not.toHaveBeenCalled();
  });
  it.each([
    '/', '/other', '/order-of-service-generatorX', '/order-of-service-generator-old', '/Order-Of-Service-Generator/',
    '/api/ping', '/assets/index-abc.js',
    '/order-of-service-generator/%2e%2e/x', '/order-of-service-generator/a%2fb', '/order-of-service-generator//evil.example',
  ])('404 JSON for %s on brandongreen.app', async (path) => {
    const res = await old(path);
    expect(res.status).toBe(404);
    expect(res.headers.get('Location')).toBeNull();
    expect(await res.json()).toEqual({ error: 'not_found' });
    expectSecurityHeaders(res);
  });
  it('only sends people to the app host', () => {
    for (const path of ['/order-of-service-generator/@evil.example', '/order-of-service-generator/\\evil.example', '/order-of-service-generator/.evil.example/x']) {
      const target = legacyRedirectTarget(new URL(`${OLD}${path}`));
      if (target) expect(new URL(target).origin).toBe(NEW);
    }
  });
});

describe('request checks', () => {
  it.each([
    ['/api/ping', 'GET', { 'Sec-Fetch-Site': 'cross-site' }],
    ['/api/emails', 'GET', navigation],
    ['/assets/app.js', 'GET', navigation],
    ['/', 'POST', navigation],
    ['/', 'GET', { ...navigation, 'Sec-Fetch-Dest': 'iframe' }],
    ['/', 'GET', { ...navigation, 'Sec-Fetch-Mode': 'cors' }],
  ])('blocks cross-site %s %s %j', async (path, method, headers) => {
    const { res, verify } = await call(P + path, { method, headers });
    expect(res.status).toBe(403);
    expect(verify).not.toHaveBeenCalled();
    expectSecurityHeaders(res);
  });
  it('answers 401 JSON, never a redirect, when signed out (api and assets)', async () => {
    for (const path of [`${P}/api/ping`, `${P}/`, `${P}/assets/x.js`]) {
      const { res, ASSETS } = await call(path, { ok: false });
      expect(res.status).toBe(401);
      expect(res.headers.get('Location')).toBeNull();
      expect(res.headers.get('Content-Type')).toContain('application/json');
      expect(await res.json()).toEqual({ error: 'signed_out' });
      expect(ASSETS.fetch).not.toHaveBeenCalled();
      expectSecurityHeaders(res);
    }
  });
  it('allows same-origin fetches', async () => {
    const { res } = await call(`${P}/api/ping`, { headers: { 'Sec-Fetch-Site': 'same-origin' } });
    expect(res.status).toBe(200);
  });
});

describe('routes', () => {
  it('ping returns {ok:true} with JSON headers', async () => {
    const { res } = await call(`${P}/api/ping`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expectSecurityHeaders(res);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
  });
  it('unknown api paths are 404 JSON', async () => {
    const { res, ASSETS } = await call(`${P}/api/nope`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(ASSETS.fetch).not.toHaveBeenCalled();
  });
  it('serves assets through ASSETS.fetch with security headers added', async () => {
    const { res, ASSETS } = await call(`${P}/assets/index-abc.js`);
    expect(ASSETS.fetch).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('<html></html>');
    expect(res.headers.get('Content-Type')).toBe('text/html');
    expectSecurityHeaders(res);
  });
  it('keeps the email handler on the default export', () => {
    expect(typeof worker.email).toBe('function');
    expect(typeof worker.fetch).toBe('function');
  });
});

describe('the real default export, with real sign-in checking', () => {
  const TEAM = 'https://e2e-team.cloudflareaccess.com';
  const AUD = 'e2e-aud';
  // The Worker caches public keys by team domain across requests.
  const teamKeys = generateKeyPair('RS256');
  afterEach(() => vi.unstubAllGlobals());

  async function setup() {
    const { privateKey, publicKey } = await teamKeys;
    const jwk = { ...(await exportJWK(publicKey)), kid: 'e2e', alg: 'RS256', use: 'sig' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'Content-Type': 'application/json' } })));
    const token = await new SignJWT({ email: 'owner@example.org' })
      .setProtectedHeader({ alg: 'RS256', kid: 'e2e' }).setIssuer(TEAM).setAudience(AUD).setIssuedAt().setExpirationTime('10m').sign(privateKey);
    const ASSETS = { fetch: vi.fn(async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } })) };
    const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ALLOWED_EMAILS: 'owner@example.org', ASSETS };
    const get = (path, headers = {}) => worker.fetch(new Request(`https://worship.brandongreen.app${path}`, { headers }), env);
    return { token, get, ASSETS };
  }

  it('checks the Access token on a top-level navigation back from the PIN page', async () => {
    const { token, get, ASSETS } = await setup();
    const path = `${P}/?from=login`;
    expect((await get(path, navigation)).status).toBe(401);
    expect(ASSETS.fetch).not.toHaveBeenCalled();
    const page = await get(path, { ...navigation, 'Cf-Access-Jwt-Assertion': token });
    expect(page.status).toBe(200);
    expect(ASSETS.fetch).toHaveBeenCalledTimes(1);
    expectSecurityHeaders(page);
  });

  it('a valid token reaches the API and the assets', async () => {
    const { token, get, ASSETS } = await setup();
    const ping = await get(`${P}/api/ping`, { 'Cf-Access-Jwt-Assertion': token });
    expect(ping.status).toBe(200);
    expect(await ping.json()).toEqual({ ok: true });
    const asset = await get(`${P}/assets/index-abc.js`, { 'Cf-Access-Jwt-Assertion': token });
    expect(asset.status).toBe(200);
    expect(ASSETS.fetch).toHaveBeenCalledTimes(1);
    expectSecurityHeaders(asset);
  });

  it('no token is a 401 JSON on the API and on assets, and no asset is read', async () => {
    const { get, ASSETS } = await setup();
    for (const path of [`${P}/api/ping`, `${P}/assets/index-abc.js`]) {
      const res = await get(path);
      expect(res.status).toBe(401);
      expect(res.headers.get('Content-Type')).toContain('application/json');
      expect(await res.json()).toEqual({ error: 'signed_out' });
    }
    expect(ASSETS.fetch).not.toHaveBeenCalled();
  });

  it('a token for another audience is a 401', async () => {
    const { get } = await setup();
    const { privateKey } = await generateKeyPair('RS256');
    const forged = await new SignJWT({ email: 'owner@example.org' })
      .setProtectedHeader({ alg: 'RS256', kid: 'e2e' }).setIssuer(TEAM).setAudience(AUD).setIssuedAt().setExpirationTime('10m').sign(privateKey);
    expect((await get(`${P}/api/ping`, { 'Cf-Access-Jwt-Assertion': forged })).status).toBe(401);
  });
});
