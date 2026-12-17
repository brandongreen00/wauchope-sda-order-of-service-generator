import { parseEmail } from './mime.js';
import { createMatcher, loadHymnal } from './hymnal.js';
import { assemblePrefill } from './assemble.js';

// Reads the saved emails from the Worker API and turns them into a prefill.
// Only reachable through the dynamic import in App.jsx (Cloudflare build).
// Every request is same-origin and never follows a redirect: an expired Access
// session answers with a redirect to the login page, which counts as signed out.
// Every request has a deadline; a timeout counts as a network failure (Retry).
// An external AbortSignal cancels everything in flight and nothing is applied.
// onProgress({ stage, done, total }) is told how far a load has got: 'checking'
// (the ping), 'listing' (the email list), 'reading' (done of total emails
// fetched and parsed, ticking as each parallel fetch finishes) and 'filling'
// (assembling the prefill). It never fires after an abort.

const USEFUL_KINDS = new Set(['bulletin', 'pastor', 'forward']);
const MAX_EMAILS = 12;
export const REQUEST_TIMEOUT_MS = 15000;

class SignedOut extends Error {}
class TimedOut extends Error {}
class Aborted extends Error {}

const isJson = (r) => /json/i.test(r.headers?.get?.('content-type') ?? '');

function checkAuth(r) {
  if (r.type === 'opaqueredirect' || r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400)) {
    throw new SignedOut();
  }
}

/**
 * Runs fn(signal) with a deadline and an outer cancel. The inner signal is aborted on either, and the
 * returned promise rejects even if fn ignores the signal (so a stuck request cannot hang the load).
 */
function timed(outer, ms, fn) {
  return new Promise((resolve, reject) => {
    if (outer?.aborted) {
      reject(new Aborted());
      return;
    }
    const ctl = new AbortController();
    let timer;
    const onOuter = () => fail(new Aborted());
    const cleanup = () => {
      clearTimeout(timer);
      outer?.removeEventListener?.('abort', onOuter);
    };
    const fail = (err) => {
      cleanup();
      ctl.abort();
      reject(err);
    };
    timer = setTimeout(() => fail(new TimedOut('timeout')), ms);
    outer?.addEventListener?.('abort', onOuter, { once: true });
    Promise.resolve()
      .then(() => fn(ctl.signal))
      .then(
        (v) => {
          cleanup();
          resolve(v);
        },
        (e) => {
          cleanup();
          reject(outer?.aborted ? new Aborted() : e);
        },
      );
  });
}

const sameOrigin = (signal) => ({ redirect: 'manual', credentials: 'same-origin', signal });

function getJson(fetchImpl, url, outer, ms) {
  return timed(outer, ms, async (signal) => {
    const r = await fetchImpl(url, sameOrigin(signal));
    checkAuth(r);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    if (!isJson(r)) throw new SignedOut(); // a login page served with 200
    try {
      return await r.json();
    } catch {
      throw new SignedOut();
    }
  });
}

export async function loadPrefill({
  base = '/',
  now = new Date(),
  fetchImpl = (...a) => fetch(...a),
  signal,
  timeoutMs = REQUEST_TIMEOUT_MS,
  onProgress,
} = {}) {
  const progress = (stage, done = 0, total = 0) => {
    if (!onProgress || signal?.aborted) return;
    try {
      onProgress({ stage, done, total });
    } catch {
      // A broken listener must not break the load.
    }
  };

  let list;
  try {
    progress('checking');
    await getJson(fetchImpl, `${base}api/ping`, signal, timeoutMs);
    progress('listing');
    list = await getJson(fetchImpl, `${base}api/emails`, signal, timeoutMs);
  } catch (err) {
    if (err instanceof Aborted) return { status: 'aborted' };
    if (err instanceof SignedOut) return { status: 'signedOut' };
    return { status: 'network', error: err };
  }

  const emails = (Array.isArray(list?.emails) ? list.emails : [])
    .filter((e) => e && typeof e.id === 'string' && USEFUL_KINDS.has(e.kind))
    .sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime())
    .slice(0, MAX_EMAILS);

  let matcher;
  let failed = false;
  try {
    // The hymnal promise is cached across loads; an abort or timeout makes it fail and clears the cache.
    matcher = createMatcher(await timed(signal, timeoutMs, (s) => loadHymnal((url, init) => fetchImpl(url, { ...init, signal: s }), base)));
  } catch (err) {
    if (err instanceof Aborted) return { status: 'aborted' };
    matcher = createMatcher([]);
    failed = true;
  }

  const items = [];
  let finished = 0;
  progress('reading', 0, emails.length);
  try {
    const results = await Promise.all(
      emails.map(async (e) => {
        try {
          const got = await timed(signal, timeoutMs, async (s) => {
            const r = await fetchImpl(`${base}api/emails/${encodeURIComponent(e.id)}`, sameOrigin(s));
            checkAuth(r);
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const raw = new Uint8Array(await r.arrayBuffer());
            let parsed;
            try {
              parsed = await parseEmail(raw);
            } catch (err) {
              parsed = { error: String(err?.message ?? err) };
            }
            if (parsed?.error) failed = true;
            return { id: e.id, kind: e.kind, receivedAt: e.receivedAt, parsed };
          });
          progress('reading', ++finished, emails.length);
          return got;
        } catch (err) {
          if (err instanceof SignedOut || err instanceof Aborted) throw err;
          failed = true;
          progress('reading', ++finished, emails.length);
          return null;
        }
      }),
    );
    for (const r of results) if (r) items.push(r);
  } catch (err) {
    if (err instanceof Aborted) return { status: 'aborted' };
    if (err instanceof SignedOut) return { status: 'signedOut' };
    return { status: 'network', error: err };
  }

  progress('filling', emails.length, emails.length);
  const prefill = assemblePrefill({ items, now, matcher });
  const emailIds = emails.map((e) => e.id);
  if (!list?.emails?.length) return { status: 'empty', prefill, emailIds };
  if (emails.length > 0 && items.length === 0) {
    // Emails are saved but none could be fetched: say so instead of "No emails received yet".
    prefill.notices = prefill.notices.filter((n) => n.kind !== 'nothingSaved');
    prefill.notices.push({ kind: 'unreadable', text: "Couldn't read any of the saved emails" });
    return { status: 'partial', prefill, emailIds };
  }
  return { status: failed ? 'partial' : 'ok', prefill, emailIds };
}
