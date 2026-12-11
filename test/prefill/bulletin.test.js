// @vitest-environment happy-dom
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseEmail } from '../../src/prefill/mime.js';
import { readBulletin } from '../../src/prefill/bulletin.js';

const fixture = (p) => readFileSync(join(process.cwd(), 'test/fixtures', p));
const PATHS = [
  'people.av', 'people.pianist', 'people.songTeam',
  'classes.frontOfChurch', 'classes.backOfChurch', 'classes.seekersHall', 'classes.threeAngels',
];
const week = (av, pianist, songTeam, front, back, seekers, angels) => ({
  'people.av': av,
  'people.pianist': pianist,
  'people.songTeam': songTeam,
  'classes.frontOfChurch': front,
  'classes.backOfChurch': back,
  'classes.seekersHall': seekers,
  'classes.threeAngels': angels,
});
const E = 'Emery';
const F = 'Fern';

const EXPECTED = {
  '2026-08-15': {
    this: ['2026-08-15', week('Jules & Kai', 'Musicians', 'Gray, Harper & Indy', 'Gale', 'Hollis', E, F)],
    next: ['2026-08-22', week('Morgan & Sloane', 'Mika', 'Harper, Indy, Nyla, Gray, Orla-Pax & Remy', 'TBA', 'TBA', E, F)],
  },
  '2026-11-21': {
    this: ['2026-11-21', week('Drew & Beck', 'Nyla', 'Eden, Oakley, Mika, Flynn, Greer', 'Piper', 'Joss', E, F)],
    next: ['2026-11-28', week('Wynn & Uma', 'Indy', 'Zeke, Tess, Vesper, Orla-Pax, Remy', 'Gale', 'Piper', E, F)],
  },
  '2026-11-28': {
    this: ['2026-11-28', week('Wynn & Uma', 'Indy', 'Zeke, Tess, Vesper, Orla-Pax, Remy', 'Gale', 'Piper', E, F)],
    next: ['2026-12-05', week('Drew & Briar', 'Musicians', 'Gray, Harper, Indy', 'Piper', 'Gale', E, F)],
  },
  '2026-12-05': {
    this: ['2026-12-05', week('Drew & Briar', 'Musicians', 'Gray, Harper, Indy', 'Piper', 'Gale', E, F)],
    next: ['2026-12-12', week('Sloane & Uma', 'Mika', 'Harper, Indy, Nyla, Gray, Orla-Pax, Remy', 'Corin', 'Hollis', E, F)],
  },
  '2026-12-12': {
    this: ['2026-12-12', week('Sloane & Uma', 'Mika', 'Harper, Indy, Nyla, Gray, Orla-Pax, Remy', 'Corin', 'Hollis', E, F)],
    next: ['2026-12-19', week('Morgan & Briar', 'Nyla', 'Eden, Oakley, Mika, Flynn, Greer', 'Hollis', 'Zola', E, F)],
  },
};

describe('readBulletin: the five fixture bulletins', () => {
  for (const [name, exp] of Object.entries(EXPECTED)) {
    it(`${name}: seven values and date for THIS WEEK and NEXT WEEK`, async () => {
      const r = readBulletin(await parseEmail(fixture(`bulletins/${name}.eml`)));
      expect(r.thisWeek.date.iso).toBe(exp.this[0]);
      expect(r.thisWeek.fields).toEqual(exp.this[1]);
      expect(r.nextWeek.date.iso).toBe(exp.next[0]);
      expect(r.nextWeek.fields).toEqual(exp.next[1]);
      expect(Object.keys(r.thisWeek.fields).sort()).toEqual([...PATHS].sort());
    });
  }

  it('Studio/Visual fills AV (2026-08-15 THIS WEEK)', async () => {
    const r = readBulletin(await parseEmail(fixture('bulletins/2026-08-15.eml')));
    expect(r.thisWeek.fields['people.av']).toBe('Jules & Kai');
    expect(r.thisWeek.flags['people.av']).toBeUndefined();
  });

  it('keeps "Pianist: Musicians" and flags it', async () => {
    const r = readBulletin(await parseEmail(fixture('bulletins/2026-12-05.eml')));
    expect(r.thisWeek.fields['people.pianist']).toBe('Musicians');
    expect(r.thisWeek.flags['people.pianist']).toEqual([
      { kind: 'placeholder', text: 'Bulletin says "Musicians" — no named pianist' },
    ]);
  });

  it('flags "Front Adult Class Leader: TBA" but ignores "Young Adults: TBA"', async () => {
    const aug = readBulletin(await parseEmail(fixture('bulletins/2026-08-15.eml')));
    expect(aug.nextWeek.flags['classes.frontOfChurch']).toEqual([
      { kind: 'placeholder', text: 'Bulletin says "TBA" — check' },
    ]);
    const dec = readBulletin(await parseEmail(fixture('bulletins/2026-12-05.eml')));
    expect(Object.keys(dec.nextWeek.flags)).toEqual([]);
    expect(JSON.stringify(dec.nextWeek)).not.toMatch(/Young/);
  });

  it('values come from the right block, not the other', async () => {
    const r = readBulletin(await parseEmail(fixture('bulletins/2026-12-05.eml')));
    expect(r.thisWeek.fields['people.pianist']).not.toBe(r.nextWeek.fields['people.pianist']);
  });

  it('reads the inner bulletin of an attachment forward', async () => {
    const r = readBulletin(await parseEmail(fixture('forwarded/owner-attachment-forward-of-bulletin.eml')));
    expect(r.thisWeek.date.iso).toBe('2026-12-12');
    expect(r.thisWeek.fields).toEqual(EXPECTED['2026-12-12'].this[1]);
    expect(r.nextWeek.fields).toEqual(EXPECTED['2026-12-12'].next[1]);
  });
});

const email = (lines, date = '2026-12-09T12:00:00Z') => ({ text: lines, date });
const htmlEmail = async (html, date = 'Wed, 09 Dec 2026 12:00:00 +0000') =>
  parseEmail(`From: a@example.org\r\nSubject: s\r\nDate: ${date}\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${html}`);

describe('readBulletin: edge cases', () => {
  it('colon inside or outside <strong> gives the same result', async () => {
    const inside = await htmlEmail('<p>THIS WEEK - December 12th</p><p><strong>Pianist:</strong> Mika</p><p><strong>Music Team: </strong>A, B</p>');
    const outside = await htmlEmail('<p>THIS WEEK - December 12th</p><p><strong>Pianist</strong>: Mika</p><p><strong>Music Team</strong>: A, B</p>');
    const a = readBulletin(inside).thisWeek.fields;
    expect(a['people.pianist']).toBe('Mika');
    expect(a['people.songTeam']).toBe('A, B');
    expect(readBulletin(outside).thisWeek.fields).toEqual(a);
  });

  it('parses an NBSP-split label and a curly apostrophe', async () => {
    const r = readBulletin(
      await htmlEmail('<p>THIS WEEK - December 12th</p><p>Back Adult Class&nbsp;Leader: Hollis</p><p>Seeker’s&nbsp;Study Leader: Emery</p>'),
    );
    expect(r.thisWeek.fields['classes.backOfChurch']).toBe('Hollis');
    expect(r.thisWeek.fields['classes.seekersHall']).toBe('Emery');
  });

  it('matches labels case-insensitively and accepts the alternative labels', () => {
    const r = readBulletin(
      email(['this week – December 12', 'a/v: One', 'SONG TEAM: Two', 'Seekers Study Leader: Three', '3 Angels Study Leader: Four']),
    );
    expect(r.thisWeek.date.iso).toBe('2026-12-12');
    expect(r.thisWeek.fields['people.av']).toBe('One');
    expect(r.thisWeek.fields['people.songTeam']).toBe('Two');
    expect(r.thisWeek.fields['classes.seekersHall']).toBe('Three');
    expect(r.thisWeek.fields['classes.threeAngels']).toBe('Four');
  });

  it('splits at the first colon only', () => {
    const r = readBulletin(email(['THIS WEEK - December 12th', 'Music Team: Group: A, B']));
    expect(r.thisWeek.fields['people.songTeam']).toBe('Group: A, B');
  });

  it('flags every placeholder kind and missing labels', () => {
    const r = readBulletin(email(['THIS WEEK - December 12th', 'Pianist: TBC', 'Music Team: -', 'A/V: ?', 'Front Adult Class Leader: n/a', 'Back Adult Class Leader:']));
    expect(r.thisWeek.flags['people.pianist'][0].text).toBe('Bulletin says "TBC" — check');
    expect(r.thisWeek.flags['people.songTeam'][0].kind).toBe('placeholder');
    expect(r.thisWeek.flags['people.av'][0].kind).toBe('placeholder');
    expect(r.thisWeek.flags['classes.frontOfChurch'][0].kind).toBe('placeholder');
    expect(r.thisWeek.flags['classes.backOfChurch'][0].kind).toBe('placeholder');
    expect(r.thisWeek.fields['people.pianist']).toBe('TBC');
    expect(r.thisWeek.flags['classes.seekersHall']).toEqual([{ kind: 'placeholder', text: 'Not in the bulletin' }]);
    expect(r.thisWeek.fields['classes.seekersHall']).toBe('');
  });

  it('no NEXT WEEK block still yields THIS WEEK', () => {
    const r = readBulletin(email(['THIS WEEK - December 12th', 'Pianist: Mika']));
    expect(r.thisWeek.fields['people.pianist']).toBe('Mika');
    expect(r.nextWeek).toBeNull();
  });

  it('no blocks yields nothing, and values outside a block are never used', () => {
    const r = readBulletin(email(['Rosters', 'Pianist: Mika', 'Music Team: A']));
    expect(r).toEqual({ thisWeek: null, nextWeek: null });
  });

  it('a block stops at "At A Glance"', () => {
    const r = readBulletin(email(['THIS WEEK - December 12th', 'Pianist: Mika', 'At A Glance', 'Music Team: Wrong']));
    expect(r.thisWeek.fields['people.songTeam']).toBe('');
    expect(r.thisWeek.flags['people.songTeam'][0].text).toBe('Not in the bulletin');
  });

  it('a "January 2nd" heading in an email dated 30 Dec gets the next year', () => {
    const r = readBulletin(email(['THIS WEEK - January 2nd', 'NEXT WEEK - January 9th'], '2026-12-30T01:00:00Z'));
    expect(r.thisWeek.date).toEqual({ iso: '2027-01-02', year: 2027, month: 1, day: 2 });
    expect(r.nextWeek.date.iso).toBe('2027-01-09');
  });

  it('an unreadable block date gives date null but keeps the fields', () => {
    const r = readBulletin(email(['THIS WEEK - soon', 'Pianist: Mika']));
    expect(r.thisWeek.date).toBeNull();
    expect(r.thisWeek.fields['people.pianist']).toBe('Mika');
  });

  it('script and onerror HTML gives text only; tag text never leaks into values', async () => {
    globalThis.__pwned = undefined;
    const html =
      '<p>THIS WEEK - December 12th</p><script>globalThis.__pwned = 1</script>' +
      '<p>Pianist: <img src=x onerror="globalThis.__pwned = 2">Mika<script>alert(1)</script></p>' +
      '<p onmouseover="globalThis.__pwned=3">Music Team: <b>A</b>, B</p>';
    const r = readBulletin(await htmlEmail(html));
    expect(r.thisWeek.fields['people.pianist']).toBe('Mika');
    expect(r.thisWeek.fields['people.songTeam']).toBe('A, B');
    for (const v of Object.values(r.thisWeek.fields)) expect(v).not.toMatch(/[<>]|onerror|alert|script/);
    expect(globalThis.__pwned).toBeUndefined();
  });

  it('cuts a 300-character name to 80 and flags it', () => {
    const r = readBulletin(email(['THIS WEEK - December 12th', `Pianist: ${'A'.repeat(300)}`]));
    expect(r.thisWeek.fields['people.pianist']).toBe('A'.repeat(80));
    expect(r.thisWeek.flags['people.pianist']).toEqual([{ kind: 'truncated', text: 'Cut to 80 characters — check' }]);
  });

  it('removes right-to-left override characters from values', async () => {
    const r = readBulletin(await htmlEmail('<p>THIS WEEK - December 12th</p><p>Pianist: ‮atsuM‬ Mika⁦</p>'));
    expect(r.thisWeek.fields['people.pianist']).not.toMatch(/[‪-‮⁦-⁩]/);
  });
});

// Real bulletins (git-ignored). Runs only where the private folder exists.
const PRIVATE = join(process.cwd(), 'test/fixtures-private/source/bulletins');
describe.skipIf(!existsSync(PRIVATE))('readBulletin: private real bulletins', () => {
  const files = existsSync(PRIVATE) ? readdirSync(PRIVATE).filter((f) => f.endsWith('.json')) : [];
  it('extracts all seven fields, non-empty, with the right dates, for every bulletin', async () => {
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const j = JSON.parse(readFileSync(join(PRIVATE, f), 'utf8'));
      const raw = `From: a@example.org\r\nSubject: ${String(j.subject).replace(/[\r\n]/g, ' ')}\r\nDate: ${j.date}\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${j.htmlBody}`;
      const r = readBulletin(await parseEmail(raw));
      const sabbath = new Date(`${f.slice(0, 10)}T00:00:00Z`);
      const next = new Date(sabbath.getTime() + 7 * 86400000).toISOString().slice(0, 10);
      expect(r.thisWeek.date.iso, f).toBe(f.slice(0, 10));
      expect(r.nextWeek.date.iso, f).toBe(next);
      for (const block of [r.thisWeek, r.nextWeek]) {
        expect(Object.keys(block.fields)).toHaveLength(7);
        for (const p of PATHS) {
          expect(typeof block.fields[p], `${f} ${p}`).toBe('string');
          expect(block.fields[p].length, `${f} ${p}`).toBeGreaterThan(0);
        }
      }
    }
  });
});
