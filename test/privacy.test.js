import { describe, expect, it } from 'vitest';
import {
  checkFiles,
  findDenylistViolations,
  findEmailViolations,
  findEmlViolations,
  formatViolation,
  parseDenylist,
} from '../scripts/check-privacy.mjs';

// Built at run time so this file itself holds no non-example address for the checker to find.
const at = (user, domain) => `${user}@${domain}`;

describe('check-privacy', () => {
  it('passes clean input', () => {
    const v = checkFiles({ 'src/a.js': 'const x = 1;\nreact@18.3.1 is fine\n', 'README.md': 'hello' });
    expect(v).toEqual([]);
  });

  it('passes example-domain addresses, including subdomains and any case', () => {
    const text = 'a@example.org, b@Example.COM, c@mail.example.net, "D" <d@send.example.com>';
    expect(findEmailViolations('test/fixtures/x.eml', text)).toEqual([]);
  });

  it('allows only the one named Google system address', () => {
    expect(findEmailViolations('docs/a.md', 'forwarding-noreply@google.com')).toEqual([]);
    expect(findEmailViolations('docs/a.md', at('someone', 'google.com'))).toHaveLength(1);
  });

  it('fails a non-example address and names the file and line, without printing it', () => {
    const v = findEmailViolations('src/App.jsx', `ok\nmail ${at('someone', 'realchurch.org.au')} now`);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ file: 'src/App.jsx', line: 2 });
    expect(formatViolation(v[0])).toContain('src/App.jsx:2');
    expect(formatViolation(v[0])).not.toContain('realchurch');
  });

  it('does not treat a lookalike domain as an example domain', () => {
    expect(findEmailViolations('a.md', at('x', 'notexample.org'))).toHaveLength(1);
    expect(findEmailViolations('a.md', at('x', 'example.org.evil.net'))).toHaveLength(1);
  });

  it('fails an .eml under src/ and allows one under test/fixtures/', () => {
    const v = findEmlViolations(['src/leak.eml', 'test/fixtures/bulletins/a.eml', 'test/fixtures-private/x.eml']);
    expect(v.map((x) => x.file)).toEqual(['src/leak.eml', 'test/fixtures-private/x.eml']);
  });

  it('parses a denylist from commas and newlines', () => {
    expect(parseDenylist('Quill, Brindle\nNorth Hollow\n\n ')).toEqual(['Quill', 'Brindle', 'North Hollow']);
    expect(parseDenylist(undefined)).toEqual([]);
    expect(parseDenylist('# a comment line\nQuill\n  # indented comment')).toEqual(['Quill']);
  });

  it('matches denylist tokens as whole words, case-sensitively', () => {
    const tokens = ['Quill'];
    expect(findDenylistViolations('a.md', 'Thanks, Quill, see you', tokens)).toHaveLength(1);
    expect(findDenylistViolations('a.md', 'Quillion and Quilled', tokens)).toEqual([]);
    expect(findDenylistViolations('a.md', 'quill the pen', tokens)).toEqual([]);
  });

  it('matches multi-word denylist phrases and never leaks the token', () => {
    const v = findDenylistViolations('docs/x.md', 'line one\nvisit North Hollow Chapel', ['North Hollow']);
    expect(v).toEqual([{ file: 'docs/x.md', line: 2, kind: 'denylisted token' }]);
    expect(JSON.stringify(v)).not.toContain('Hollow');
  });

  it('runs every check together', () => {
    const v = checkFiles(
      { 'src/leak.eml': 'x', 'src/a.js': `${at('a', 'real.example.io')}\nQuill` },
      ['Quill'],
    );
    expect(v.map((x) => x.kind).sort()).toEqual(
      ['.eml file outside test/fixtures/', 'denylisted token', 'email address outside example domains'].sort(),
    );
  });
});
