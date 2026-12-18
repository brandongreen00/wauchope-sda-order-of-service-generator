// Email digests for the Worker's readiness check (see src/prefill/readiness.js).
// The browser's readers run here on parse5 (worker/html.js). Each saved email gets one digest key,
// `digest:<same hash as its mail: key>`, whose metadata holds the digest, so one KV list reads them all.
import { parseEmail } from '../src/prefill/mime.js';
import { digestParsed, unreadableDigest, itemFromDigest, DIGEST_VERSION } from '../src/prefill/readiness.js';
import { parse5Html } from './html.js';

export const DIGEST_TTL = 4838400; // 8 weeks, as the mail itself
const WINDOW_MS = 21 * 24 * 3600 * 1000; // the same window as /api/emails
const MAX_PAGES = 3;

export async function digestMail(bytes) {
  try {
    return digestParsed(await parseEmail(bytes, { html: parse5Html }));
  } catch {
    return unreadableDigest();
  }
}

export const digestKeyFor = (mailKey) => `digest:${mailKey.slice('mail:'.length)}`;

export async function storeDigest(env, mailKey, { kind, receivedAt }, digest) {
  await env.MAIL.put(digestKeyFor(mailKey), '', { expirationTtl: DIGEST_TTL, metadata: { kind, receivedAt, d: digest } });
}

async function listPrefix(env, prefix) {
  const out = [];
  let cursor;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await env.MAIL.list(cursor ? { prefix, cursor } : { prefix });
    out.push(...res.keys);
    if (res.list_complete !== false || !res.cursor) break;
    cursor = res.cursor;
  }
  return out;
}

const recent = (m, now) => {
  const t = Date.parse(m?.receivedAt);
  return !Number.isNaN(t) && t >= now - WINDOW_MS;
};

/**
 * The assemblePrefill items for the emails received in the last 21 days, from their digests.
 * `fresh` ({ id, kind, receivedAt, digest }) is an email just stored, which a KV list may not show yet.
 * With `backfill` > 0, up to that many recent emails without a usable digest are parsed and given one
 * (mail saved before digests existed, or whose digest was lost); each costs a parse, so keep it small.
 */
export async function loadDigestItems(env, { now = Date.now(), fresh = null, backfill = 0 } = {}) {
  const byId = new Map();
  for (const k of await listPrefix(env, 'digest:')) {
    const m = k.metadata;
    if (!recent(m, now) || m?.d?.v !== DIGEST_VERSION) continue;
    byId.set(k.name.slice('digest:'.length), { id: k.name.slice('digest:'.length), kind: m.kind, receivedAt: m.receivedAt, digest: m.d });
  }
  if (fresh) byId.set(fresh.id, fresh);

  if (backfill > 0) {
    const missing = (await listPrefix(env, 'mail:'))
      .filter((k) => recent(k.metadata, now) && k.metadata?.kind && !byId.has(k.name.slice('mail:'.length)))
      .sort((a, b) => Date.parse(b.metadata.receivedAt) - Date.parse(a.metadata.receivedAt))
      .slice(0, backfill);
    for (const k of missing) {
      const bytes = await env.MAIL.get(k.name, 'arrayBuffer');
      if (bytes == null) continue;
      const digest = await digestMail(new Uint8Array(bytes));
      const { kind, receivedAt } = k.metadata;
      await storeDigest(env, k.name, { kind, receivedAt }, digest);
      byId.set(k.name.slice('mail:'.length), { id: k.name.slice('mail:'.length), kind, receivedAt, digest });
    }
  }
  return [...byId.values()].map(itemFromDigest);
}
