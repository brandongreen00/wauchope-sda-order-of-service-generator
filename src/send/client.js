// Sending and sharing the built PDF (Cloudflare build only, through SendPanel).
// Requests are same-origin and never follow a redirect: an expired Access session answers with a
// redirect to its login page, which counts as signed out.

export const SEND_TIMEOUT_MS = 30000;
const CONFIG_TIMEOUT_MS = 10000;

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
 * GET /api/me: { email, enabled, defaultRecipients }. Any failure (signed out, offline, an older
 * Worker without the route) gives { email: '', enabled: false, defaultRecipients: [] }.
 */
export async function fetchSendConfig({ base = '/', fetchImpl = (...a) => fetch(...a) } = {}) {
  const off = { email: '', enabled: false, defaultRecipients: [] };
  try {
    const r = await timedFetch(fetchImpl, `${base}api/me`, {}, CONFIG_TIMEOUT_MS);
    if (!r.ok || !isJson(r)) return off;
    const body = await r.json();
    return {
      email: typeof body?.email === 'string' ? body.email : '',
      enabled: body?.send?.enabled === true,
      defaultRecipients: Array.isArray(body?.send?.defaultRecipients)
        ? body.send.defaultRecipients.filter((a) => typeof a === 'string')
        : [],
    };
  } catch {
    return off;
  }
}

/** The blob's bytes as base64 (chunked, so a large PDF doesn't overflow the argument list). */
export async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export const ERROR_TEXT = {
  signed_out: 'You’ve been signed out. Reload the page to sign in again.',
  send_disabled: 'Sending from the app isn’t set up yet.',
  no_recipients: 'Add someone to send to.',
  too_many_recipients: 'Too many recipients (10 at most).',
  invalid_recipient: 'One of the recipients isn’t a valid email address.',
  invalid_reply_to: 'The reply address isn’t a valid email address.',
  invalid_date: 'The service date isn’t valid.',
  pdf_too_large: 'The PDF is too large to send.',
  invalid_pdf: 'The PDF couldn’t be read.',
  daily_limit: 'You’ve reached today’s sending limit. Try again tomorrow, or share the PDF instead.',
  provider_busy: 'The mail service is busy. Try again in a minute.',
  send_failed: 'The email couldn’t be sent.',
  timeout: 'Sending took too long. Check your connection.',
  network: 'Couldn’t reach the server. Check your connection.',
};

export const errorText = (code) => ERROR_TEXT[code] ?? ERROR_TEXT.send_failed;

/**
 * POST /api/send. Returns { ok: true, sent } or { ok: false, error } (a key of ERROR_TEXT).
 * idempotencyKey: the same key for a retry of the same email, so Resend sends it once.
 */
export async function sendFromApp({
  base = '/',
  blob,
  to,
  replyTo,
  name = '',
  date = null,
  idempotencyKey,
  fetchImpl = (...a) => fetch(...a),
  timeoutMs = SEND_TIMEOUT_MS,
}) {
  let r;
  try {
    const pdf = await blobToBase64(blob);
    r = await timedFetch(
      fetchImpl,
      `${base}api/send`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to, replyTo, name, date, pdf, idempotencyKey }),
      },
      timeoutMs,
    );
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'timeout' : 'network' };
  }
  if (r.type === 'opaqueredirect' || r.status === 401 || (r.status >= 300 && r.status < 400)) {
    return { ok: false, error: 'signed_out' };
  }
  let body = null;
  if (isJson(r)) {
    try {
      body = await r.json();
    } catch {
      body = null;
    }
  } else if (r.ok) {
    return { ok: false, error: 'signed_out' }; // a login page served with 200
  }
  if (r.ok && body?.ok) return { ok: true, sent: Number(body.sent) || to.length };
  return { ok: false, error: typeof body?.error === 'string' ? body.error : 'send_failed' };
}

/**
 * Opens the share sheet with the PDF. Returns:
 *   'shared'      the sheet finished
 *   'cancelled'   the person closed the sheet
 *   'needs-tap'   the browser wants a fresh tap (too long since the last one): show a Share button
 *   'unsupported' this browser can't share files
 *   'failed'      anything else
 */
export async function sharePdf({ blob, fileName, title, nav = globalThis.navigator }) {
  if (typeof File !== 'function' || typeof nav?.share !== 'function' || typeof nav?.canShare !== 'function') {
    return 'unsupported';
  }
  const file = new File([blob], fileName, { type: 'application/pdf' });
  let can = false;
  try {
    can = nav.canShare({ files: [file] });
  } catch {
    can = false;
  }
  if (!can) return 'unsupported';
  try {
    await nav.share({ files: [file], title });
    return 'shared';
  } catch (err) {
    if (err?.name === 'AbortError') return 'cancelled';
    if (err?.name === 'NotAllowedError') return 'needs-tap';
    return 'failed';
  }
}

/** Saves the PDF through a download link. */
export function downloadPdf(blob, fileName, doc = globalThis.document) {
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = fileName;
  doc.body.appendChild(a);
  a.click();
  doc.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Shares, or downloads when sharing isn't possible. Returns sharePdf's answer, with 'downloaded' for the fallback. */
export async function shareOrDownload({ blob, fileName, title, nav, doc }) {
  const result = await sharePdf({ blob, fileName, title, nav });
  if (result === 'unsupported' || result === 'failed') {
    downloadPdf(blob, fileName, doc);
    return 'downloaded';
  }
  return result;
}

/** A fresh key for one email (kept for its retries). */
export function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}
