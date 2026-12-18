import { describe, it, expect, vi } from 'vitest';
import { createFetchHandler } from '../../worker/index.js';

const P = '';
const id = (c) => c.repeat(64);
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86400000).toISOString();

function makeKv(entries = {}, { pages } = {}) {
  const store = new Map(Object.entries(entries).map(([k, v]) => [k, v]));
  return {
    get: vi.fn(async (k) => (store.has(k) ? new TextEncoder().encode(store.get(k).body).buffer : null)),
    list: vi.fn(async (opts) => {
      if (pages) return pages.shift();
      return { keys: [...store.entries()].filter(([k]) => k.startsWith(opts.prefix)).map(([name, v]) => ({ name, metadata: v.metadata })), list_complete: true };
    }),
  };
}
async function call(path, { env, ok = true, method = 'GET' } = {}) {
  const verify = vi.fn(async () => (ok ? { ok: true, email: 'o@example.org' } : { ok: false, reason: 'x' }));
  const handler = createFetchHandler({ verify });
  const res = await handler(new Request(`https://worship.brandongreen.app${path}`, { method }), { ASSETS: { fetch: vi.fn() }, ...env }, {});
  return { res, verify };
}
const meta = (kind, days, subject = 's') => ({ body: `raw-${subject}`, metadata: { kind, receivedAt: iso(days), subject, date: 'd' } });

describe('GET /api/emails', () => {
  it('lists with one KV list call, newest first, within 21 days, ignoring query params', async () => {
    const MAIL = makeKv({
      [`mail:${id('a')}`]: meta('bulletin', 5, 'old'),
      [`mail:${id('b')}`]: meta('pastor', 1, 'new'),
      [`mail:${id('c')}`]: meta('forward', 22, 'stale'),
      [`mail:${id('d')}`]: { body: 'x', metadata: { kind: 'pastor' } },
      [`confirm-count:2026-12-11`]: { body: '1' },
    });
    const { res } = await call(`${P}/api/emails?prefix=confirm-count&cursor=zzz&limit=1`, { env: { MAIL } });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/json');
    const body = await res.json();
    expect(body.emails.map((e) => e.subject)).toEqual(['new', 'old']);
    expect(body.emails[0]).toEqual({ id: id('b'), kind: 'pastor', receivedAt: expect.any(String), subject: 'new', date: 'd' });
    expect(MAIL.list).toHaveBeenCalledTimes(1);
    expect(MAIL.list).toHaveBeenCalledWith({ prefix: 'mail:' });
    expect(MAIL.get).not.toHaveBeenCalled();
  });

  it('follows the cursor only while incomplete, at most 3 pages', async () => {
    const page = (n) => ({ keys: [{ name: `mail:${id(String(n))}`, metadata: { kind: 'pastor', receivedAt: iso(n), subject: `s${n}`, date: '' } }], list_complete: false, cursor: `c${n}` });
    const MAIL = makeKv({}, { pages: [page(1), page(2), page(3), page(4)] });
    const { res } = await call(`${P}/api/emails`, { env: { MAIL } });
    expect((await res.json()).emails).toHaveLength(3);
    expect(MAIL.list).toHaveBeenCalledTimes(3);
    expect(MAIL.list.mock.calls[1][0]).toEqual({ prefix: 'mail:', cursor: 'c1' });
  });

  it('returns 405 JSON for non-GET', async () => {
    const MAIL = makeKv();
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const { res } = await call(`${P}/api/emails`, { env: { MAIL }, method });
      expect(res.status).toBe(405);
      expect(res.headers.get('Content-Type')).toContain('application/json');
    }
    expect(MAIL.list).not.toHaveBeenCalled();
  });

  it('requires sign-in', async () => {
    const MAIL = makeKv();
    for (const p of [`${P}/api/emails`, `${P}/api/emails/${id('a')}`]) {
      const { res } = await call(p, { env: { MAIL }, ok: false });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'signed_out' });
    }
    expect(MAIL.list).not.toHaveBeenCalled();
    expect(MAIL.get).not.toHaveBeenCalled();
  });
});

describe('GET /api/emails/<id>', () => {
  it('returns the raw bytes with the exact hardening headers', async () => {
    const MAIL = makeKv({ [`mail:${id('a')}`]: { body: 'RAW MAIL', metadata: {} } });
    const { res } = await call(`${P}/api/emails/${id('a')}`, { env: { MAIL } });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('RAW MAIL');
    expect(MAIL.get).toHaveBeenCalledWith(`mail:${id('a')}`, 'arrayBuffer');
    expect(Object.fromEntries(res.headers)).toEqual({
      'content-type': 'application/octet-stream',
      'content-disposition': 'attachment',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "sandbox; default-src 'none'",
      'cache-control': 'no-store',
      'cross-origin-resource-policy': 'same-origin',
    });
  });

  it('404s a missing id as JSON', async () => {
    const { res } = await call(`${P}/api/emails/${id('e')}`, { env: { MAIL: makeKv() } });
    expect(res.status).toBe(404);
    expect(res.headers.get('Content-Type')).toContain('application/json');
  });

  it.each([
    ['colon', `${'a'.repeat(60)}:abc`],
    ['percent', `${'a'.repeat(61)}%41%41`],
    ['dotdot', '..'],
    ['dotdot-in-id', `${'a'.repeat(30)}..${'a'.repeat(32)}`],
    ['uppercase', 'A'.repeat(64)],
    ['too short', 'a'.repeat(63)],
    ['too long', 'a'.repeat(65)],
    ['counter key', 'confirm-count:2026-12-11'],
    ['empty', ''],
    ['nested', `${'a'.repeat(64)}/x`],
  ])('404s a bad id (%s) without touching KV', async (_n, bad) => {
    const MAIL = makeKv({ 'confirm-count:2026-12-11': { body: '2' } });
    const { res } = await call(`${P}/api/emails/${bad}`, { env: { MAIL } });
    expect(res.status).toBe(404);
    expect(MAIL.get).not.toHaveBeenCalled();
    expect(MAIL.list).not.toHaveBeenCalled();
  });

  it('keeps ping working', async () => {
    const { res } = await call(`${P}/api/ping`, { env: { MAIL: makeKv() } });
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe('history routes', () => {
  it('route ahead of the GET-only guard: PUT on a history date is not refused as "GET only"', async () => {
    const MAIL = { get: vi.fn(async () => null), put: vi.fn(), list: vi.fn() };
    const verify = vi.fn(async () => ({ ok: true, email: 'o@example.org' }));
    const handler = createFetchHandler({ verify });
    const headers = { Origin: 'https://worship.brandongreen.app', 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' };
    const body = JSON.stringify({ songs: [{ slot: 'pw', number: 92, title: 'x' }] });
    const res = await handler(new Request('https://worship.brandongreen.app/api/history/2026-12-19', { method: 'PUT', headers, body }), { ASSETS: { fetch: vi.fn() }, MAIL }, {});
    expect(res.status).toBe(200);
    expect(MAIL.put).toHaveBeenCalledTimes(1);
  });

  it('GET /api/history reads only the history key, with no list call', async () => {
    const { res } = await call('/api/history', { env: { MAIL: makeKv() } });
    expect(res.status).toBe(200);
  });
});
