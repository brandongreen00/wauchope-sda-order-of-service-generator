// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEmail, htmlToLines, normaliseLine } from '../../src/prefill/mime.js';

const fixture = (p) => readFileSync(join(process.cwd(), 'test/fixtures', p));

describe('normaliseLine', () => {
  it('turns NBSP into a space and drops zero-width characters', () => {
    expect(normaliseLine('Back Adult​ Class﻿⁠͏  Leader')).toBe('Back Adult Class Leader');
  });
  it('straightens curly quotes', () => {
    expect(normaliseLine('Seeker’s “study” ‘x’')).toBe('Seeker\'s "study" \'x\'');
  });
  it('removes bidi overrides and control characters', () => {
    expect(normaliseLine('a‮b⁦c⁩d‏e\u0007f\u0085g')).toBe('abcde f g');
  });
  it('caps a line at 200 characters', () => {
    expect(normaliseLine('x'.repeat(500))).toHaveLength(200);
  });
});

describe('htmlToLines', () => {
  it('breaks lines at block elements and br, one roster paragraph per line', () => {
    expect(htmlToLines('<div><p>One: <strong>a</strong></p><p>Two:<br>b</p></div>')).toEqual(['One: a', 'Two:', 'b']);
  });
  it('drops script, style, head, title, template, noscript', () => {
    const lines = htmlToLines(
      '<html><head><title>T</title><style>p{}</style></head><body><script>1</script><template>tpl</template><noscript>ns</noscript><p>Keep</p></body></html>',
    );
    expect(lines).toEqual(['Keep']);
  });
  it('drops display:none and preheader elements', () => {
    expect(
      htmlToLines('<div style="display: none;">hidden</div><span class="preheader">pre</span><p>Shown</p>'),
    ).toEqual(['Shown']);
  });
  it('gives text only: script and onerror content never reach the lines and nothing runs', () => {
    globalThis.__pwned = undefined;
    const lines = htmlToLines(
      '<p>Hi</p><script>globalThis.__pwned = 1</script><img src="x" onerror="globalThis.__pwned = 2"><p onclick="globalThis.__pwned=3">Bye</p>',
    );
    expect(lines).toEqual(['Hi', 'Bye']);
    expect(globalThis.__pwned).toBeUndefined();
    expect(lines.join('')).not.toMatch(/onerror|script|<|>/);
  });
  it('does not add anything to the live document', () => {
    const before = document.body.innerHTML;
    htmlToLines('<p id="leak">x</p>');
    expect(document.body.innerHTML).toBe(before);
    expect(document.getElementById('leak')).toBeNull();
  });
  it('caps the number of lines', () => {
    expect(htmlToLines('<p>x</p>'.repeat(9000)).length).toBe(5000);
  });
});

describe('parseEmail', () => {
  it('reads headers and prefers the HTML part over the view-in-browser stub', async () => {
    const e = await parseEmail(fixture('bulletins/2026-12-05.eml'));
    expect(e.from).toBe('bulletin@send.example.com');
    expect(e.subject).toBe('Example Church Bulletin 5/12/2026');
    expect(e.date).toBe('2026-12-02T11:28:47.000Z');
    expect(e.messageId).toBe('<bulletin-2026-12-05.a1b2c3@send.example.com>');
    expect(e.isAttachmentForward).toBe(false);
    expect(e.text).toContain('THIS WEEK - December 5th');
    expect(e.text).toContain('Seeker\'s Study Leader: Emery');
    expect(e.text.every((l) => typeof l === 'string' && l.length <= 200)).toBe(true);
  });
  it('decodes 8bit and quoted-printable bulletins alike, with the NBSP-split label as one line', async () => {
    for (const f of ['2026-11-21', '2026-08-15']) {
      const e = await parseEmail(fixture(`bulletins/${f}.eml`));
      expect(e.text.some((l) => l.startsWith('Back Adult Class Leader:'))).toBe(true);
    }
  });
  it('accepts a string as well as bytes', async () => {
    const e = await parseEmail(fixture('bulletins/2026-12-05.eml').toString('utf8'));
    expect(e.text).toContain('THIS WEEK - December 5th');
  });
  it('parses the inner bulletin of an attachment forward', async () => {
    const e = await parseEmail(fixture('forwarded/owner-attachment-forward-of-bulletin.eml'));
    expect(e.isAttachmentForward).toBe(true);
    expect(e.from).toBe('bulletin@send.example.com');
    expect(e.text).toContain('THIS WEEK - December 12th');
  });
  it('falls back to the text part when there is no HTML', async () => {
    const raw = 'From: a@example.org\r\nSubject: s\r\nDate: Wed, 09 Dec 2026 12:00:00 +0000\r\nContent-Type: text/plain\r\n\r\nTHIS WEEK - December 12th\r\nPianist: Mika\r\n';
    const e = await parseEmail(raw);
    expect(e.text).toEqual(['THIS WEEK - December 12th', 'Pianist: Mika']);
  });
  it('stops at the nesting cap without throwing when message/rfc822 is nested 4 deep', async () => {
    let inner = 'From: d@example.org\r\nSubject: deep\r\nContent-Type: text/plain\r\n\r\nTHIS WEEK - December 12th\r\n';
    for (let i = 0; i < 4; i++) {
      inner =
        `From: l${i}@example.org\r\nSubject: level ${i}\r\nContent-Type: multipart/mixed; boundary="b${i}"\r\n\r\n` +
        `--b${i}\r\nContent-Type: text/plain\r\n\r\nlevel ${i}\r\n--b${i}\r\nContent-Type: message/rfc822\r\nContent-Disposition: attachment\r\n\r\n${inner}\r\n--b${i}--\r\n`;
    }
    const e = await parseEmail(inner);
    expect(e.isAttachmentForward).toBe(true);
    expect(e.text).not.toContain('THIS WEEK - December 12th');
    expect(Array.isArray(e.text)).toBe(true);
  });
  it('ignores attachments beyond the tenth', async () => {
    let raw = 'From: o@example.org\r\nSubject: many\r\nContent-Type: multipart/mixed; boundary="b"\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nouter\r\n';
    for (let i = 0; i < 10; i++) raw += `--b\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="f${i}.pdf"\r\n\r\nx\r\n`;
    raw += '--b\r\nContent-Type: message/rfc822\r\nContent-Disposition: attachment\r\n\r\nFrom: i@example.org\r\nSubject: inner\r\n\r\ninner body\r\n--b--\r\n';
    const e = await parseEmail(raw);
    expect(e.isAttachmentForward).toBe(false);
    expect(e.text).toEqual(['outer']);
  });
});
