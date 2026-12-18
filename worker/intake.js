// Verified intake: the trust rule for incoming mail, storage, and the Google confirmation pass-through.
// classifyMessage is a pure function so tests drive it directly. Rejections are logged without
// any local part, recipient or body, and nothing is written to KV for them.
import { parseRawHeaders, parseFromHeader, firstAuthResults, isCloudflareAuthserv } from './headers.js';

export const GOOGLE_CONFIRM = 'forwarding-noreply@google.com';
const MAX_RAW_BYTES = 5_000_000;
const MAIL_TTL = 4838400; // 8 weeks
const CONFIRM_DAILY_CAP = 3;
const CONFIRM_SUBJECT = /Gmail Forwarding Confirmation|Receive Mail from/i;

const list = (s) => String(s ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const domainMatches = (d, allowed) => allowed.some((a) => d === a || d.endsWith(`.${a}`));

/** @returns {{decision:'accept'|'confirm'|'reject', kind?:string, reason?:string, ar?:object, fromDomain?:string}} */
export function classifyMessage({ headers, env }) {
  const from = parseFromHeader(headers);
  if (!from.ok) return { decision: 'reject', reason: 'bad_from' };
  const address = from.address.toLowerCase();
  const fromDomain = address.slice(address.lastIndexOf('@') + 1);
  const ar = firstAuthResults(headers);
  const base = { fromDomain, ar };
  if (!ar || !isCloudflareAuthserv(ar)) return { decision: 'reject', reason: 'no_cloudflare_auth', ...base };

  const is = (v) => typeof v === 'string' && v.trim() !== '' && v.trim().toLowerCase() === address;
  let kind;
  let allow;
  if (is(env.BULLETIN_FROM)) { kind = 'bulletin'; allow = list(env.BULLETIN_DKIM_DOMAINS); }
  else if (is(env.PASTOR_FROM)) { kind = 'pastor'; allow = list(env.PASTOR_DKIM_DOMAINS); }
  else if (is(env.OWNER_ADDRESS)) { kind = 'forward'; allow = list(env.OWNER_DKIM_DOMAINS); }
  else if (address === GOOGLE_CONFIRM) { kind = 'confirm'; allow = ['google.com']; }
  else return { decision: 'reject', reason: 'unknown_sender', ...base };

  const ok = ar.dkim.some((d) => d.result === 'pass' && typeof d.headerD === 'string' && domainMatches(d.headerD.toLowerCase(), allow));
  if (!ok) return { decision: 'reject', reason: 'dkim', ...base };

  if (kind === 'confirm') {
    const subject = headers.find((h) => h.lname === 'subject')?.value ?? '';
    if (!CONFIRM_SUBJECT.test(subject)) return { decision: 'reject', reason: 'confirm_subject', ...base };
    return { decision: 'confirm', ...base };
  }
  return { decision: 'accept', kind, ...base };
}

const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

/** 'mail:' + sha256 hex of the trimmed Message-ID, or of the raw bytes when there is none. */
export async function messageKey(headers, bytes) {
  const id = headers.find((h) => h.lname === 'message-id')?.value?.trim();
  const data = id ? new TextEncoder().encode(id) : bytes;
  return `mail:${hex(await crypto.subtle.digest('SHA-256', data))}`;
}

const plain = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n);
const logReject = (reason, extra = {}) => console.log(JSON.stringify({ kind: 'rejected', reason, ...extra }));

/**
 * `onStored({ key, kind, receivedAt, bytes })` runs after an email is stored (the notifications'
 * check). Its failure is logged and never fails the intake: the email is already saved.
 */
export async function handleVerifiedEmail(message, env, { onStored } = {}) {
  if (String(message.to).toLowerCase() !== String(env.INBOUND_ADDRESS).toLowerCase()) {
    message.setReject('Unknown address');
    return;
  }
  let stored = null;
  try {
    if (message.rawSize > MAX_RAW_BYTES) {
      message.setReject('Message too large');
      logReject('too_large');
      return;
    }
    const bytes = await new Response(message.raw).arrayBuffer();
    if (bytes.byteLength > MAX_RAW_BYTES) {
      message.setReject('Message too large');
      logReject('too_large');
      return;
    }
    const headers = parseRawHeaders(bytes);
    const result = classifyMessage({ headers, env });

    if (result.decision === 'reject') {
      logReject(result.reason, {
        fromDomain: result.fromDomain ?? null,
        dkim: (result.ar?.dkim ?? []).map((d) => ({ result: d.result, headerD: d.headerD })),
        dmarc: result.ar?.dmarc?.result ?? null,
      });
      return;
    }

    if (result.decision === 'confirm') {
      const day = new Date().toISOString().slice(0, 10);
      const key = `confirm-count:${day}`;
      const n = Number(await env.MAIL.get(key)) || 0;
      if (n >= CONFIRM_DAILY_CAP) {
        logReject('confirm_cap', { fromDomain: result.fromDomain });
        return;
      }
      await env.MAIL.put(key, String(n + 1), { expirationTtl: 172800 });
      await message.forward(env.OWNER_ADDRESS);
      return;
    }

    const receivedAt = new Date().toISOString();
    const key = await messageKey(headers, bytes);
    await env.MAIL.put(key, bytes, {
      expirationTtl: MAIL_TTL,
      metadata: {
        kind: result.kind,
        receivedAt,
        subject: plain(headers.find((h) => h.lname === 'subject')?.value, 120),
        date: plain(headers.find((h) => h.lname === 'date')?.value, 64),
      },
    });
    stored = { key, kind: result.kind, receivedAt, bytes: new Uint8Array(bytes) };
  } catch (err) {
    console.log(JSON.stringify({ kind: 'intake-error', error: String(err && err.message ? err.message : err) }));
    throw err;
  }
  if (stored && onStored) {
    try {
      await onStored(stored);
    } catch (err) {
      console.log(JSON.stringify({ kind: 'notify-error', error: String(err && err.message ? err.message : err) }));
    }
  }
}
