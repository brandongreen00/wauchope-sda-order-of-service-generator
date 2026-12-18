// The shared hymn history (Cloudflare build only): one JSON document in KV (binding MAIL).
//
// GET /api/history              the whole document, or an empty one when nothing is stored yet.
// PUT /api/history/<YYYY-MM-DD> replaces that one service's songs: { songs: [{ slot, number, title }] }.
//
// KV key `hymn-history:v1`: { v: 1, services: { "2026-12-19": [{ slot, number, title }, ...] }, updatedAt }.
// It holds only dates, slots, hymn numbers and titles: no names, no sign-in email. The key shares no
// prefix with mail:, user:, sent: or send-count:. A save is read, replace one date, write: two saves in
// the same minute can lose one (accepted). Nothing here logs a title, only an error kind.
import { PREFIX, jsonResponse } from './routing.js';
import { fromOwnPage } from './send.js';

export const HISTORY_KEY = 'hymn-history:v1';
export const MAX_BODY_BYTES = 8 * 1024;
export const MAX_SONGS = 20;
export const MAX_TITLE = 100;
export const MIN_NUMBER = 1;
export const MAX_NUMBER = 695;
export const SLOTS = ['pw', 'kids', 'invocational', 'postOffering', 'beforeSermon', 'closing'];

const BASE = `${PREFIX}/api/history`;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const isHistoryPath = (path) => path === BASE || path.startsWith(`${BASE}/`);

const emptyDoc = () => ({ v: 1, services: {} });

/** True for a real calendar date written YYYY-MM-DD (2026-02-30 is not one). */
export function isRealDate(text) {
  const m = DATE.exec(String(text ?? ''));
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return y >= 1 && date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** A title with control characters turned to spaces, spaces collapsed, trimmed, cut to MAX_TITLE characters. */
export function cleanTitle(value) {
  // \s also covers the Unicode line and paragraph separators.
  const spaced = String(value).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(spaced).slice(0, MAX_TITLE).join('').trim();
}

/** A stored value as a document, or null when it is not JSON or not shaped like one. */
function parseDoc(raw) {
  try {
    const doc = JSON.parse(raw);
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
    if (!doc.services || typeof doc.services !== 'object' || Array.isArray(doc.services)) return null;
    return { ...doc, v: 1 };
  } catch {
    return null;
  }
}

/** For GET: the stored document, or an empty one when nothing is stored or it can't be read. */
async function readDoc(env) {
  const raw = await env.MAIL.get(HISTORY_KEY);
  return (raw == null ? null : parseDoc(raw)) ?? emptyDoc();
}

/** Validates the parsed PUT body. Returns { ok: true, songs } or { ok: false, error }. */
export function validateSongs(body) {
  const bad = (error) => ({ ok: false, error });
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(body.songs)) return bad('bad_request');
  if (body.songs.length === 0) return bad('no_songs');
  if (body.songs.length > MAX_SONGS) return bad('too_many_songs');
  const songs = [];
  for (const s of body.songs) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return bad('invalid_song');
    if (!SLOTS.includes(s.slot)) return bad('invalid_slot');
    const number = s.number ?? null;
    if (number !== null && (!Number.isInteger(number) || number < MIN_NUMBER || number > MAX_NUMBER)) return bad('invalid_number');
    if (s.title != null && typeof s.title !== 'string') return bad('invalid_title');
    const title = cleanTitle(s.title ?? '');
    if (number === null && title === '') return bad('empty_song');
    songs.push({ slot: s.slot, number, title });
  }
  return { ok: true, songs };
}

async function handleGet(request, env) {
  if (request.method !== 'GET') return jsonResponse({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
  try {
    return jsonResponse(await readDoc(env));
  } catch {
    console.log(JSON.stringify({ kind: 'history-error', reason: 'read' }));
    return jsonResponse({ error: 'history_unavailable' }, 503);
  }
}

async function handlePut(date, request, env, now) {
  if (request.method !== 'PUT') return jsonResponse({ error: 'method_not_allowed' }, 405, { Allow: 'PUT' });
  if (!fromOwnPage(request)) return jsonResponse({ error: 'forbidden' }, 403);
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') ?? '')) {
    return jsonResponse({ error: 'unsupported_media_type' }, 415);
  }
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return jsonResponse({ error: 'too_large' }, 413);
  let text;
  try {
    text = await request.text();
  } catch {
    return jsonResponse({ error: 'bad_request' }, 400);
  }
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return jsonResponse({ error: 'too_large' }, 413);
  if (!isRealDate(date)) return jsonResponse({ error: 'invalid_date' }, 400);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return jsonResponse({ error: 'bad_request' }, 400);
  }
  const checked = validateSongs(body);
  if (!checked.ok) return jsonResponse({ error: checked.error }, 400);

  try {
    // A fresh document only when nothing is stored: a stored value that can't be read is never
    // overwritten (that would drop every other week).
    const raw = await env.MAIL.get(HISTORY_KEY);
    const doc = raw == null ? emptyDoc() : parseDoc(raw);
    if (!doc) {
      console.log(JSON.stringify({ kind: 'history-error', reason: 'unreadable' }));
      return jsonResponse({ error: 'history_unavailable' }, 503);
    }
    doc.services[date] = checked.songs;
    doc.updatedAt = now().toISOString();
    await env.MAIL.put(HISTORY_KEY, JSON.stringify(doc));
  } catch {
    console.log(JSON.stringify({ kind: 'history-error', reason: 'write' }));
    return jsonResponse({ error: 'history_unavailable' }, 503);
  }
  return jsonResponse({ ok: true });
}

/** GET /api/history and PUT /api/history/<date>. `now` is injectable for tests. */
export function handleHistory(path, request, env, { now = () => new Date() } = {}) {
  if (path === BASE) return handleGet(request, env);
  const rest = path.slice(BASE.length + 1);
  if (rest === '' || rest.includes('/')) return jsonResponse({ error: 'not_found' }, 404);
  return handlePut(rest, request, env, now);
}
