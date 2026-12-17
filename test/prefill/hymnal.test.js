import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMatcher, loadHymnal } from '../../src/prefill/hymnal.js';

const catalogue = JSON.parse(readFileSync(join(process.cwd(), 'public/hymns.json'), 'utf8'));
let m;
beforeAll(() => {
  m = createMatcher(catalogue);
});

describe('byNumber', () => {
  it('finds a hymn by number and returns null outside the book', () => {
    expect(m.byNumber(286).title).toBe('Wonderful Words of Life');
    expect(m.byNumber(0)).toBeNull();
    expect(m.byNumber(696)).toBeNull();
    expect(m.byNumber(null)).toBeNull();
  });
});

describe('resolveHymn: number given', () => {
  it('uses the hymnal title with no flag when the email title matches after normalising', () => {
    const r = m.resolveHymn({ number: 612, title: 'onward christian soldiers' });
    expect(r).toEqual({ number: 612, title: 'Onward, Christian Soldiers!', flags: [] });
  });
  it('ignores a leading The/A, apostrophes and O/Oh', () => {
    expect(m.resolveHymn({ number: 538, title: 'Guide Me, Oh Thou Great Jehovah' }).flags).toEqual([]);
    expect(m.resolveHymn({ number: 573, title: "I'll Go Where You Want Me to Go" }).flags).toEqual([]);
    expect(m.resolveHymn({ number: 590, title: 'The Trust and Obey' }).flags).toEqual([]);
  });
  it('accepts a prefix that covers at least two words and most of the title', () => {
    expect(m.resolveHymn({ number: 204, title: 'Come, Thou Long Expected' }).flags).toEqual([]);
    expect(m.resolveHymn({ number: 73, title: 'Holy, Holy' }).flags).toEqual([]);
  });
  it('gives the hymnal title with no flag when the email has no title', () => {
    expect(m.resolveHymn({ number: 286 })).toEqual({ number: 286, title: 'Wonderful Words of Life', flags: [] });
  });
  it('flags a number whose hymnal title disagrees with the email title', () => {
    const r = m.resolveHymn({ number: 590, title: 'Onward Christian Soldiers' });
    expect(r.number).toBe(590);
    expect(r.title).toBe('Trust and Obey');
    expect(r.flags).toEqual([
      { kind: 'uncertain', text: 'Email says "Onward Christian Soldiers" but #590 is "Trust and Obey" — check' },
    ]);
  });
  it('does not let a one-word prefix such as "Holy" suppress a mismatch flag', () => {
    const r = m.resolveHymn({ number: 425, title: 'Holy' });
    expect(r.flags).toHaveLength(1);
    expect(r.flags[0].kind).toBe('uncertain');
    // a short prefix of a long title is also not enough
    expect(m.resolveHymn({ number: 425, title: 'Holy, Holy' }).flags).toHaveLength(1);
  });
  it('keeps the email text with no number when the number is outside 1-695', () => {
    for (const n of [0, 696, 1016, -3]) {
      const r = m.resolveHymn({ number: n, title: 'Some Hymn' });
      expect(r.number).toBeNull();
      expect(r.title).toBe('Some Hymn');
      expect(r.flags).toHaveLength(1);
      expect(r.flags[0].kind).toBe('uncertain');
    }
    const bare = m.resolveHymn({ number: 1016 });
    expect(bare.number).toBeNull();
    expect(bare.title).toBe('Hymn 1016');
    expect(bare.flags).toHaveLength(1);
  });
});

describe('resolveHymn: title only', () => {
  it('fills an exact normalised match with no flag', () => {
    expect(m.resolveHymn({ title: 'Does Jesus Care' })).toEqual({ number: 181, title: 'Does Jesus Care?', flags: [] });
    expect(m.resolveHymn({ title: 'Onward Christian Soldiers' })).toEqual({
      number: 612,
      title: 'Onward, Christian Soldiers!',
      flags: [],
    });
  });
  it('treats curly and straight apostrophes alike', () => {
    expect(m.resolveHymn({ title: "I'll Go Where You Want Me to Go" }).number).toBe(573);
    expect(m.resolveHymn({ title: 'I\u2019ll Go Where You Want Me to Go' }).number).toBe(573);
  });
  it('fills the lower number and flags a title used twice', () => {
    const r = m.resolveHymn({ title: 'Just As I Am' });
    expect(r.number).toBe(313);
    expect(r.flags).toEqual([{ kind: 'uncertain', text: 'Two hymns share this title (#313, #314) — check' }]);
  });
  it('fills a close match only with a best-guess flag', () => {
    const r = m.resolveHymn({ title: 'Standing on the Promise' });
    expect(r.number).toBe(518);
    expect(r.title).toBe('Standing on the Promises');
    expect(r.flags).toEqual([{ kind: 'uncertain', text: 'Best guess for "Standing on the Promise" — check' }]);
  });
  it('keeps the title as written when nothing matches', () => {
    const r = m.resolveHymn({ title: "Seven C's of History" });
    expect(r).toEqual({
      number: null,
      title: "Seven C's of History",
      flags: [{ kind: 'uncertain', text: 'Not in the hymnal — check' }],
    });
    expect(m.resolveHymn({ title: 'Creation Song...Seven C\'s of History' }).number).toBeNull();
  });
  it('never fills a number from a fuzzy match without a flag', () => {
    for (const t of ['Standing on the Promise', 'Blessed Assurence']) {
      const r = m.resolveHymn({ title: t });
      if (r.number != null) expect(r.flags.length).toBeGreaterThan(0);
    }
  });
  it('returns an empty hymn when given nothing', () => {
    expect(m.resolveHymn({})).toEqual({ number: null, title: '', flags: [] });
  });
});

describe('matchTitle and search', () => {
  it('reports the match kind', () => {
    expect(m.matchTitle('Does Jesus Care').kind).toBe('exact');
    expect(m.matchTitle('Standing on the Promise').kind).toBe('near');
    expect(m.matchTitle('zzzzzz qqqqq')).toBeNull();
  });
  it('search returns catalogue items for the title box', () => {
    const r = m.search('trust and obey', 8);
    expect(r[0].number).toBe(590);
  });
});

describe('loadHymnal', () => {
  it('fetches BASE_URL + hymns.json once and caches the promise', async () => {
    let calls = 0;
    const fetchImpl = async (url) => {
      calls += 1;
      expect(url).toBe('/base/hymns.json');
      return { json: async () => catalogue };
    };
    const a = await loadHymnal(fetchImpl, '/base/');
    const b = await loadHymnal(fetchImpl, '/base/');
    expect(a).toHaveLength(695);
    expect(b).toBe(a);
    expect(calls).toBe(1);
  });
});
