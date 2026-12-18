import { describe, it, expect, vi, afterEach } from 'vitest';
import { createFetchHandler } from '../../worker/index.js';
import { HISTORY_KEY, MAX_BODY_BYTES, MAX_TITLE, cleanTitle, isRealDate } from '../../worker/history.js';

const ORIGIN = 'https://worship.brandongreen.app';
const own = { Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' };

function makeKv(entries = {}) {
  const store = new Map(Object.entries(entries));
  return {
    store,
    get: vi.fn(async (k) => (store.has(k) ? store.get(k) : null)),
    put: vi.fn(async (k, v) => {
      store.set(k, v);
    }),
    list: vi.fn(),
  };
}
const makeEnv = (kv = makeKv()) => ({ ASSETS: { fetch: vi.fn() }, MAIL: kv });

async function call(path, { method = 'GET', headers = {}, payload, raw, env = makeEnv(), ok = true } = {}) {
  const verify = vi.fn(async () => (ok ? { ok: true, email: 'o@example.org' } : { ok: false, reason: 'x' }));
  const handler = createFetchHandler({ verify });
  const init = { method, headers };
  if (raw !== undefined) init.body = raw;
  else if (payload !== undefined) init.body = JSON.stringify(payload);
  const res = await handler(new Request(`${ORIGIN}${path}`, init), env, {});
  return { res, env, kv: env.MAIL, verify };
}
const put = (date, payload, opts = {}) => call(`/api/history/${date}`, { method: 'PUT', headers: own, payload, ...opts });

const SIX = [
  { slot: 'pw', number: 92, title: "This is My Father's World" },
  { slot: 'kids', number: null, title: "I'm in the Lord's Army" },
  { slot: 'invocational', number: 478, title: 'Sweet Hour of Prayer' },
  { slot: 'postOffering', number: 515, title: 'The Lord is My Light' },
  { slot: 'beforeSermon', number: 163, title: 'At the Cross' },
  { slot: 'closing', number: 73, title: 'Holy, Holy, Holy' },
];
const stored = (kv) => JSON.parse(kv.store.get(HISTORY_KEY));

afterEach(() => vi.restoreAllMocks());

describe('GET /api/history', () => {
  it('returns an empty document, uncached, when nothing is stored', async () => {
    const { res, kv } = await call('/api/history');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ v: 1, services: {} });
    expect(kv.get).toHaveBeenCalledWith(HISTORY_KEY);
    expect(kv.put).not.toHaveBeenCalled();
  });

  it('returns the stored document', async () => {
    const doc = { v: 1, services: { '2026-09-26': [{ slot: 'pw', number: 92, title: 'X' }] }, updatedAt: '2026-12-01T00:00:00.000Z' };
    const { res } = await call('/api/history', { env: makeEnv(makeKv({ [HISTORY_KEY]: JSON.stringify(doc) })) });
    expect(await res.json()).toEqual(doc);
  });

  it.each([['not json {'], ['[]'], ['null'], ['"text"'], ['{"v":1,"services":[]}'], ['{"v":1}']])(
    'reads an unusable stored value (%s) as empty',
    async (value) => {
      const { res } = await call('/api/history', { env: makeEnv(makeKv({ [HISTORY_KEY]: value })) });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ v: 1, services: {} });
    },
  );

  it('answers 503 and logs only an error kind when the store fails', async () => {
    const kv = makeKv();
    kv.get.mockRejectedValue(new Error('kv down'));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { res } = await call('/api/history', { env: makeEnv(kv) });
    expect(res.status).toBe(503);
    expect(log).toHaveBeenCalledWith(JSON.stringify({ kind: 'history-error', reason: 'read' }));
  });

  it('is GET only: other methods get 405 with Allow', async () => {
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const { res, kv } = await call('/api/history', { method, headers: own, ...(method === 'GET' ? {} : { payload: {} }) });
      expect(res.status).toBe(405);
      expect(res.headers.get('Allow')).toBe('GET');
      expect(kv.put).not.toHaveBeenCalled();
    }
  });
});

describe('PUT /api/history/<date>', () => {
  it('stores the songs and answers { ok: true }; GET then returns them', async () => {
    const env = makeEnv();
    const { res } = await put('2026-12-19', { songs: SIX }, { env });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true });
    expect(env.MAIL.put).toHaveBeenCalledTimes(1);
    expect(env.MAIL.put.mock.calls[0][0]).toBe(HISTORY_KEY);
    expect(env.MAIL.put.mock.calls[0][2]).toBeUndefined(); // no expiry

    const got = await (await call('/api/history', { env })).res.json();
    expect(got.v).toBe(1);
    expect(got.services['2026-12-19']).toEqual(SIX);
    expect(Number.isNaN(Date.parse(got.updatedAt))).toBe(false);
  });

  it('replaces the same date and leaves other dates alone (R7)', async () => {
    const env = makeEnv();
    await put('2026-09-26', { songs: [{ slot: 'pw', number: 1, title: 'Other week' }] }, { env });
    await put('2026-12-19', { songs: SIX }, { env });
    await put('2026-12-19', { songs: [{ slot: 'closing', number: 10, title: 'Replaced' }] }, { env });
    const doc = stored(env.MAIL);
    expect(doc.services['2026-12-19']).toEqual([{ slot: 'closing', number: 10, title: 'Replaced' }]);
    expect(doc.services['2026-09-26']).toEqual([{ slot: 'pw', number: 1, title: 'Other week' }]);
    expect(Object.keys(doc.services)).toHaveLength(2);
  });

  it('keeps only slot, number and title of each song, and null for a missing number or title', async () => {
    const env = makeEnv();
    await put(
      '2026-12-19',
      { songs: [{ slot: 'pw', title: 'Title only', key: 'C', extra: 'x' }, { slot: 'closing', number: 12 }], who: 'nobody' },
      { env },
    );
    expect(stored(env.MAIL).services['2026-12-19']).toEqual([
      { slot: 'pw', number: null, title: 'Title only' },
      { slot: 'closing', number: 12, title: '' },
    ]);
  });

  it('accepts a title-only song, a number-only song, and exactly 20 songs', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => ({ slot: 'pw', number: i + 1, title: `Song ${i + 1}` }));
    expect((await put('2026-12-19', { songs: twenty })).res.status).toBe(200);
    expect((await put('2026-12-19', { songs: [{ slot: 'pw', number: 1 }, { slot: 'pw', title: 'Only a title' }] })).res.status).toBe(200);
    expect((await put('2026-12-19', { songs: [{ slot: 'pw', number: 1 }, { slot: 'pw', number: 695 }] })).res.status).toBe(200);
  });

  describe('refusals', () => {
    it('another site: 403 for a foreign Origin, a cross-site fetch, or no Origin; nothing written', async () => {
      const bad = [
        { ...own, Origin: 'https://evil.example.com' },
        { ...own, 'Sec-Fetch-Site': 'cross-site' },
        { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
      ];
      for (const headers of bad) {
        const { res, kv } = await call('/api/history/2026-12-19', { method: 'PUT', headers, payload: { songs: SIX } });
        expect(res.status).toBe(403);
        expect(kv.put).not.toHaveBeenCalled();
      }
    });

    it('wrong content type: 415', async () => {
      const { res, kv } = await call('/api/history/2026-12-19', {
        method: 'PUT',
        headers: { ...own, 'Content-Type': 'text/plain' },
        raw: JSON.stringify({ songs: SIX }),
      });
      expect(res.status).toBe(415);
      expect(kv.put).not.toHaveBeenCalled();
    });

    it('a body over the limit: 413 (declared length, and actual text)', async () => {
      const big = JSON.stringify({ songs: SIX, pad: 'x'.repeat(MAX_BODY_BYTES) });
      const declared = await call('/api/history/2026-12-19', {
        method: 'PUT',
        headers: { ...own, 'Content-Length': String(big.length) },
        raw: big,
      });
      expect(declared.res.status).toBe(413);
      // No Content-Length from the caller: the text itself is measured.
      const handler = createFetchHandler({ verify: async () => ({ ok: true, email: 'o@example.org' }) });
      const env = makeEnv();
      const req = new Request(`${ORIGIN}/api/history/2026-12-19`, { method: 'PUT', headers: own, body: big });
      req.headers.delete('Content-Length');
      expect((await handler(req, env, {})).status).toBe(413);
      expect(env.MAIL.put).not.toHaveBeenCalled();
    });

    it('counts bytes, not characters, against the limit', async () => {
      const wide = JSON.stringify({ songs: [{ slot: 'pw', title: 'x' }], pad: 'é'.repeat(MAX_BODY_BYTES / 2 + 100) });
      expect(wide.length).toBeLessThan(MAX_BODY_BYTES);
      expect(new TextEncoder().encode(wide).length).toBeGreaterThan(MAX_BODY_BYTES);
      const { res } = await put('2026-12-19', JSON.parse(wide));
      expect(res.status).toBe(413);
    });

    it.each([
      ['2026-02-30'],
      ['2026-13-01'],
      ['2026-00-10'],
      ['19-12-2026'],
      ['2026-1-5'],
      ['20261219'],
      ['2026-12-19x'],
      ['not-a-date'],
    ])('a bad date (%s): 400, nothing written', async (date) => {
      const { res, kv } = await put(date, { songs: SIX });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('invalid_date');
      expect(kv.put).not.toHaveBeenCalled();
    });

    it('a real leap day is fine; a non-leap one is not', async () => {
      expect((await put('2028-02-29', { songs: SIX })).res.status).toBe(200);
      expect((await put('2026-02-29', { songs: SIX })).res.status).toBe(400);
    });

    it.each([['/api/history/..'], ['/api/history/..%2f..%2fetc'], ['/api/history/2026-12-19/extra'], ['/api/history/'], ['/api/history/%2e%2e']])(
      'path tricks (%s): refused, nothing written',
      async (path) => {
        const { res, kv } = await call(path, { method: 'PUT', headers: own, payload: { songs: SIX } });
        // The URL parser or classifyPath removes traversal before the route sees it: 404, or the plain /api/ 405.
        expect([404, 405]).toContain(res.status);
        expect(kv.put).not.toHaveBeenCalled();
      },
    );

    it('does not treat /api/historyfoo as a history path', async () => {
      const { res } = await call('/api/historyfoo', { method: 'PUT', headers: own, payload: {} });
      expect(res.status).toBe(405); // the general GET-only guard
      expect(res.headers.get('Allow')).toBe('GET');
    });

    it('21 songs: 400', async () => {
      const songs = Array.from({ length: 21 }, (_, i) => ({ slot: 'pw', number: i + 1, title: 'x' }));
      const { res, kv } = await put('2026-12-19', { songs });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('too_many_songs');
      expect(kv.put).not.toHaveBeenCalled();
    });

    it('no songs at all: 400 (never wipes a week)', async () => {
      const env = makeEnv();
      await put('2026-12-19', { songs: SIX }, { env });
      const { res } = await put('2026-12-19', { songs: [] }, { env });
      expect(res.status).toBe(400);
      expect(stored(env.MAIL).services['2026-12-19']).toEqual(SIX);
    });

    it.each([
      ['unknown slot', { slot: 'offering', number: 1, title: 'x' }, 'invalid_slot'],
      ['no slot', { number: 1, title: 'x' }, 'invalid_slot'],
      ['inherited slot name', { slot: 'constructor', number: 1 }, 'invalid_slot'],
      ['number 0', { slot: 'pw', number: 0, title: 'x' }, 'invalid_number'],
      ['number 696', { slot: 'pw', number: 696, title: 'x' }, 'invalid_number'],
      ['number 1.5', { slot: 'pw', number: 1.5, title: 'x' }, 'invalid_number'],
      ['number negative', { slot: 'pw', number: -3, title: 'x' }, 'invalid_number'],
      ['number as string', { slot: 'pw', number: '92', title: 'x' }, 'invalid_number'],
      ['number NaN-ish', { slot: 'pw', number: null, title: null }, 'empty_song'],
      ['title not a string', { slot: 'pw', number: 5, title: 7 }, 'invalid_title'],
      ['neither number nor title', { slot: 'pw' }, 'empty_song'],
      ['blank title and no number', { slot: 'pw', number: null, title: '  \t ' }, 'empty_song'],
      ['song not an object', 'Amazing Grace', 'invalid_song'],
    ])('a bad song (%s): 400', async (_name, song, error) => {
      const { res, kv } = await put('2026-12-19', { songs: [SIX[0], song] });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(error);
      expect(kv.put).not.toHaveBeenCalled();
    });

    it.each([[undefined], [{}], [{ songs: 'x' }], [[]], [null], [{ songs: { 0: SIX[0] } }]])('a bad body (%j): 400', async (payload) => {
      const { res, kv } = await call('/api/history/2026-12-19', { method: 'PUT', headers: own, raw: payload === undefined ? '' : JSON.stringify(payload) });
      expect(res.status).toBe(400);
      expect(kv.put).not.toHaveBeenCalled();
    });

    it('a body that is not JSON: 400', async () => {
      const { res } = await call('/api/history/2026-12-19', { method: 'PUT', headers: own, raw: '{nope' });
      expect(res.status).toBe(400);
    });

    it('wrong methods: 405 with Allow: PUT', async () => {
      for (const method of ['GET', 'POST', 'DELETE']) {
        const { res, kv } = await call('/api/history/2026-12-19', { method, headers: own, ...(method === 'GET' ? {} : { payload: { songs: SIX } }) });
        expect(res.status).toBe(405);
        expect(res.headers.get('Allow')).toBe('PUT');
        expect(kv.put).not.toHaveBeenCalled();
      }
    });
  });

  describe('titles', () => {
    it('a 300-character title is cut to 100 characters (not refused)', async () => {
      const env = makeEnv();
      const { res } = await put('2026-12-19', { songs: [{ slot: 'pw', number: 3, title: 'A'.repeat(300) }] }, { env });
      expect(res.status).toBe(200);
      expect(stored(env.MAIL).services['2026-12-19'][0].title).toBe('A'.repeat(MAX_TITLE));
    });

    it('trims, strips control characters, and trims again after cutting', async () => {
      const env = makeEnv();
      const messy = [
        { slot: 'pw', number: null, title: '  Amazing\u0000 Grace\u0007\n ' },
        { slot: 'kids', number: null, title: 'Two\tWords\r\nHere' },
        { slot: 'closing', number: null, title: `${'B'.repeat(99)} tail` },
      ];
      await put('2026-12-19', { songs: messy }, { env });
      expect(stored(env.MAIL).services['2026-12-19'].map((s) => s.title)).toEqual(['Amazing Grace', 'Two Words Here', 'B'.repeat(99)]);
    });

    it('does not split an emoji when cutting', () => {
      const out = cleanTitle(`${'a'.repeat(99)}😀😀`);
      expect(Array.from(out)).toHaveLength(100);
      expect(out.endsWith('😀')).toBe(true);
      expect(out).not.toMatch(/[\ud800-\udbff]$/);
    });

    it('a title that is only control characters counts as empty', async () => {
      const { res } = await put('2026-12-19', { songs: [{ slot: 'pw', number: null, title: '\u0000\u0001\u0002' }] });
      expect(res.status).toBe(400);
    });
  });

  describe('the stored document', () => {
    it('nothing stored yet: PUT starts a fresh document with just that date', async () => {
      const kv = makeKv();
      const { res } = await put('2026-12-19', { songs: SIX }, { env: makeEnv(kv) });
      expect(res.status).toBe(200);
      const doc = stored(kv);
      expect(Object.keys(doc.services)).toEqual(['2026-12-19']);
      expect(doc.v).toBe(1);
    });

    it.each([
      ['not JSON', 'garbage {'],
      ['JSON without services', '{"v":1}'],
      ['services of the wrong type', '{"v":1,"services":[]}'],
      ['an array', '[]'],
      ['the empty string', ''],
    ])('a stored value that is %s: GET reads empty, PUT answers 503 and writes nothing', async (_name, value) => {
      const kv = makeKv({ [HISTORY_KEY]: value });
      const env = makeEnv(kv);
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      expect((await (await call('/api/history', { env })).res.json())).toEqual({ v: 1, services: {} });
      const { res } = await put('2026-12-19', { songs: [{ slot: 'pw', number: 1, title: 'Secret Title' }] }, { env });
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'history_unavailable' });
      expect(kv.put).not.toHaveBeenCalled();
      expect(kv.store.get(HISTORY_KEY)).toBe(value);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0][0]).not.toContain('Secret Title');
    });

    it('leaves the other keys in the store untouched', async () => {
      const kv = makeKv({ 'user:abc': '{}', 'sent:ready:2026-12-19:abc': '1' });
      await put('2026-12-19', { songs: SIX }, { env: makeEnv(kv) });
      expect([...kv.store.keys()].sort()).toEqual([HISTORY_KEY, 'sent:ready:2026-12-19:abc', 'user:abc'].sort());
      expect(kv.put).toHaveBeenCalledTimes(1);
      expect(kv.list).not.toHaveBeenCalled();
    });

    it('answers 503 and logs only an error kind, never a title, when the write fails', async () => {
      const kv = makeKv();
      kv.put.mockRejectedValue(new Error('kv down: Secret Title'));
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const { res } = await put('2026-12-19', { songs: [{ slot: 'pw', number: 1, title: 'Secret Title' }] }, { env: makeEnv(kv) });
      expect(res.status).toBe(503);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0][0]).toBe(JSON.stringify({ kind: 'history-error', reason: 'write' }));
      expect(log.mock.calls[0][0]).not.toContain('Secret');
    });

    it('logs nothing on a successful save', async () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      await put('2026-12-19', { songs: SIX });
      expect(log).not.toHaveBeenCalled();
    });
  });
});

describe('sign-in check', () => {
  it('a request without a valid Access token gets 401 and never reaches the history', async () => {
    const env = makeEnv();
    for (const [path, method] of [['/api/history', 'GET'], ['/api/history/2026-12-19', 'PUT']]) {
      const { res, verify } = await call(path, { method, headers: own, ...(method === 'PUT' ? { payload: { songs: SIX } } : {}), env, ok: false });
      expect(verify).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'signed_out' });
    }
    expect(env.MAIL.get).not.toHaveBeenCalled();
    expect(env.MAIL.put).not.toHaveBeenCalled();
  });
});

describe('helpers', () => {
  it('isRealDate', () => {
    expect(isRealDate('2026-12-19')).toBe(true);
    expect(isRealDate('2026-02-30')).toBe(false);
    expect(isRealDate('')).toBe(false);
    expect(isRealDate(undefined)).toBe(false);
    expect(isRealDate('0000-01-01')).toBe(false);
  });
});
