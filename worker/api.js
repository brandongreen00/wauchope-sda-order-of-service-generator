// The API (JSON, never redirects): the saved emails, sending (see send.js) and the hymn history (see history.js). Reached only after the Access token check.
import { PREFIX, jsonResponse } from './routing.js';
import { handleMe, handleSend } from './send.js';
import { handleHistory, isHistoryPath } from './history.js';

const WINDOW_MS = 21 * 24 * 3600 * 1000;
const MAX_PAGES = 3;
const ID = /^[0-9a-f]{64}$/;

export async function handleApi(path, request, env, auth, deps = {}) {
  if (path === `${PREFIX}/api/me`) return handleMe(request, env, auth);
  if (path === `${PREFIX}/api/send`) return handleSend(request, env, auth, deps.send);
  if (isHistoryPath(path)) return handleHistory(path, request, env, deps.history);
  if (request.method !== 'GET') return jsonResponse({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
  const base = `${PREFIX}/api/emails`;
  if (path === base) return listEmails(env);
  if (path.startsWith(`${base}/`)) {
    const id = path.slice(base.length + 1);
    if (!ID.test(id)) return jsonResponse({ error: 'not_found' }, 404);
    const body = await env.MAIL.get(`mail:${id}`, 'arrayBuffer');
    if (body == null) return jsonResponse({ error: 'not_found' }, 404);
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'",
        'Cache-Control': 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
      },
    });
  }
  return jsonResponse({ error: 'not_found' }, 404);
}

async function listEmails(env) {
  const cutoff = Date.now() - WINDOW_MS;
  const emails = [];
  let cursor;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await env.MAIL.list(cursor ? { prefix: 'mail:', cursor } : { prefix: 'mail:' });
    for (const k of res.keys) {
      const m = k.metadata;
      const t = Date.parse(m?.receivedAt);
      if (!m || Number.isNaN(t) || t < cutoff) continue;
      emails.push({ id: k.name.slice('mail:'.length), kind: m.kind, receivedAt: m.receivedAt, subject: m.subject, date: m.date });
    }
    if (res.list_complete !== false || !res.cursor) break;
    cursor = res.cursor;
  }
  emails.sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
  return jsonResponse({ emails });
}
