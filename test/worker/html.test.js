// @vitest-environment happy-dom
// The Worker reads email HTML with parse5 (worker/html.js); the browser with DOMParser. Both must
// give the same lines, or the Worker's "emails are in" check could disagree with the form.
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEmail, htmlToLines, domHtml } from '../../src/prefill/mime.js';
import { parse5Html } from '../../worker/html.js';

const root = process.cwd();
const emlUnder = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true }).filter((f) => String(f).toLowerCase().endsWith('.eml')).map((f) => join(dir, String(f)))
    : [];
const fixtures = emlUnder(join(root, 'test/fixtures')).filter((f) => !f.includes('rejected'));
// The git-ignored real bulletins (JSON with an htmlBody), when this machine has them. Only a count of
// differing samples is reported, never their text.
const privateDir = join(root, 'test/fixtures-private/source/bulletins');
const privateSamples = existsSync(privateDir) ? readdirSync(privateDir).filter((f) => f.endsWith('.json')).map((f) => join(privateDir, f)) : [];

describe('parse5 adapter', () => {
  it('finds fixtures to compare', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(15);
  });

  it.each(fixtures.map((f) => [f.slice(root.length + 1)]))('reads %s to the same lines as DOMParser', async (file) => {
    const bytes = readFileSync(join(root, file));
    const viaDom = await parseEmail(bytes, { html: domHtml });
    const viaParse5 = await parseEmail(bytes, { html: parse5Html });
    expect(viaParse5.text).toEqual(viaDom.text);
    expect(viaParse5.text.length).toBeGreaterThan(0);
  });

  it('reads the real bulletins, if present, to the same lines as DOMParser', () => {
    let differing = 0;
    for (const file of privateSamples) {
      const html = JSON.parse(readFileSync(file, 'utf8')).htmlBody ?? '';
      if (JSON.stringify(htmlToLines(html, domHtml)) !== JSON.stringify(htmlToLines(html, parse5Html))) differing += 1;
    }
    expect(differing).toBe(0);
  });

  it.each([
    ['unclosed paragraphs and a table', '<p>One<p>Two<table><tr><td>a</td><td>b</td></tr></table>'],
    ['hidden parts', '<div style="display:none">x</div><span hidden>y</span><div class="preheader">z</div><p>kept</p>'],
    ['dropped tags and entities', '<style>p{}</style><script>1</script><template><p>t</p></template><p>A &amp; B&nbsp;C</p>'],
    ['a stray </p> and nested lists', '</p><ul><li>one<li>two</ul>Hymn: <b>1</b><br>end'],
    ['svg and comments', '<svg><text>no</text></svg><!-- c --><p>yes</p>'],
  ])('matches DOMParser on %s', (_, html) => {
    expect(htmlToLines(html, parse5Html)).toEqual(htmlToLines(html, domHtml));
  });
});
