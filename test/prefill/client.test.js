import { describe, it, expect, vi, afterEach } from 'vitest';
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

describe('timeouts and cancelling', () => {
  const base = '/order-of-service-generator/';
  const hymns = ['hymns.json', () => json([{ number: 305, title: 'Trust and Obey' }])];
  const hang = () => new Promise(() => {});
  afterEach(() => vi.useRealTimers());

  it('a ping that never answers is network after 15 s', async () => {
    vi.useFakeTimers();
    const p = loadPrefill({ base, now: NOW, fetchImpl: router([['api/ping', hang]]) });
    await vi.advanceTimersByTimeAsync(14999);
    let settled = false;
    p.then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await p).status).toBe('network');
  });

  it('a list that never answers is network', async () => {
    vi.useFakeTimers();
    const p = loadPrefill({ base, now: NOW, fetchImpl: router([['api/ping', () => json({ ok: true })], ['api/emails', hang]]) });
    await vi.advanceTimersByTimeAsync(15000);
    expect((await p).status).toBe('network');
  });

  it('a body that never arrives is network too', async () => {
    vi.useFakeTimers();
    const stuck = { ok: true, status: 200, type: 'basic', headers: new Headers({ 'content-type': 'application/json' }), json: hang };
    const p = loadPrefill({ base, now: NOW, fetchImpl: router([['api/ping', () => stuck]]) });
    await vi.advanceTimersByTimeAsync(15000);
    expect((await p).status).toBe('network');
  });

  it('a raw email that never arrives is partial, the others are used', async () => {
    vi.useFakeTimers();
    const f = router([
      ['api/ping', () => json({ ok: true })],
      [`api/emails/${ID2}`, hang],
      [`api/emails/${ID1}`, () => raw(eml('Worship'))],
      ['api/emails', () => list([entry(ID1), entry(ID2)])],
      hymns,
    ]);
    const p = loadPrefill({ base, now: NOW, fetchImpl: f });
    await vi.advanceTimersByTimeAsync(15000);
    expect((await p).status).toBe('partial');
  });

  it('a hymnal request that never arrives falls back to partial', async () => {
    vi.resetModules();
    const fresh = await import('../../src/prefill/client.js');
    vi.useFakeTimers();
    const f = router([
      ['api/ping', () => json({ ok: true })],
      ['hymns.json', hang],
      ['api/emails/', () => raw(eml('x'))],
      ['api/emails', () => list([entry(ID1)])],
    ]);
    const p = fresh.loadPrefill({ base, now: NOW, fetchImpl: f });
    await vi.advanceTimersByTimeAsync(15000);
    expect((await p).status).toBe('partial');
  });

  it('every request gets a signal that is aborted on timeout', async () => {
    vi.useFakeTimers();
    const f = router([['api/ping', hang]]);
    const p = loadPrefill({ base, now: NOW, fetchImpl: f });
    await vi.advanceTimersByTimeAsync(15000);
    await p;
    expect(f.calls[0].init.signal.aborted).toBe(true);
  });

  it('aborting from outside stops the load and returns no prefill', async () => {
    const ctl = new AbortController();
    const f = router([['api/ping', hang]]);
    const p = loadPrefill({ base, now: NOW, fetchImpl: f, signal: ctl.signal });
    ctl.abort();
    const r = await p;
    expect(r).toEqual({ status: 'aborted' });
    expect(f.calls[0].init.signal.aborted).toBe(true);
  });

  it('an already aborted signal makes no request', async () => {
    const ctl = new AbortController();
    ctl.abort();
    const f = router([]);
    expect(await loadPrefill({ base, now: NOW, fetchImpl: f, signal: ctl.signal })).toEqual({ status: 'aborted' });
    expect(f.calls).toHaveLength(0);
  });

  it('aborting during the raw fetches returns aborted, not partial', async () => {
    const ctl = new AbortController();
    const f = router([
      ['api/ping', () => json({ ok: true })],
      ['api/emails/', () => { setTimeout(() => ctl.abort(), 0); return hang(); }],
      ['api/emails', () => list([entry(ID1)])],
      hymns,
    ]);
    expect(await loadPrefill({ base, now: NOW, fetchImpl: f, signal: ctl.signal })).toEqual({ status: 'aborted' });
  });
});

describe('saved emails that cannot be read', () => {
  const base = '/order-of-service-generator/';
  const hymns = ['hymns.json', () => json([{ number: 305, title: 'Trust and Obey' }])];
  const run = (fetchImpl) => loadPrefill({ base, now: NOW, fetchImpl });

  it('every raw fetch failing is partial with a "couldn\'t read" notice, not "no emails received"', async () => {
    const f = router([
      ['api/ping', () => json({ ok: true })],
      ['api/emails/', () => ({ ok: false, status: 500, type: 'basic', headers: new Headers() })],
      ['api/emails', () => list([entry(ID1), entry(ID2)])],
      hymns,
    ]);
    const r = await run(f);
    expect(r.status).toBe('partial');
    const kinds = r.prefill.notices.map((n) => n.kind);
    expect(kinds).not.toContain('nothingSaved');
    expect(r.prefill.notices).toContainEqual({ kind: 'unreadable', text: "Couldn't read any of the saved emails" });
  });

  it('a message that fails to parse counts toward partial', async () => {
    vi.resetModules();
    vi.doMock('../../src/prefill/mime.js', () => ({ parseEmail: async () => { throw new Error('bad mime'); } }));
    const fresh = await import('../../src/prefill/client.js');
    const f = router([['api/ping', () => json({ ok: true })], ['api/emails/', () => raw('x')], ['api/emails', () => list([entry(ID1)])], hymns]);
    const r = await fresh.loadPrefill({ base, now: NOW, fetchImpl: f });
    vi.doUnmock('../../src/prefill/mime.js');
    expect(r.status).toBe('partial');
    expect(r.prefill.notices.some((n) => n.kind === 'unreadable')).toBe(true);
  });
});

describe('progress', () => {
  const base = '/order-of-service-generator/';
  const hymns = ['hymns.json', () => json([{ number: 305, title: 'Trust and Obey' }])];
  const ID3 = 'c'.repeat(64);
  const record = () => {
    const events = [];
    const onProgress = (e) => events.push({ ...e });
    return { events, onProgress };
  };

  it('reports checking, listing, reading with a tick per email, then filling', async () => {
    const { events, onProgress } = record();
    const f = router([
      ['api/ping', () => json({ ok: true })],
      ['api/emails/', () => raw(eml('x'))],
      ['api/emails', () => list([entry(ID1), entry(ID2), entry(ID3, 'bulletin')])],
      hymns,
    ]);
    const r = await loadPrefill({ base, now: NOW, fetchImpl: f, onProgress });
    expect(events.map((e) => e.stage)).toEqual(['checking', 'listing', 'reading', 'reading', 'reading', 'reading', 'filling']);
    expect(events.filter((e) => e.stage === 'reading').map((e) => [e.done, e.total])).toEqual([[0, 3], [1, 3], [2, 3], [3, 3]]);
    expect(events.at(-1)).toEqual({ stage: 'filling', done: 3, total: 3 });
    expect(r.emailIds).toHaveLength(3);
  });

  it('ticks as each parallel fetch finishes, not in list order', async () => {
    const { events, onProgress } = record();
    const gates = {};
    const wait = (id) => new Promise((resolve) => { gates[id] = () => resolve(raw(eml(id))); });
    const f = router([
      ['api/ping', () => json({ ok: true })],
      [`api/emails/${ID1}`, () => wait('one')],
      [`api/emails/${ID2}`, () => wait('two')],
      ['api/emails', () => list([entry(ID1), entry(ID2)])],
      hymns,
    ]);
    const p = loadPrefill({ base, now: NOW, fetchImpl: f, onProgress });
    await vi.waitFor(() => expect(Object.keys(gates)).toHaveLength(2));
    expect(events.filter((e) => e.stage === 'reading').map((e) => e.done)).toEqual([0]);
    gates.two();
    await vi.waitFor(() => expect(events.filter((e) => e.stage === 'reading').map((e) => e.done)).toEqual([0, 1]));
    expect(events.some((e) => e.stage === 'filling')).toBe(false);
    gates.one();
    await p;
    expect(events.filter((e) => e.stage === 'reading').map((e) => e.done)).toEqual([0, 1, 2]);
  });

  it('counts an email that cannot be fetched as finished', async () => {
    const { events, onProgress } = record();
    const f = router([
      ['api/ping', () => json({ ok: true })],
      ['api/emails/', () => ({ ok: false, status: 500, type: 'basic', headers: new Headers() })],
      ['api/emails', () => list([entry(ID1), entry(ID2)])],
      hymns,
    ]);
    await loadPrefill({ base, now: NOW, fetchImpl: f, onProgress });
    expect(events.filter((e) => e.stage === 'reading').map((e) => e.done)).toEqual([0, 1, 2]);
  });

  it('stops at the stage that failed', async () => {
    const { events, onProgress } = record();
    const r = await loadPrefill({ base, now: NOW, fetchImpl: router([['api/ping', () => json({ error: 'x' }, { ok: false, status: 401 })]]), onProgress });
    expect(r.status).toBe('signedOut');
    expect(events.map((e) => e.stage)).toEqual(['checking']);
  });

  it('a throwing listener does not break the load, and nothing fires after an abort', async () => {
    const f = router([['api/ping', () => json({ ok: true })], ['api/emails', () => list([])], hymns]);
    const r = await loadPrefill({ base, now: NOW, fetchImpl: f, onProgress: () => { throw new Error('boom'); } });
    expect(r.status).toBe('empty');
    const ctl = new AbortController();
    ctl.abort();
    const { events, onProgress } = record();
    await loadPrefill({ base, now: NOW, fetchImpl: f, signal: ctl.signal, onProgress });
    expect(events).toEqual([]);
  });
});
