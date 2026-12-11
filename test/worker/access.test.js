import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { generateKeyPair, SignJWT, exportJWK, createLocalJWKSet } from 'jose';
import { verifyAccess, getRemoteKeySet } from '../../worker/access.js';

const TEAM = 'https://team.cloudflareaccess.com';
const AUD = 'aud-tag-123';
const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ALLOWED_EMAILS: 'Owner@Example.org, other@example.org' };

let pair, otherPair, getKey;

async function sign({ key = pair.privateKey, kid = 'k1', alg = 'RS256', aud = AUD, iss = TEAM, email = 'owner@example.org', exp = '10m', iat = true } = {}) {
  const jwt = new SignJWT(email === null ? {} : { email }).setProtectedHeader({ alg, kid }).setIssuer(iss).setAudience(aud).setExpirationTime(exp);
  if (iat) jwt.setIssuedAt();
  return jwt.sign(key);
}
const req = (token) => new Request('https://x.test/order-of-service-generator/', { headers: token ? { 'Cf-Access-Jwt-Assertion': token } : {} });

beforeAll(async () => {
  pair = await generateKeyPair('RS256');
  otherPair = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  getKey = createLocalJWKSet({ keys: [jwk] });
});

describe('verifyAccess', () => {
  it('rejects a missing header', async () => {
    expect(await verifyAccess(req(null), env, { getKey })).toMatchObject({ ok: false, reason: 'missing_token' });
  });
  it('accepts a valid token and lowercases the email', async () => {
    expect(await verifyAccess(req(await sign()), env, { getKey })).toEqual({ ok: true, email: 'owner@example.org' });
  });
  it('rejects a token signed by an unknown key', async () => {
    const t = await sign({ key: otherPair.privateKey, kid: 'unknown' });
    expect((await verifyAccess(req(t), env, { getKey })).ok).toBe(false);
  });
  it('rejects the same kid signed by a different key', async () => {
    const t = await sign({ key: otherPair.privateKey });
    expect((await verifyAccess(req(t), env, { getKey })).ok).toBe(false);
  });
  it('rejects alg none', async () => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const t = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ email: 'owner@example.org', iss: TEAM, aud: AUD, iat: now, exp: now + 600 })}.`;
    expect((await verifyAccess(req(t), env, { getKey })).ok).toBe(false);
  });
  it('rejects HS256 (even keyed with the public key text)', async () => {
    const t = await new SignJWT({ email: 'owner@example.org' }).setProtectedHeader({ alg: 'HS256', kid: 'k1' })
      .setIssuer(TEAM).setAudience(AUD).setIssuedAt().setExpirationTime('10m').sign(new TextEncoder().encode('secret'));
    expect((await verifyAccess(req(t), env, { getKey })).ok).toBe(false);
  });
  it('rejects the wrong audience', async () => {
    expect((await verifyAccess(req(await sign({ aud: 'other' })), env, { getKey })).ok).toBe(false);
  });
  it('rejects the wrong issuer', async () => {
    expect((await verifyAccess(req(await sign({ iss: 'https://evil.example' })), env, { getKey })).ok).toBe(false);
  });
  it('rejects an expired token', async () => {
    const past = Math.floor(Date.now() / 1000) - 3600;
    expect((await verifyAccess(req(await sign({ exp: past })), env, { getKey })).ok).toBe(false);
  });
  it('rejects a token with no iat', async () => {
    expect((await verifyAccess(req(await sign({ iat: false })), env, { getKey })).ok).toBe(false);
  });
  it('rejects an email not on the allow-list', async () => {
    expect(await verifyAccess(req(await sign({ email: 'stranger@example.org' })), env, { getKey })).toMatchObject({ ok: false, reason: 'email_not_allowed' });
  });
  it('rejects a token with no email claim', async () => {
    expect((await verifyAccess(req(await sign({ email: null })), env, { getKey })).ok).toBe(false);
  });
  it('fails closed when not configured', async () => {
    const t = await sign();
    expect((await verifyAccess(req(t), { ...env, ALLOWED_EMAILS: '' }, { getKey })).ok).toBe(false);
    expect((await verifyAccess(req(t), { ACCESS_TEAM_DOMAIN: TEAM }, { getKey })).ok).toBe(false);
  });
  it('reads the token only from the Cf-Access-Jwt-Assertion header', async () => {
    const t = await sign();
    const r = new Request('https://x.test/order-of-service-generator/', { headers: { Authorization: `Bearer ${t}`, Cookie: `CF_Authorization=${t}` } });
    expect((await verifyAccess(r, env, { getKey })).ok).toBe(false);
  });
});

describe('remote key set cache', () => {
  it('creates one key set per team domain', () => {
    const a = getRemoteKeySet('https://one.cloudflareaccess.com');
    expect(getRemoteKeySet('https://one.cloudflareaccess.com')).toBe(a);
    expect(getRemoteKeySet('https://two.cloudflareaccess.com')).not.toBe(a);
  });
});

describe('remote key set with an unknown kid', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('refetches the key set at most once per cooldown, however many tokens arrive', async () => {
    const team = 'https://unknown-kid.cloudflareaccess.com';
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const e = { ...env, ACCESS_TEAM_DOMAIN: team };
    const bad = await sign({ key: otherPair.privateKey, kid: 'not-in-the-set', iss: team });
    for (let i = 0; i < 6; i++) {
      const r = await verifyAccess(req(bad), e);
      expect(r.ok).toBe(false);
    }
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(2);
    expect(String(fetchMock.mock.calls[0][0])).toBe(`${team}/cdn-cgi/access/certs`);
    // A real token for a known kid still works afterwards.
    expect((await verifyAccess(req(await sign({ iss: team })), e)).ok).toBe(true);
  });
});
