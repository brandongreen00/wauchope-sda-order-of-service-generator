import { describe, it, expect, vi } from 'vitest';
import { fetchHistory, saveWeek } from '../../src/history/client.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const SONGS = [
  { slot: 'invocational', number: 1, title: 'Praise to the Lord' },
  { slot: 'kids', number: null, title: 'Made up kids song' },
];
const DOC = { v: 1, services: { '2026-12-12': SONGS }, updatedAt: '2026-12-12T00:00:00Z' };

describe('fetchHistory', () => {
  it('reads api/history same-origin, without following redirects, and returns the document', async () => {
    const fetchImpl = vi.fn(async () => json(DOC));
    expect(await fetchHistory({ base: '/', fetchImpl })).toEqual(DOC);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/api/history');
    expect(init).toMatchObject({ redirect: 'manual', credentials: 'same-origin' });
    expect(init.method ?? 'GET').toBe('GET');
  });

  it('puts the app base in front of the path', async () => {
    const fetchImpl = vi.fn(async () => json(DOC));
    await fetchHistory({ base: '/app/', fetchImpl });
    expect(fetchImpl.mock.calls[0][0]).toBe('/app/api/history');
  });

  it('gives null for a 401, a 5xx and a signed-out redirect', async () => {
    expect(await fetchHistory({ fetchImpl: async () => json({ error: 'x' }, 401) })).toBeNull();
    expect(await fetchHistory({ fetchImpl: async () => json({ error: 'history_unavailable' }, 503) })).toBeNull();
    const redirect = { ok: false, status: 0, type: 'opaqueredirect', headers: new Headers() };
    expect(await fetchHistory({ fetchImpl: async () => redirect })).toBeNull();
  });

  it('gives null for a 200 login page and for JSON that is not a document', async () => {
    const html = async () => new Response('<html>sign in</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    expect(await fetchHistory({ fetchImpl: html })).toBeNull();
    const badJson = async () => new Response('{nope', { status: 200, headers: { 'Content-Type': 'application/json' } });
    expect(await fetchHistory({ fetchImpl: badJson })).toBeNull();
    expect(await fetchHistory({ fetchImpl: async () => json({ v: 1 }) })).toBeNull();
    expect(await fetchHistory({ fetchImpl: async () => json({ services: [] }) })).toBeNull();
    expect(await fetchHistory({ fetchImpl: async () => json(null) })).toBeNull();
  });

  it('gives null for a document with no services (an empty store is "no history")', async () => {
    expect(await fetchHistory({ fetchImpl: async () => json({ v: 1, services: {} }) })).toBeNull();
    expect(await fetchHistory({ fetchImpl: async () => json({ services: {} }) })).toBeNull();
  });

  it('gives null when the network fails or the request times out', async () => {
    expect(await fetchHistory({ fetchImpl: async () => { throw new TypeError('offline'); } })).toBeNull();
    // A fetch that only ends when it is aborted.
    const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    expect(await fetchHistory({ fetchImpl: hang, timeoutMs: 20 })).toBeNull();
  });
});

describe('saveWeek', () => {
  it('PUTs the songs as JSON to the date, same-origin, and returns true on ok', async () => {
    const fetchImpl = vi.fn(async () => json({ ok: true }));
    expect(await saveWeek({ base: '/', date: '2026-12-19', songs: SONGS, fetchImpl })).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/api/history/2026-12-19');
    expect(init).toMatchObject({ method: 'PUT', redirect: 'manual', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } });
    expect(JSON.parse(init.body)).toEqual({ songs: SONGS });
  });

  it('returns false, never throws, for a 400, 401, 503, a login page, a bad body, a redirect, a network error and a timeout', async () => {
    const date = '2026-12-19';
    const ng = (fetchImpl, extra = {}) => saveWeek({ date, songs: SONGS, fetchImpl, ...extra });
    expect(await ng(async () => json({ error: 'invalid_songs' }, 400))).toBe(false);
    expect(await ng(async () => json({ error: 'x' }, 401))).toBe(false);
    expect(await ng(async () => json({ error: 'history_unavailable' }, 503))).toBe(false);
    expect(await ng(async () => new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } }))).toBe(false);
    expect(await ng(async () => new Response('{nope', { status: 200, headers: { 'Content-Type': 'application/json' } }))).toBe(false);
    expect(await ng(async () => json({ ok: false }))).toBe(false);
    expect(await ng(async () => ({ ok: false, status: 0, type: 'opaqueredirect', headers: new Headers() }))).toBe(false);
    expect(await ng(async () => { throw new TypeError('offline'); })).toBe(false);
    const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    expect(await ng(hang, { timeoutMs: 20 })).toBe(false);
  });

  it('skips without calling the server when there are no songs or no valid date', async () => {
    const fetchImpl = vi.fn(async () => json({ ok: true }));
    expect(await saveWeek({ date: '2026-12-19', songs: [], fetchImpl })).toBe(false);
    expect(await saveWeek({ date: '2026-12-19', songs: undefined, fetchImpl })).toBe(false);
    expect(await saveWeek({ date: null, songs: SONGS, fetchImpl })).toBe(false);
    expect(await saveWeek({ date: '../me', songs: SONGS, fetchImpl })).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
