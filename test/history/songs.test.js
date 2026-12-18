import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMatcher, normaliseTitle } from '../../src/prefill/hymnal.js';
import { songKey, songsFromForm, indexHistory, lastSungNote, duplicatesInForm, suggest } from '../../src/history/songs.js';

const catalogue = JSON.parse(readFileSync(join(process.cwd(), 'public/hymns.json'), 'utf8'));
let m;
beforeAll(() => {
  m = createMatcher(catalogue);
});

const SERVICE = '2026-12-19';

// The date `weeks` whole weeks before `iso`.
function weeksBefore(iso, weeks) {
  const [y, mo, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d - weeks * 7)).toISOString().slice(0, 10);
}

// History document from { date: [[slot, number, title], ...] }.
function doc(services) {
  const out = {};
  for (const [date, songs] of Object.entries(services)) {
    out[date] = songs.map(([slot, number, title]) => ({ slot, number, title }));
  }
  return { v: 1, services: out, updatedAt: '2026-12-12T00:00:00.000Z' };
}

const index = (services) => indexHistory(doc(services), m);
const noteFor = (services, song) => lastSungNote(index(services), songKey(song, m), SERVICE);

const blankSong = () => ({ number: null, title: '', key: '', modulation: null });
function blankForm() {
  return {
    date: { day: '19', month: 'December' },
    people: { av: 'Invented Person', pianist: '', songTeam: '' },
    praiseWorship: [{ id: 'pw1', ...blankSong() }],
    kidsSong: { id: 'kids', ...blankSong() },
    hymns: { invocational: blankSong(), postOffering: blankSong(), beforeSermon: blankSong(), closing: blankSong() },
  };
}

describe('normaliseTitle export', () => {
  it('is the same clean-up the matcher uses', () => {
    expect(normaliseTitle('The Lord’s Prayer!')).toBe('lords prayer');
  });
});

describe('songKey', () => {
  it('gives a number and a bare title for the same hymn the same key', () => {
    const byNumber = songKey({ number: 92, title: 'anything at all' }, m);
    const byTitle = songKey({ number: null, title: 'this is my fathers world' }, m);
    expect(byNumber).toBe('n:92');
    expect(byTitle).toBe(byNumber);
  });

  it('accepts a number typed as text', () => {
    expect(songKey({ number: '92', title: '' }, m)).toBe('n:92');
  });

  it('drops a number outside the hymnal and uses the title', () => {
    expect(songKey({ number: 1024, title: 'Holy Holy' }, m)).toBe('t:holy holy');
    expect(songKey({ number: 0, title: 'Holy Holy' }, m)).toBe('t:holy holy');
    expect(songKey({ number: 696, title: 'Holy Holy' }, m)).toBe('t:holy holy');
  });

  it('keeps a title shared by two hymns as a title', () => {
    const key = songKey({ number: null, title: 'Holy, Holy, Holy' }, m);
    expect(key).toBe('t:holy holy holy');
    expect(key).not.toBe('n:73');
    expect(key).not.toBe('n:661');
  });

  it('does not merge a close but inexact title with a hymn', () => {
    expect(songKey({ number: null, title: 'This is My Fathers World Today' }, m)).toBe('t:this is my fathers world today');
  });

  it('ignores apostrophe and case differences in titles outside the hymnal', () => {
    const a = songKey({ number: null, title: "I'm in the Lord's Army" }, m);
    const b = songKey({ number: null, title: 'Im In The Lord’s Army' }, m);
    expect(a).toBe('t:im in the lords army');
    expect(b).toBe(a);
  });

  it('returns null for an empty song', () => {
    expect(songKey({ number: null, title: '' }, m)).toBeNull();
    expect(songKey({ number: null, title: '  !! ' }, m)).toBeNull();
    expect(songKey(null, m)).toBeNull();
    expect(songKey(undefined, m)).toBeNull();
  });

  it('works without a matcher (title only)', () => {
    expect(songKey({ number: null, title: 'This is My Father’s World' })).toBe('t:this is my fathers world');
    expect(songKey({ number: 92, title: '' })).toBe('n:92');
  });
});

describe('songsFromForm', () => {
  it('lists non-empty songs in service order with slots, without keys or modulations', () => {
    const form = blankForm();
    form.praiseWorship = [
      { id: 'pw1', number: 92, title: 'This is My Father’s World', key: 'C', modulation: 'D' },
      { id: 'pw2', ...blankSong() },
      { id: 'pw3', number: null, title: ' Made Up Chorus ', key: 'G', modulation: null },
    ];
    form.kidsSong = { id: 'kids', number: null, title: 'Invented Kids Tune', key: 'C', modulation: null };
    form.hymns.invocational = { number: 478, title: 'Sweet Hour of Prayer', key: 'A', modulation: null };
    form.hymns.closing = { number: 520, title: 'He Hideth My Soul', key: 'F', modulation: null };
    expect(songsFromForm(form)).toEqual([
      { slot: 'pw', number: 92, title: 'This is My Father’s World' },
      { slot: 'pw', number: null, title: 'Made Up Chorus' },
      { slot: 'kids', number: null, title: 'Invented Kids Tune' },
      { slot: 'invocational', number: 478, title: 'Sweet Hour of Prayer' },
      { slot: 'closing', number: 520, title: 'He Hideth My Soul' },
    ]);
  });

  it('returns nothing for a blank form', () => {
    expect(songsFromForm(blankForm())).toEqual([]);
    expect(songsFromForm(null)).toEqual([]);
  });

  it('drops a number outside the hymnal and keeps the title; drops the song if it has no title', () => {
    const form = blankForm();
    form.praiseWorship = [
      { id: 'pw1', number: 1024, title: 'Holy Holy', key: '', modulation: null },
      { id: 'pw2', number: 1500, title: '', key: '', modulation: null },
    ];
    expect(songsFromForm(form)).toEqual([{ slot: 'pw', number: null, title: 'Holy Holy' }]);
  });

  it('fills a missing title from the hymnal when given a matcher', () => {
    const form = blankForm();
    form.hymns.closing = { number: 520, title: '', key: '', modulation: null };
    expect(songsFromForm(form, m)).toEqual([{ slot: 'closing', number: 520, title: 'He Hideth My Soul' }]);
    expect(songsFromForm(form)).toEqual([{ slot: 'closing', number: 520, title: '' }]);
  });
});

describe('indexHistory', () => {
  it('collects sorted service dates, slots and a display number and title per song key', () => {
    const idx = index({
      '2026-10-10': [['closing', 92, 'old spelling']],
      '2026-09-26': [['pw', 92, 'This is My Father’s World'], ['kids', null, 'Invented Kids Tune']],
    });
    const rec = idx.songs.get('n:92');
    expect(rec).toEqual({
      key: 'n:92',
      number: 92,
      title: 'This is My Father’s World', // the hymnal's own title
      dates: ['2026-09-26', '2026-10-10'],
      slots: ['pw', 'closing'],
    });
    expect(idx.songs.get('t:invented kids tune')).toMatchObject({ number: null, title: 'Invented Kids Tune', slots: ['kids'] });
    expect(idx.isEmpty).toBe(false);
  });

  it('records a song sung twice in one service once', () => {
    const idx = index({ '2026-10-10': [['pw', 92, ''], ['closing', 92, '']] });
    expect(idx.songs.get('n:92').dates).toEqual(['2026-10-10']);
    expect(idx.songs.get('n:92').slots).toEqual(['pw', 'closing']);
  });

  it('merges a numbered entry and a bare-title entry for the same hymn', () => {
    const idx = index({
      '2026-10-10': [['pw', 92, 'This is My Father’s World']],
      '2026-10-17': [['pw', null, 'this is my fathers world']],
    });
    expect(idx.songs.size).toBe(1);
    expect(idx.songs.get('n:92').dates).toHaveLength(2);
  });

  it('knows an out-of-hymnal number by its title', () => {
    const idx = index({ '2024-05-04': [['invocational', 1024, 'Holy Holy']] });
    expect(idx.songs.get('t:holy holy')).toMatchObject({ number: null, title: 'Holy Holy' });
  });

  it('is empty for a missing, malformed or service-less document', () => {
    for (const bad of [null, undefined, {}, { v: 1, services: {} }, { services: 'x' }, 'text', { services: { 'not-a-date': [{ slot: 'pw', number: 1 }] } }]) {
      expect(indexHistory(bad, m).isEmpty).toBe(true);
    }
  });

  it('skips unusable entries and a non-array service', () => {
    const idx = indexHistory({ services: { '2026-10-10': 'nope', '2026-10-17': [null, { slot: 'pw', number: null, title: '' }, { slot: 'pw', number: 5 }] } }, m);
    expect([...idx.songs.keys()]).toEqual(['n:5']);
  });

  it('does not change the document it is given', () => {
    const d = doc({ '2026-10-10': [['pw', 92, 'x']] });
    const before = JSON.stringify(d);
    indexHistory(d, m);
    expect(JSON.stringify(d)).toBe(before);
  });
});

describe('lastSungNote', () => {
  const song = { number: 92, title: '' };

  it('says "Last sung 8 weeks ago" in grey', () => {
    expect(noteFor({ '2026-10-24': [['pw', 92, '']] }, song)).toEqual({ tone: 'grey', text: 'Last sung 8 weeks ago' });
  });

  it('says "Sung 2 weeks ago" in amber', () => {
    expect(noteFor({ '2026-12-05': [['pw', 92, '']] }, song)).toEqual({ tone: 'amber', text: 'Sung 2 weeks ago' });
  });

  it('says "Sung last week" in amber', () => {
    expect(noteFor({ '2026-12-12': [['pw', 92, '']] }, song)).toEqual({ tone: 'amber', text: 'Sung last week' });
  });

  it('goes grey from 3 weeks', () => {
    expect(noteFor({ '2026-11-28': [['pw', 92, '']] }, song)).toEqual({ tone: 'grey', text: 'Last sung 3 weeks ago' });
  });

  it('rounds days / 7 and never goes below 1 week', () => {
    // 3 days -> 0.43 -> min 1; 10 days -> 1.43 -> 1; 11 days -> 1.57 -> 2; 17 days -> 2.43 -> 2; 18 days -> 2.57 -> 3
    expect(noteFor({ '2026-12-16': [['pw', 92, '']] }, song).text).toBe('Sung last week');
    expect(noteFor({ '2026-12-09': [['pw', 92, '']] }, song).text).toBe('Sung last week');
    expect(noteFor({ '2026-12-08': [['pw', 92, '']] }, song).text).toBe('Sung 2 weeks ago');
    expect(noteFor({ '2026-12-02': [['pw', 92, '']] }, song).text).toBe('Sung 2 weeks ago');
    expect(noteFor({ '2026-12-01': [['pw', 92, '']] }, song).text).toBe('Last sung 3 weeks ago');
  });

  it('uses the most recent earlier date', () => {
    const note = noteFor({ '2026-10-24': [['pw', 92, '']], '2026-12-12': [['closing', 92, '']] }, song);
    expect(note.text).toBe('Sung last week');
  });

  it('ignores the form date itself and later dates ("Never sung here")', () => {
    expect(noteFor({ [SERVICE]: [['pw', 92, '']] }, song)).toEqual({ tone: 'grey', text: 'Never sung here' });
    expect(noteFor({ '2026-12-26': [['pw', 92, '']] }, song)).toEqual({ tone: 'grey', text: 'Never sung here' });
  });

  it('falls back to the earlier date when the same song is also on or after the form date', () => {
    const note = noteFor({ '2026-10-24': [['pw', 92, '']], [SERVICE]: [['pw', 92, '']] }, song);
    expect(note.text).toBe('Last sung 8 weeks ago');
  });

  it('says "Never sung here" for a song not in the history', () => {
    expect(noteFor({ '2026-12-12': [['pw', 5, '']] }, song)).toEqual({ tone: 'grey', text: 'Never sung here' });
  });

  it('names the month beyond 52 weeks', () => {
    expect(noteFor({ '2024-03-16': [['pw', 92, '']] }, song)).toEqual({ tone: 'grey', text: 'Last sung in March 2024' });
  });

  it('switches from weeks to the month between 52 and 53 weeks', () => {
    expect(noteFor({ [weeksBefore(SERVICE, 52)]: [['pw', 92, '']] }, song).text).toBe('Last sung 52 weeks ago');
    expect(noteFor({ [weeksBefore(SERVICE, 53)]: [['pw', 92, '']] }, song).text).toBe('Last sung in December 2025');
  });

  it('counts a song sung in any slot, e.g. closing 2 weeks ago for a Praise & Worship box (R11)', () => {
    expect(noteFor({ '2026-12-05': [['closing', 92, '']] }, { number: null, title: 'This is My Father’s World' })).toEqual({
      tone: 'amber',
      text: 'Sung 2 weeks ago',
    });
  });

  it('returns null for an empty key or an unusable service date', () => {
    const idx = index({ '2026-12-12': [['pw', 92, '']] });
    expect(lastSungNote(idx, null, SERVICE)).toBeNull();
    expect(lastSungNote(idx, 'n:92', '')).toBeNull();
    expect(lastSungNote(idx, 'n:92', '2026-02-30')).toBeNull();
  });
});

describe('duplicatesInForm', () => {
  it('returns the key of a song in two boxes, whichever way it was typed', () => {
    const form = blankForm();
    form.praiseWorship = [
      { id: 'pw1', number: 92, title: 'This is My Father’s World', key: '', modulation: null },
      { id: 'pw2', number: null, title: 'this is my fathers world', key: '', modulation: null },
    ];
    form.hymns.closing = { number: 520, title: 'He Hideth My Soul', key: '', modulation: null };
    expect([...duplicatesInForm(form, m)]).toEqual(['n:92']);
  });

  it('catches a repeat across a hymn box and a Praise & Worship box', () => {
    const form = blankForm();
    form.praiseWorship = [{ id: 'pw1', number: 478, title: '', key: '', modulation: null }];
    form.hymns.beforeSermon = { number: 478, title: 'Sweet Hour of Prayer', key: '', modulation: null };
    expect([...duplicatesInForm(form, m)]).toEqual(['n:478']);
  });

  it('returns an empty set for one filled box and one empty box', () => {
    const form = blankForm();
    form.praiseWorship = [
      { id: 'pw1', number: 92, title: '', key: '', modulation: null },
      { id: 'pw2', ...blankSong() },
    ];
    expect(duplicatesInForm(form, m).size).toBe(0);
  });

  it('does not treat two empty boxes as a repeat', () => {
    expect(duplicatesInForm(blankForm(), m).size).toBe(0);
  });
});

describe('suggest', () => {
  // Hymns 1..12 sung once each, hymn n sung (n + 2) weeks before the service
  // (so hymn 1 was 3 weeks ago ... hymn 12 was 14 weeks ago); hymn 20 last week
  // and hymn 21 two weeks ago.
  function manyServices() {
    const services = {};
    for (let n = 1; n <= 12; n += 1) services[weeksBefore(SERVICE, n + 2)] = [['pw', n, '']];
    services[weeksBefore(SERVICE, 1)] = [['pw', 20, '']];
    services[weeksBefore(SERVICE, 2)] = [['closing', 21, '']];
    return services;
  }
  const run = (services, opts) => suggest(index(services), { serviceIso: SERVICE, hymnal: catalogue, matcher: m, form: blankForm(), kind: 'pw', ...opts });

  it('lists at most 8 overdue songs, longest ago first, with weeks text and times sung', () => {
    const { overdue } = run(manyServices());
    expect(overdue).toHaveLength(8);
    expect(overdue.map((o) => o.number)).toEqual([12, 11, 10, 9, 8, 7, 6, 5]);
    expect(overdue[0]).toEqual({
      key: 'n:12',
      number: 12,
      title: catalogue.find((h) => h.number === 12).title,
      weeksText: '14 weeks ago',
      timesSung: 1,
    });
  });

  it('excludes songs sung 1 and 2 weeks ago', () => {
    const { overdue } = run(manyServices(), { kind: 'hymn' });
    expect(overdue.map((o) => o.number)).not.toContain(20);
    expect(overdue.map((o) => o.number)).not.toContain(21);
    // 3 weeks ago is fine
    const small = run({ [weeksBefore(SERVICE, 3)]: [['pw', 1, '']] });
    expect(small.overdue.map((o) => o.number)).toEqual([1]);
  });

  it('excludes a song already on the form, found by number or by title', () => {
    const form = blankForm();
    form.praiseWorship = [{ id: 'pw1', number: 12, title: '', key: '', modulation: null }];
    form.hymns.closing = { number: null, title: catalogue.find((h) => h.number === 11).title, key: '', modulation: null };
    const { overdue, neverSung } = run(manyServices(), { form });
    expect(overdue.map((o) => o.number)).toEqual([10, 9, 8, 7, 6, 5, 4, 3]);
    expect(neverSung.map((n) => n.number)).not.toContain(12);
  });

  it('counts services, not slots, and counts only dates before the service', () => {
    const services = {
      [weeksBefore(SERVICE, 20)]: [['pw', 92, ''], ['closing', 92, '']],
      [weeksBefore(SERVICE, 10)]: [['pw', 92, '']],
      [SERVICE]: [['pw', 92, '']],
      '2027-01-02': [['pw', 92, '']],
    };
    const { overdue } = run(services);
    expect(overdue).toHaveLength(1);
    expect(overdue[0]).toMatchObject({ number: 92, timesSung: 2, weeksText: '10 weeks ago' });
  });

  it('uses "in <Month Year>" beyond 52 weeks', () => {
    const { overdue } = run({ '2024-03-16': [['pw', 92, '']] });
    expect(overdue[0].weeksText).toBe('in March 2024');
  });

  it('hymn kind offers only hymnal hymns', () => {
    const services = { ...manyServices(), [weeksBefore(SERVICE, 30)]: [['pw', null, 'Invented Chorus']] };
    expect(run(services, { kind: 'hymn' }).overdue.every((o) => o.number != null)).toBe(true);
    const pw = run({ [weeksBefore(SERVICE, 30)]: [['pw', null, 'Invented Chorus']], [weeksBefore(SERVICE, 5)]: [['pw', 1, '']] }, { kind: 'pw' });
    expect(pw.overdue.map((o) => o.title)).toEqual(['Invented Chorus', catalogue[0].title]);
    expect(pw.overdue[0].number).toBeNull();
    const hymn = run({ [weeksBefore(SERVICE, 30)]: [['pw', null, 'Invented Chorus']], [weeksBefore(SERVICE, 5)]: [['pw', 1, '']] }, { kind: 'hymn' });
    expect(hymn.overdue.map((o) => o.number)).toEqual([1]);
  });

  it('pw kind leaves out songs only ever sung as the Kids Song, but keeps those sung elsewhere too', () => {
    const services = {
      [weeksBefore(SERVICE, 30)]: [['kids', null, 'Invented Kids Tune'], ['kids', null, 'Both Tune']],
      [weeksBefore(SERVICE, 20)]: [['pw', null, 'Both Tune']],
    };
    expect(run(services, { kind: 'pw' }).overdue.map((o) => o.title)).toEqual(['Both Tune']);
  });

  it('kids kind offers only songs sung as the Kids Song and no never-sung group', () => {
    const services = {
      [weeksBefore(SERVICE, 30)]: [['kids', null, 'Invented Kids Tune'], ['pw', null, 'Invented Chorus']],
      [weeksBefore(SERVICE, 20)]: [['kids', 92, '']],
    };
    const result = run(services, { kind: 'kids' });
    expect(result.overdue.map((o) => o.title)).toEqual(['Invented Kids Tune', 'This is My Father’s World']);
    expect(result.neverSung).toEqual([]);
  });

  it('gives 4 never-sung hymnal hymns for hymn and pw kinds, none of them in the history', () => {
    const services = manyServices();
    for (const kind of ['hymn', 'pw']) {
      const { neverSung } = run(services, { kind });
      expect(neverSung).toHaveLength(4);
      const inHistory = new Set([...Array.from({ length: 12 }, (_, i) => i + 1), 20, 21]);
      for (const h of neverSung) {
        expect(inHistory.has(h.number)).toBe(false);
        expect(h.title).toBe(catalogue.find((c) => c.number === h.number).title);
      }
      expect(new Set(neverSung.map((h) => h.number)).size).toBe(4);
    }
  });

  it('never-sung is fixed by the service date: same date, same four; next week, a different four', () => {
    const idx = index(manyServices());
    const pick = (iso) => suggest(idx, { kind: 'hymn', form: blankForm(), serviceIso: iso, hymnal: catalogue, matcher: m }).neverSung.map((h) => h.number);
    expect(pick(SERVICE)).toEqual(pick(SERVICE));
    expect(pick('2026-12-26')).toHaveLength(4);
    expect(pick('2026-12-26')).not.toEqual(pick(SERVICE));
    expect(pick('2027-01-02')).not.toEqual(pick('2026-12-26'));
  });

  it('never-sung does not change when the form changes the other boxes (only drops a hymn already on the form)', () => {
    const idx = index(manyServices());
    const base = suggest(idx, { kind: 'hymn', form: blankForm(), serviceIso: SERVICE, hymnal: catalogue, matcher: m }).neverSung;
    const form = blankForm();
    form.hymns.closing = { number: 478, title: '', key: '', modulation: null };
    const same = suggest(idx, { kind: 'hymn', form, serviceIso: SERVICE, hymnal: catalogue, matcher: m }).neverSung;
    expect(same.map((h) => h.number)).toEqual(base.map((h) => h.number));
  });

  it('a hymn on the form is not offered as never-sung', () => {
    const idx = index(manyServices());
    const base = suggest(idx, { kind: 'hymn', form: blankForm(), serviceIso: SERVICE, hymnal: catalogue, matcher: m }).neverSung;
    const form = blankForm();
    form.hymns.closing = { number: base[0].number, title: '', key: '', modulation: null };
    const next = suggest(idx, { kind: 'hymn', form, serviceIso: SERVICE, hymnal: catalogue, matcher: m }).neverSung;
    expect(next).toHaveLength(4);
    expect(next.map((h) => h.number)).not.toContain(base[0].number);
  });

  it('works without a passed matcher', () => {
    const idx = index(manyServices());
    const a = suggest(idx, { kind: 'hymn', form: blankForm(), serviceIso: SERVICE, hymnal: catalogue });
    const b = suggest(idx, { kind: 'hymn', form: blankForm(), serviceIso: SERVICE, hymnal: catalogue, matcher: m });
    expect(a).toEqual(b);
  });

  it('suggests nothing from an empty history', () => {
    const idx = indexHistory({ v: 1, services: {} }, m);
    for (const kind of ['hymn', 'pw', 'kids']) {
      expect(suggest(idx, { kind, form: blankForm(), serviceIso: SERVICE, hymnal: catalogue, matcher: m })).toEqual({ overdue: [], neverSung: [] });
    }
    expect(suggest(null, { kind: 'pw', serviceIso: SERVICE, hymnal: catalogue })).toEqual({ overdue: [], neverSung: [] });
  });

  it('suggests nothing for an unknown kind or an unusable service date', () => {
    const idx = index(manyServices());
    expect(suggest(idx, { kind: 'nope', serviceIso: SERVICE, hymnal: catalogue })).toEqual({ overdue: [], neverSung: [] });
    expect(suggest(idx, { kind: 'pw', serviceIso: 'soon', hymnal: catalogue })).toEqual({ overdue: [], neverSung: [] });
  });
});
