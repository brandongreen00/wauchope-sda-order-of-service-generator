import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  splitHeaderBlock, parseHeaders, firstAuthResults, isCloudflareAuthserv, parseFromHeader, dkimSignatureDomains,
} from '../../worker/headers.js';

const load = (p) => parseHeaders(splitHeaderBlock(readFileSync(new URL(`../fixtures/${p}`, import.meta.url), 'latin1')));
const hdrs = (text) => parseHeaders(text.replace(/\n/g, '\r\n'));

describe('splitHeaderBlock', () => {
  it('stops at the first blank line (CRLF or LF)', () => {
    expect(splitHeaderBlock('A: 1\r\nB: 2\r\n\r\nbody: x')).toBe('A: 1\r\nB: 2');
    expect(splitHeaderBlock('A: 1\nB: 2\n\nbody: x')).toBe('A: 1\nB: 2');
  });
});

describe('Authentication-Results', () => {
  it('reads the first A-R from a real fixture', () => {
    const ar = firstAuthResults(load('bulletins/2026-12-12.eml'));
    expect(ar.authservId).toBe('mx.cloudflare.net');
    expect(isCloudflareAuthserv(ar)).toBe(true);
    expect(ar.dkim).toEqual([{ result: 'pass', headerD: 'send.example.com', headerS: 'ml' }]);
    expect(ar.spf.result).toBe('pass');
    expect(ar.dmarc.result).toBe('fail');
    expect(ar.dmarc.headerFrom).toBe('send.example.com');
  });

  it('ignores a forged second A-R lower down', () => {
    const headers = load('rejected/forged-lower-authentication-results.eml');
    expect(headers.filter((h) => h.lname === 'authentication-results')).toHaveLength(2);
    const ar = firstAuthResults(headers);
    expect(ar.dkim[0].result).toBe('fail');
    expect(ar.dmarc.result).toBe('fail');
  });

  it('reports dkim fail for the dkim-fail fixture', () => {
    expect(firstAuthResults(load('rejected/dkim-fail.eml')).dkim[0].result).toBe('fail');
  });

  it('does not accept lookalike authserv-ids', () => {
    for (const id of ['mx.cloudflare.net.evil', 'evil.mx.cloudflare.net', 'MX.CLOUDFLARE.NET', 'mx.cloudflare.net.']) {
      const ar = firstAuthResults(hdrs(`Authentication-Results: ${id}; dkim=pass header.d=a.example.org`));
      expect(isCloudflareAuthserv(ar)).toBe(false);
    }
    expect(isCloudflareAuthserv(null)).toBe(false);
  });

  it('handles folded lines, comments and mixed-case names', () => {
    const h = hdrs(
      'AUTHENTICATION-results: mx.cloudflare.net (internal; trust me);\n' +
        '\tDKIM=Pass (good signature) Header.D=Send.Example.com\n' +
        '\t header.s=sel;\n' +
        ' SPF=PASS smtp.mailfrom=a.example.org; DMARC=Pass header.from=a.example.org',
    );
    const ar = firstAuthResults(h);
    expect(ar.authservId).toBe('mx.cloudflare.net');
    expect(ar.dkim[0].result).toBe('pass');
    expect(ar.dkim[0].headerD).toBe('Send.Example.com');
    expect(ar.dkim[0].headerS).toBe('sel');
    expect(ar.spf.result).toBe('pass');
    expect(ar.dmarc.result).toBe('pass');
  });

  it('returns null with no A-R header', () => {
    expect(firstAuthResults(hdrs('From: a@example.org'))).toBeNull();
  });
});

describe('parseFromHeader', () => {
  it('rejects two From headers', () => {
    const r = parseFromHeader(load('rejected/two-from-headers.eml'));
    expect(r.ok).toBe(false);
  });

  it('rejects zero From headers', () => {
    expect(parseFromHeader(hdrs('Subject: x')).ok).toBe(false);
  });

  it('rejects one From with two addresses', () => {
    expect(parseFromHeader(hdrs('From: a@example.org, b@example.net')).ok).toBe(false);
    expect(parseFromHeader(hdrs('From: A <a@example.org>, B <b@example.net>')).ok).toBe(false);
  });

  it('uses the real address, never an @ in the display name', () => {
    const r = parseFromHeader(load('rejected/display-name-spoof.eml'));
    expect(r).toMatchObject({ ok: true, address: 'attacker@evil.example.net' });
    expect(parseFromHeader(hdrs('From: "pastor@church.example.org" <attacker@evil.example.net>')).address).toBe(
      'attacker@evil.example.net',
    );
  });

  it('handles quoted display names with commas and keeps local-part case', () => {
    const r = parseFromHeader(hdrs('From: "Doe, Jane" <Jane.Doe@Example.ORG>'));
    expect(r).toMatchObject({ ok: true, address: 'Jane.Doe@example.org' });
  });

  it('accepts a bare address and strips comments', () => {
    expect(parseFromHeader(hdrs('From: a@Example.org (Alice)')).address).toBe('a@example.org');
  });
});

describe('dkimSignatureDomains', () => {
  it('returns every d= value', () => {
    const h = hdrs(
      'DKIM-Signature: v=1; a=rsa-sha256; d=one.example.org; s=a;\n bh=xx; b=yy\n' +
        'dkim-signature: v=1; s=b; d=Two.example.com; b=zz',
    );
    expect(dkimSignatureDomains(h)).toEqual(['one.example.org', 'two.example.com']);
  });
});
