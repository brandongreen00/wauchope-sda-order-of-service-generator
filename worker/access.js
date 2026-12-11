// Cloudflare Access sign-in check. The token is read ONLY from the Cf-Access-Jwt-Assertion header
// and is never logged. Fails closed: any problem means { ok: false }.
import { createRemoteJWKSet, jwtVerify } from 'jose';

// One remote key set per team domain, per isolate. jose caches the keys and refreshes at most
// once per cooldown when it meets an unknown kid.
const keySets = new Map();

export function getRemoteKeySet(teamDomain) {
  let set = keySets.get(teamDomain);
  if (!set) {
    set = createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`));
    keySets.set(teamDomain, set);
  }
  return set;
}

export function parseAllowedEmails(value) {
  return String(value ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** @returns {Promise<{ok: true, email: string} | {ok: false, reason: string}>} */
export async function verifyAccess(request, env, { getKey } = {}) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return { ok: false, reason: 'missing_token' };
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return { ok: false, reason: 'not_configured' };
  const allowed = parseAllowedEmails(env.ALLOWED_EMAILS);
  if (allowed.length === 0) return { ok: false, reason: 'not_configured' };
  try {
    const key = getKey ?? getRemoteKeySet(env.ACCESS_TEAM_DOMAIN);
    const { payload } = await jwtVerify(token, key, {
      algorithms: ['RS256'],
      issuer: env.ACCESS_TEAM_DOMAIN,
      audience: env.ACCESS_AUD,
      clockTolerance: 60,
      requiredClaims: ['exp', 'iat'],
    });
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
    if (!email || !allowed.includes(email)) return { ok: false, reason: 'email_not_allowed' };
    return { ok: true, email };
  } catch (err) {
    return { ok: false, reason: err && err.code ? String(err.code) : 'invalid_token' };
  }
}
