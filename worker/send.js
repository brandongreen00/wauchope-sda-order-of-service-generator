// Sending the order of service by email from the app (Cloudflare build only).
//
// GET  /api/me    who is signed in, whether sending is set up, and the default recipients.
// POST /api/send  one email through Resend's HTTP API with the browser-built PDF attached.
//
// Sending is off until both the RESEND_API_KEY secret and the SEND_FROM_LOCAL / SEND_FROM_DOMAIN
// vars exist: /api/me then says { enabled: false } and /api/send answers 503 send_disabled.
// Nothing here logs an address, a name or the PDF: a failure logs only Resend's status and error name.
//
// Resend's request (https://resend.com/docs/api-reference/emails/send-email): POST
// https://api.resend.com/emails with "Authorization: Bearer <key>" and a JSON body of from, to
// (an array of strings, max 50), cc (a string or an array), subject, reply_to, html, text and attachments, where each
// attachment is { filename, content } and content is "a buffer or Base64 string"; the content type
// is "derived from the filename property" when not set. An optional Idempotency-Key header (unique
// per request, at most 256 characters, kept 24 hours) stops a retried request from sending twice.
// The answer is { id }. Errors: https://resend.com/docs/api-reference/errors.
import { jsonResponse } from './routing.js';
import { MAX_RECIPIENTS, copyAddress, isEmail, normaliseEmail, parseAddressList, sameEmail } from '../src/send/address.js';

export const RESEND_URL = 'https://api.resend.com/emails';
export const MAX_PDF_BYTES = 2 * 1024 * 1024;
// Base64 is 4 bytes for every 3, plus room for the rest of the JSON.
export const MAX_BODY_BYTES = Math.ceil(MAX_PDF_BYTES / 3) * 4 + 16 * 1024;
export const DAILY_LIMIT = 20;
const COUNT_TTL = 2 * 86400;
const RESEND_TIMEOUT_MS = 20000;
const MAX_NAME = 60;
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** The From address, or null when the vars are missing or make no address. */
export function fromAddress(env) {
  const local = String(env.SEND_FROM_LOCAL ?? '').trim();
  const domain = String(env.SEND_FROM_DOMAIN ?? '').trim();
  const addr = `${local}@${domain}`;
  return local && domain && isEmail(addr) ? addr : null;
}

export function sendEnabled(env) {
  return typeof env.RESEND_API_KEY === 'string' && env.RESEND_API_KEY.trim() !== '' && fromAddress(env) !== null;
}

/** A display name safe inside a quoted header phrase: no quotes, backslashes, angle brackets or controls. */
export function cleanName(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f"\\<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME)
    .trim();
}

/** "Sabbath 19 December 2026" for a valid YYYY-MM-DD, else null. */
export function sabbathLabel(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return `${d} ${MONTHS[mo - 1]} ${y}`;
}

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Subject, file name and both bodies. Pure, so tests can check the wording. */
export function composeEmail({ date, sender }) {
  const label = sabbathLabel(date);
  const subject = label ? `Order of Service — Sabbath ${label}` : 'Order of Service';
  const filename = label ? `Order of Service - ${label}.pdf` : 'Order of Service.pdf';
  const what = label ? `the order of service for Sabbath ${label}` : 'the order of service';
  const text = [
    'Hello,',
    '',
    `Attached is ${what} (PDF).`,
    '',
    `Sent by ${sender} with the Order of Service app. Reply to this email to reach them.`,
  ].join('\n');
  const html = [
    '<p>Hello,</p>',
    `<p>Attached is ${escapeHtml(what)} (PDF).</p>`,
    `<p style="color:#5c584f">Sent by ${escapeHtml(sender)} with the Order of Service app. Reply to this email to reach them.</p>`,
  ].join('\n');
  return { subject, filename, text, html };
}

const B64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Decoded size of a base64 string, or -1 when it is not base64. */
function base64Size(s) {
  if (typeof s !== 'string' || s.length === 0 || s.length % 4 !== 0 || !B64.test(s)) return -1;
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  return (s.length / 4) * 3 - pad;
}

// "%PDF-" is "JVBERi0" in base64.
const looksLikePdf = (s) => s.startsWith('JVBERi0');

/** Validates the parsed JSON body. Returns { ok: true, value } or { ok: false, error, status }. */
export function validateSendBody(body) {
  const bad = (error, status = 400) => ({ ok: false, error, status });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return bad('bad_request');
  const { to, replyTo, name, date, pdf, idempotencyKey } = body;

  if (!Array.isArray(to) || to.length === 0) return bad('no_recipients');
  if (to.length > MAX_RECIPIENTS) return bad('too_many_recipients');
  const recipients = [];
  for (const raw of to) {
    if (typeof raw !== 'string') return bad('invalid_recipient');
    const a = normaliseEmail(raw);
    if (!isEmail(a)) return bad('invalid_recipient');
    if (!recipients.some((b) => sameEmail(a, b))) recipients.push(a);
  }

  if (typeof replyTo !== 'string' || !isEmail(normaliseEmail(replyTo))) return bad('invalid_reply_to');
  if (name != null && typeof name !== 'string') return bad('bad_request');
  if (date != null && date !== '' && sabbathLabel(date) === null) return bad('invalid_date');
  if (idempotencyKey != null && (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(idempotencyKey))) {
    return bad('bad_request');
  }

  const size = base64Size(pdf);
  if (size < 0) return bad('invalid_pdf');
  if (size > MAX_PDF_BYTES) return bad('pdf_too_large', 413);
  if (!looksLikePdf(pdf)) return bad('invalid_pdf');

  return {
    ok: true,
    value: {
      to: recipients,
      replyTo: normaliseEmail(replyTo),
      name: cleanName(name),
      date: date || null,
      pdf,
      idempotencyKey: idempotencyKey || null,
    },
  };
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The KV key of a user's count for today (UTC). The address is hashed, so no key holds it. */
export async function countKey(email, now = new Date()) {
  return `send-count:${now.toISOString().slice(0, 10)}:${(await sha256Hex(String(email).toLowerCase())).slice(0, 32)}`;
}

/** GET /api/me */
export function handleMe(request, env, auth) {
  if (request.method !== 'GET') return jsonResponse({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
  const enabled = sendEnabled(env);
  return jsonResponse({
    email: auth.email,
    send: { enabled, defaultRecipients: enabled ? parseAddressList(env.DEFAULT_RECIPIENTS) : [] },
  });
}

/** A same-origin POST from the app's own page: Origin must be this origin, and Sec-Fetch-Site (when sent) same-origin. */
export function fromOwnPage(request) {
  const origin = request.headers.get('Origin');
  if (!origin || origin !== new URL(request.url).origin) return false;
  const site = request.headers.get('Sec-Fetch-Site');
  return site == null || site === 'same-origin';
}

/** POST /api/send. `fetchImpl` is injectable for tests. */
export async function handleSend(request, env, auth, { fetchImpl = (...a) => fetch(...a), now = () => new Date() } = {}) {
  if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
  if (!fromOwnPage(request)) return jsonResponse({ error: 'forbidden' }, 403);
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') ?? '')) {
    return jsonResponse({ error: 'unsupported_media_type' }, 415);
  }
  if (!sendEnabled(env)) return jsonResponse({ error: 'send_disabled' }, 503);

  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return jsonResponse({ error: 'pdf_too_large' }, 413);
  let text;
  try {
    text = await request.text();
  } catch {
    return jsonResponse({ error: 'bad_request' }, 400);
  }
  if (text.length > MAX_BODY_BYTES) return jsonResponse({ error: 'pdf_too_large' }, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return jsonResponse({ error: 'bad_request' }, 400);
  }
  const checked = validateSendBody(body);
  if (!checked.ok) return jsonResponse({ error: checked.error }, checked.status);
  const msg = checked.value;

  const key = await countKey(auth.email, now());
  const count = Number(await env.MAIL.get(key)) || 0;
  if (count >= DAILY_LIMIT) return jsonResponse({ error: 'daily_limit', limit: DAILY_LIMIT }, 429);

  const sender = msg.name || auth.email;
  // The sender gets a copy (Resend adds none itself): the signed-in address, else the reply address,
  // and none when they are already a recipient. Worked out here; the browser sends no cc.
  // A cc does not count toward MAX_RECIPIENTS or the daily count.
  const cc = copyAddress({ accessEmail: auth.email, replyTo: msg.replyTo, to: msg.to });
  const { subject, filename, text: plain, html } = composeEmail({ date: msg.date, sender });
  const headers = { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' };
  if (msg.idempotencyKey) headers['Idempotency-Key'] = `oos-send/${msg.idempotencyKey}`;

  let res;
  try {
    res = await fetchImpl(RESEND_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        from: `"${cleanName(sender)} via Order of Service" <${fromAddress(env)}>`,
        to: msg.to,
        ...(cc ? { cc: [cc] } : {}),
        reply_to: msg.replyTo,
        subject,
        text: plain,
        html,
        attachments: [{ filename, content: msg.pdf }],
      }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
  } catch (err) {
    console.log(JSON.stringify({ kind: 'send-error', reason: err?.name === 'TimeoutError' ? 'timeout' : 'network' }));
    return jsonResponse({ error: 'send_failed' }, 502);
  }

  if (!res.ok) {
    let name = null;
    try {
      const e = await res.json();
      if (typeof e?.name === 'string') name = e.name.slice(0, 60);
    } catch {
      // No JSON body: the status is enough.
    }
    console.log(JSON.stringify({ kind: 'send-error', status: res.status, name }));
    return jsonResponse({ error: res.status === 429 ? 'provider_busy' : 'send_failed' }, 502);
  }

  let id = null;
  try {
    const r = await res.json();
    if (typeof r?.id === 'string') id = r.id;
  } catch {
    // Sent all the same.
  }
  // One KV write per sent email (none for refusals or failures).
  await env.MAIL.put(key, String(count + 1), { expirationTtl: COUNT_TTL });
  return jsonResponse({ ok: true, id, sent: msg.to.length });
}
