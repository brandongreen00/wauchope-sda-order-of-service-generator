import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, 'fixtures');
const DIRS = { bulletins: 5, pastor: 8, forwarded: 3, rejected: 5 };

/** Minimal split of a raw message into unfolded header lines and body. Real parsing comes later. */
function split(raw) {
  const at = raw.indexOf('\r\n\r\n');
  expect(at, 'blank line between headers and body').toBeGreaterThan(0);
  const head = raw.slice(0, at).replace(/\r\n[ \t]+/g, ' ');
  return { headers: head.split('\r\n'), body: raw.slice(at + 4) };
}
const has = (headers, name) => headers.some((h) => h.toLowerCase().startsWith(`${name.toLowerCase()}:`));

describe('fixture files', () => {
  for (const [dir, count] of Object.entries(DIRS)) {
    const files = readdirSync(join(ROOT, dir)).filter((f) => f.endsWith('.eml')).sort();

    it(`${dir}/ holds ${count} fixtures`, () => {
      expect(files).toHaveLength(count);
    });

    for (const f of files) {
      it(`${dir}/${f} is MIME-shaped`, () => {
        const raw = readFileSync(join(ROOT, dir, f), 'utf8');
        const { headers, body } = split(raw);
        for (const name of ['From', 'Date', 'Subject', 'Message-ID', 'MIME-Version', 'Authentication-Results']) {
          expect(has(headers, name), `${name} header`).toBe(true);
        }
        expect(body.trim().length).toBeGreaterThan(0);
        expect(raw).not.toMatch(/[^\r]\n/); // CRLF throughout
        expect(headers[0].startsWith('Authentication-Results: mx.cloudflare.net;')).toBe(true);
      });
    }
  }

  it('bulletins are named by Sabbath date and carry the Rosters heading', () => {
    for (const f of readdirSync(join(ROOT, 'bulletins'))) {
      expect(f).toMatch(/^\d{4}-\d{2}-\d{2}\.eml$/);
      const raw = readFileSync(join(ROOT, 'bulletins', f), 'utf8');
      expect(raw).toContain('multipart/alternative');
      expect(raw).toMatch(/Rosters/);
    }
  });

  it('rejected fixtures each break one rule', () => {
    const read = (n) => readFileSync(join(ROOT, 'rejected', n), 'utf8');
    expect(split(read('two-from-headers.eml')).headers.filter((h) => /^From:/i.test(h))).toHaveLength(2);
    expect(split(read('forged-lower-authentication-results.eml')).headers.filter((h) => /^Authentication-Results:/i.test(h))).toHaveLength(2);
    expect(read('dkim-fail.eml')).toMatch(/dkim=fail/);
    expect(read('wrong-recipient.eml')).toMatch(/X-Fixture-Envelope-To: someone-else@/);
  });
});
