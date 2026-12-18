// Email address checks shared by the browser and the Worker (pure, no browser or Workers APIs).
// Deliberately strict: a plain addr-spec only (no display name, no quotes, no comments), so a
// value that passes can go into a mail header as it is.

export const MAX_RECIPIENTS = 10;

const LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

/** True for one plain address such as name@example.org. */
export function isEmail(value) {
  if (typeof value !== 'string' || value.length > 254) return false;
  const at = value.lastIndexOf('@');
  if (at <= 0 || at > 64) return false;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (!LOCAL.test(local)) return false;
  const labels = domain.split('.');
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return false;
  return /^[A-Za-z]{2,}$/.test(labels[labels.length - 1]);
}

/** Trims; lower-cases the domain only (the local part is the receiving server's business). */
export function normaliseEmail(value) {
  const s = String(value ?? '').trim();
  const at = s.lastIndexOf('@');
  return at > 0 ? `${s.slice(0, at)}@${s.slice(at + 1).toLowerCase()}` : s;
}

/** Same address, ignoring case. */
export const sameEmail = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/**
 * The valid addresses of a comma-separated list (or an array), trimmed, without repeats, at most `max`.
 * Invalid entries are dropped.
 */
export function parseAddressList(value, max = MAX_RECIPIENTS) {
  const items = Array.isArray(value) ? value : String(value ?? '').split(',');
  const out = [];
  for (const item of items) {
    const a = normaliseEmail(item);
    if (!isEmail(a) || out.some((b) => sameEmail(a, b))) continue;
    out.push(a);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * The address that gets a copy of a sent email: the signed-in user's own address, else the reply
 * address; null when neither is valid or the address is already one of the recipients. Worked out
 * the same way by the Worker (which decides) and by the app (which tells the user).
 */
export function copyAddress({ accessEmail, replyTo, to = [] }) {
  const own = normaliseEmail(accessEmail);
  const fallback = normaliseEmail(replyTo);
  const address = isEmail(own) ? own : isEmail(fallback) ? fallback : null;
  if (!address || to.some((r) => sameEmail(r, address))) return null;
  return address;
}
