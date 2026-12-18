// Reading and saving the shared hymn history (Cloudflare build only: App loads this module
// through a dynamic import() under __PREFILL__, so the Pages build never contains it).
// Requests are same-origin and never follow a redirect: an expired Access session answers with a
// redirect to its login page, which counts as signed out. Neither function throws.

const FETCH_TIMEOUT_MS = 10000;
const SAVE_TIMEOUT_MS = 10000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const isJson = (r) => /json/i.test(r?.headers?.get?.('content-type') ?? '');

async function timedFetch(fetchImpl, url, init, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetchImpl(url, { ...init, redirect: 'manual', credentials: 'same-origin', signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * GET api/history: the stored document { v, services: { 'YYYY-MM-DD': [{ slot, number, title }] } },
 * or null when there is nothing usable: any failure, a signed-out redirect, a login page, a body
 * that isn't JSON, or a document with no services (an empty store counts as "no history").
 */
export async function fetchHistory({ base = '/', fetchImpl = (...a) => fetch(...a), timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  try {
    const r = await timedFetch(fetchImpl, `${base}api/history`, { cache: 'no-store' }, timeoutMs);
    if (!r.ok || !isJson(r)) return null;
    const doc = await r.json();
    const services = doc?.services;
    if (!services || typeof services !== 'object' || Array.isArray(services)) return null;
    return Object.keys(services).length ? doc : null;
  } catch {
    return null;
  }
}

/**
 * PUT api/history/<date> with { songs }: replaces that one service. Returns true when the Worker
 * said ok, false for anything else, including a skip: with no songs or no valid date it returns
 * false without calling the server (a form with no songs never wipes a week). Callers that must
 * not report that as a failure (SendPanel) check for songs and a date before calling.
 */
export async function saveWeek({ base = '/', date, songs, fetchImpl = (...a) => fetch(...a), timeoutMs = SAVE_TIMEOUT_MS } = {}) {
  if (typeof date !== 'string' || !DATE_RE.test(date) || !Array.isArray(songs) || songs.length === 0) return false;
  try {
    const r = await timedFetch(
      fetchImpl,
      `${base}api/history/${date}`,
      { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ songs }) },
      timeoutMs,
    );
    if (!r.ok || !isJson(r)) return false;
    return (await r.json())?.ok === true;
  } catch {
    return false;
  }
}
