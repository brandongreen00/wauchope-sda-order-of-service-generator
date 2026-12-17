// Pure request-path and response-header helpers (no Workers APIs).
// The app lives at the root of worship.brandongreen.app, so there is no path prefix.
export const PREFIX = '';
export const APP_HOST = 'worship.brandongreen.app';
// The old address: its two routes in wrangler.jsonc stay only so this Worker can send the 301.
export const LEGACY_HOST = 'brandongreen.app';
export const LEGACY_PATH = '/order-of-service-generator';

// 'wasm-unsafe-eval': yoga-layout (used by @react-pdf for layout) instantiates an embedded WebAssembly module.
// No worker-src: react-pdf's only Worker code is fflate's unused async helper; add "; worker-src 'self' blob:" if a live check shows otherwise.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "connect-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "style-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export function withSecurityHeaders(response, { json = false } = {}) {
  const res = new Response(response.body, response);
  res.headers.set('Content-Security-Policy', CSP);
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Referrer-Policy', 'no-referrer');
  res.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  if (json) {
    res.headers.set('Cache-Control', 'no-store');
    res.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  }
  return res;
}

export function jsonResponse(body, status = 200, extra = {}) {
  return withSecurityHeaders(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...extra } }),
    { json: true },
  );
}

/**
 * Classify a pathname (as sent, still encoded).
 * @returns {{kind: 'reject'} | {kind: 'ok', path: string}}
 */
export function classifyPath(rawPathname) {
  if (/%(2f|2e|5c|00)/i.test(rawPathname) || rawPathname.includes('\\')) return { kind: 'reject' };
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return { kind: 'reject' };
  }
  if (decoded.includes('..') || decoded.includes('//') || decoded.includes('\\') || decoded.includes('\0')) return { kind: 'reject' };
  if (!decoded.startsWith(`${PREFIX}/`)) return { kind: 'reject' };
  return { kind: 'ok', path: decoded };
}

/**
 * The old address: brandongreen.app/order-of-service-generator[/<rest>] moves to the root of the
 * app's own host. Returns the 301 target (query kept), or null for any other host or path.
 * The target is always on APP_HOST, so a request can never choose where it lands. A path the guard
 * refuses (traversal, encoded slashes) gets no redirect.
 * @param {URL} url
 * @returns {string | null}
 */
export function legacyRedirectTarget(url) {
  if (url.hostname !== LEGACY_HOST) return null;
  const raw = url.pathname;
  if (raw !== LEGACY_PATH && !raw.startsWith(`${LEGACY_PATH}/`)) return null;
  const rest = raw.slice(LEGACY_PATH.length + 1);
  if (classifyPath(`/${rest}`).kind !== 'ok') return null;
  return `https://${APP_HOST}/${rest}${url.search}`;
}
