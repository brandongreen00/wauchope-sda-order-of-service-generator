import { describe, it, expect, vi } from 'vitest';
import { createFetchHandler } from '../../worker/index.js';
import worker from '../../worker/index.js';

const P = '/order-of-service-generator';
const call = async (path, { headers = {}, ok = true, assets } = {}) => {
  const verify = vi.fn(async () => (ok ? { ok: true, email: 'o@example.org' } : { ok: false, reason: 'x' }));
  const ASSETS = { fetch: assets ?? vi.fn(async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } })) };
  const handler = createFetchHandler({ verify });
  const res = await handler(new Request(`https://brandongreen.app${path}`, { headers }), { ASSETS }, {});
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
    `${P}X`, `${P}-old`, `${P}/%2e%2e/x`, `${P}/%2E%2e/x`, `${P}/%2F`, `${P}/a%5cb`, `${P}/a%2fb`,
    `//order-of-service-generator/`, `${P}//x`, `/other`, '/', `/Order-Of-Service-Generator/`, `${P}/..%2f`,
  ])('404 for %s without checking sign-in', async (path) => {
    const { res, verify, ASSETS } = await call(path);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
    expect(verify).not.toHaveBeenCalled();
    expect(ASSETS.fetch).not.toHaveBeenCalled();
    expectSecurityHeaders(res);
  });
  it('redirects the bare path to the trailing slash, keeping the query', async () => {
    const { res } = await call(`${P}?a=1`);
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe(`${P}/?a=1`);
    expectSecurityHeaders(res);
  });
});

describe('request checks', () => {
  it('refuses cross-site requests with 403', async () => {
    const { res, verify } = await call(`${P}/api/ping`, { headers: { 'Sec-Fetch-Site': 'cross-site' } });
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
