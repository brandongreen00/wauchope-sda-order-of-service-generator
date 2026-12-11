import { parseEmail } from './mime.js';
import { createMatcher, loadHymnal } from './hymnal.js';
import { assemblePrefill } from './assemble.js';

// Reads the saved emails from the Worker API and turns them into a prefill.
// Only reachable through the dynamic import in run.js (Cloudflare build).
// Every request is same-origin and never follows a redirect: an expired Access
// session answers with a redirect to the login page, which counts as signed out.

const USEFUL_KINDS = new Set(['bulletin', 'pastor', 'forward']);
export const MAX_EMAILS = 12;

class SignedOut extends Error {}

const isJson = (r) => /json/i.test(r.headers?.get?.('content-type') ?? '');

function checkAuth(r) {
  if (r.type === 'opaqueredirect' || r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400)) {
    throw new SignedOut();
  }
}

async function getJson(fetchImpl, url) {
  const r = await fetchImpl(url, { redirect: 'manual', credentials: 'same-origin' });
  checkAuth(r);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  if (!isJson(r)) throw new SignedOut(); // a login page served with 200
  try {
    return await r.json();
  } catch {
    throw new SignedOut();
  }
}

export async function loadPrefill({ base = '/', now = new Date(), fetchImpl = (...a) => fetch(...a) } = {}) {
  let list;
  try {
    await getJson(fetchImpl, `${base}api/ping`);
    list = await getJson(fetchImpl, `${base}api/emails`);
  } catch (err) {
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
    matcher = createMatcher(await loadHymnal(fetchImpl, base));
  } catch {
    matcher = createMatcher([]);
    failed = true;
  }

  const items = [];
  try {
    const results = await Promise.all(
      emails.map(async (e) => {
        try {
          const r = await fetchImpl(`${base}api/emails/${encodeURIComponent(e.id)}`, { redirect: 'manual', credentials: 'same-origin' });
          checkAuth(r);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const raw = new Uint8Array(await r.arrayBuffer());
          let parsed;
          try {
            parsed = await parseEmail(raw);
          } catch (err) {
            parsed = { error: String(err?.message ?? err) };
          }
          return { id: e.id, kind: e.kind, receivedAt: e.receivedAt, parsed };
        } catch (err) {
          if (err instanceof SignedOut) throw err;
          failed = true;
          return null;
        }
      }),
    );
    for (const r of results) if (r) items.push(r);
  } catch (err) {
    if (err instanceof SignedOut) return { status: 'signedOut' };
    return { status: 'network', error: err };
  }

  const prefill = assemblePrefill({ items, now, matcher });
  if (!list?.emails?.length) return { status: 'empty', prefill };
  return { status: failed ? 'partial' : 'ok', prefill };
}
