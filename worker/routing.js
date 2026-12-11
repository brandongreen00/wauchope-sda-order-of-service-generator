// Pure request-path and response-header helpers (no Workers APIs).
export const PREFIX = '/order-of-service-generator';

// 'wasm-unsafe-eval': yoga-layout (used by @react-pdf for layout) instantiates an embedded WebAssembly module.
// No worker-src: react-pdf's only Worker code is fflate's unused async helper; add "; worker-src 'self' blob:" if a live check shows otherwise.
export const CSP = [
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
 * @returns {{kind: 'reject'} | {kind: 'redirect'} | {kind: 'ok', path: string}}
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
  if (decoded === PREFIX) return { kind: 'redirect' };
  if (!decoded.startsWith(`${PREFIX}/`)) return { kind: 'reject' };
  return { kind: 'ok', path: decoded };
}
