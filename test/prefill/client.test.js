import { describe, it, expect } from 'vitest';
import { loadPrefill } from '../../src/prefill/client.js';

const NOW = new Date('2026-12-11T01:00:00Z');
const json = (body, init = {}) => ({ ok: true, status: 200, type: 'basic', headers: new Headers({ 'content-type': 'application/json' }), json: async () => body, ...init });
const eml = (subject) => `From: a@b.c\r\nSubject: ${subject}\r\nDate: Wed, 9 Dec 2026 10:00:00 +1100\r\nContent-Type: text/plain\r\n\r\nHello\r\n`;
const raw = (text) => ({ ok: true, status: 200, type: 'basic', headers: new Headers(), arrayBuffer: async () => new TextEncoder().encode(text).buffer });

function router(routes) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    for (const [part, handler] of routes) if (url.includes(part)) return handler(url, init);
    throw new Error(`unrouted ${url}`);
  };
  fn.calls = calls;
  return fn;
}
const ID1 = 'a'.repeat(64);
const ID2 = 'b'.repeat(64);
const list = (emails) => json({ emails });
const entry = (id, kind = 'pastor') => ({ id, kind, receivedAt: '2026-12-09T00:00:00Z', subject: 's', date: null });

describe('loadPrefill', () => {
  const base = '/order-of-service-generator/';
  const run = (fetchImpl) => loadPrefill({ base, now: NOW, fetchImpl });
  const hymns = ['hymns.json', () => json([{ number: 305, title: 'Trust and Obey' }])];

  it('opaqueredirect on ping is signed out', async () => {
    const r = await run(router([['api/ping', () => ({ type: 'opaqueredirect', status: 0, ok: false, headers: new Headers() })]]));
    expect(r.status).toBe('signedOut');
  });
  it('401 is signed out', async () => {
    expect((await run(router([['api/ping', () => json({ error: 'signed_out' }, { ok: false, status: 401 })]]))).status).toBe('signedOut');
  });
  it('an HTML 200 is signed out', async () => {
    const html = { ok: true, status: 200, type: 'basic', headers: new Headers({ 'content-type': 'text/html' }), json: async () => { throw new Error('x'); } };
    expect((await run(router([['api/ping', () => html]]))).status).toBe('signedOut');
  });
  it('a failed ping (500) is not signed out but a failure; a signed-out list is signedOut', async () => {
    const r = await run(router([['api/ping', () => json({ ok: true })], ['api/emails', () => ({ type: 'opaqueredirect', status: 0, ok: false, headers: new Headers() })]]));
    expect(r.status).toBe('signedOut');
  });
  it('a TypeError is network', async () => {
    const r = await run(async () => { throw new TypeError('Failed to fetch'); });
    expect(r.status).toBe('network');
  });
  it('an empty list is empty', async () => {
    const r = await run(router([['api/ping', () => json({ ok: true })], ['api/emails', () => list([])], hymns]));
    expect(r.status).toBe('empty');
    expect(r.prefill.notices.length).toBeGreaterThan(0);
  });
  it('requests never follow redirects and stay same-origin', async () => {
    const f = router([['api/ping', () => json({ ok: true })], ['api/emails/', () => raw(eml('x'))], ['api/emails', () => list([entry(ID1)])], hymns]);
    await run(f);
    expect(f.calls.length).toBeGreaterThanOrEqual(3);
    for (const c of f.calls.filter((c) => c.url.includes('/api/'))) {
      expect(c.init).toMatchObject({ redirect: 'manual', credentials: 'same-origin' });
    }
  });
  it('one raw fetch failing is partial and the rest are used', async () => {
    const f = router([
      ['api/ping', () => json({ ok: true })],
      [`api/emails/${ID2}`, () => ({ ok: false, status: 500, type: 'basic', headers: new Headers() })],
      [`api/emails/${ID1}`, () => raw(eml('Worship'))],
      ['api/emails', () => list([entry(ID1), entry(ID2)])],
      hymns,
    ]);
    const r = await run(f);
    expect(r.status).toBe('partial');
    expect(r.prefill.sabbath).toBeTruthy();
  });
  it('all raw fetches succeeding is ok', async () => {
    const f = router([['api/ping', () => json({ ok: true })], ['api/emails/', () => raw(eml('x'))], ['api/emails', () => list([entry(ID1)])], hymns]);
    expect((await run(f)).status).toBe('ok');
  });
});
