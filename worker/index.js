// Spike: records what real forwarded mail looks like (headers, auth results) before the
// real intake is built. Secrets expected: INBOUND_ADDRESS, OWNER_ADDRESS. KV binding: MAIL.
import { verifyAccess } from './access.js';
import { PREFIX, LEGACY_HOST, classifyPath, legacyRedirectTarget, jsonResponse, withSecurityHeaders } from './routing.js';
import { handleApi } from './api.js';
import { handleVerifiedEmail, GOOGLE_CONFIRM } from './intake.js';
import { parseRawHeaders, parseFromHeader, dkimSignatureDomains } from './headers.js';
import { isNotifyPath, handleNotifyApi, afterMailStored, runFridayCheck, logRun } from './notify.js';

const TTL = 604800;

const trunc = (s, n = 200) => (typeof s === 'string' ? s.slice(0, n) : null);
// Gmail's forwarding envelope sender (user+caf_=<dest>=<domain>@gmail.com) encodes the
// secret recipient, so local parts are never logged or stored: keep the domain only.
// The local part may itself contain '=' (Gmail's SRS form), so take everything up to the '@'
// and keep only a leading "key=" such as "smtp.mailfrom=".
const redactLocalParts = (s) =>
  String(s).replace(/([a-zA-Z.]+=)?[^\s;<>"(),]+@([A-Za-z0-9.-]+)/g, (m, key, domain) => `${key ?? ''}…@${domain}`);
const domainOf = (addr) => (typeof addr === 'string' && addr.includes('@') ? addr.slice(addr.lastIndexOf('@') + 1).toLowerCase() : null);

/**
 * The web handler. `verify` (and `send`, the sender's fetch and clock) are injectable so tests need no network;
 * production uses verifyAccess and the global fetch.
 * Order: old-address redirect, path guard, cross-site refusal, sign-in check, API, assets.
 */
export function createFetchHandler({ verify = verifyAccess, send } = {}) {
  return async function fetch(request, env) {
    const url = new URL(request.url);
    // The old address needs no sign-in: a redirect reveals nothing. Anything else on that host is 404.
    if (url.hostname === LEGACY_HOST) {
      const target = legacyRedirectTarget(url);
      if (!target) return jsonResponse({ error: 'not_found' }, 404);
      return withSecurityHeaders(new Response(null, { status: 301, headers: { Location: target } }), { json: true });
    }
    const cls = classifyPath(url.pathname);
    if (cls.kind === 'reject') return jsonResponse({ error: 'not_found' }, 404);
    if (request.headers.get('Sec-Fetch-Site') === 'cross-site') {
      // Access redirects from its own domain after PIN verification. Only the
      // top-level app page can return this way, and it still needs a valid JWT.
      const appNavigation = request.method === 'GET' && cls.path === `${PREFIX}/` &&
        request.headers.get('Sec-Fetch-Mode') === 'navigate' &&
        request.headers.get('Sec-Fetch-Dest') === 'document';
      if (!appNavigation) return jsonResponse({ error: 'forbidden' }, 403);
    }

    const auth = await verify(request, env);
    if (!auth.ok) return jsonResponse({ error: 'signed_out' }, 401);

    const apiPrefix = `${PREFIX}/api/`;
    if (cls.path.startsWith(apiPrefix)) {
      if (cls.path === `${apiPrefix}ping`) return jsonResponse({ ok: true });
      if (isNotifyPath(cls.path)) return handleNotifyApi(cls.path, request, env, auth);
      return handleApi(cls.path, request, env, auth, { send });
    }
    return withSecurityHeaders(await env.ASSETS.fetch(request));
  };
}

async function spikeEmail(message, env) {
    try {
      if (String(message.to).toLowerCase() !== String(env.INBOUND_ADDRESS).toLowerCase()) {
        message.setReject('Unknown address');
        return;
      }
      const bytes = await new Response(message.raw).arrayBuffer();
      const headers = parseRawHeaders(bytes);
      const from = parseFromHeader(headers);
      const address = from.ok ? from.address : null;

      if (address && address.toLowerCase() === GOOGLE_CONFIRM) {
        await message.forward(env.OWNER_ADDRESS);
        return;
      }

      const receivedAt = new Date().toISOString();
      const rand = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, '0')).join('');
      await env.MAIL.put(`spike:${receivedAt}-${rand}`, bytes, {
        expirationTtl: TTL,
        metadata: {
          from: trunc(address),
          envelopeFromDomain: domainOf(message.from),
          rawSize: message.rawSize,
          receivedAt,
        },
      });

      console.log(
        JSON.stringify({
          kind: 'spike',
          from: address,
          envelopeFromDomain: domainOf(message.from),
          authResults: headers.filter((h) => h.lname === 'authentication-results').map((h) => redactLocalParts(h.value)),
          dkimDomains: dkimSignatureDomains(headers),
          rawSize: message.rawSize,
        }),
      );
    } catch (err) {
      console.log(JSON.stringify({ kind: 'spike-error', error: String(err && err.message ? err.message : err) }));
      throw err;
    }
}

// Work that need not hold up the caller: after the email is accepted, or the cron's own run.
// Without a context (tests), it is awaited.
async function later(ctx, kind, work) {
  const run = work().then(
    (result) => logRun(kind, result),
    (err) => console.log(JSON.stringify({ kind: `${kind}-error`, error: String(err && err.message ? err.message : err) })),
  );
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(run);
  else await run;
}

export default {
  fetch: createFetchHandler(),
  async email(message, env, ctx) {
    // Fail safe: only the exact value 'spike' stores raw mail; a missing or mistyped value runs the trust rule.
    if (env.INTAKE_MODE === 'spike') return spikeEmail(message, env);
    return handleVerifiedEmail(message, env, {
      onStored: (stored) => later(ctx, 'notify-ready', () => afterMailStored(stored, env)),
    });
  },
  // Cron Triggers (wrangler.jsonc): Friday 07:00 AEDT and 07:00 AEST.
  async scheduled(controller, env, ctx) {
    await later(ctx, 'notify-friday', () => runFridayCheck(env, { now: controller.scheduledTime }));
  },
};
