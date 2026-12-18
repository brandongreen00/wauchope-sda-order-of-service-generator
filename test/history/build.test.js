// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMatcher } from '../../src/prefill/hymnal.js';
import { buildHistory, runBuild } from '../../scripts/hymn-history/build.mjs';
import { renderSheet, song } from './sheet-pdf.js';

// Invented sheets only. An entry is what the extractor gives the builder:
// manifest fields plus the text lines of the left copy.

const catalogue = JSON.parse(readFileSync(join(process.cwd(), 'public/hymns.json'), 'utf8'));
const matcher = createMatcher(catalogue);
const NOW = new Date('2026-12-18T00:00:00Z');

function sheet(header, songs, extra = []) {
  return [
    `Order of Service for ${header}`,
    'AV: Quentin Marlowe',
    'Pianist: Ottoline Brack',
    'Song Team: Wendell & Fern Tasker',
    'Front of the Church Lesson: Barnaby Quill',
    'Praise & Worship:',
    ...songs,
    'Welcome & Announcements',
    ...extra,
  ];
}

let n = 0;
const entry = (lines, { emailDate, originalName = 'Order of Service .pdf', ...rest } = {}) => ({
  file: `f${(n += 1)}.pdf`,
  originalName,
  emailDate,
  messageId: `m${n}`,
  left: lines,
  whole: lines,
  hasText: true,
  ...rest,
});
const build = (entries, existing = null) => buildHistory({ entries, existing, matcher, now: NOW });

describe('buildHistory', () => {
  it('writes the history document shape', () => {
    const { doc } = build([entry(sheet('26 September', ['92 – This is My Father’s World – C']), { emailDate: '2026-09-25T21:00:00Z' })]);
    expect(doc).toEqual({
      v: 1,
      services: { '2026-09-26': [{ slot: 'pw', number: 92, title: 'This is My Father’s World' }] },
      updatedAt: NOW.toISOString(),
    });
  });

  it('keeps the later email when two PDFs are for the same Sabbath', () => {
    const later = entry(sheet('26 September', ['108 - Amazing Grace']), { emailDate: '2026-09-25T22:00:00Z' });
    const earlier = entry(sheet('26 September', ['92 - This is My Father’s World']), { emailDate: '2026-09-25T08:00:00Z' });
    const { doc, report, summary } = build([later, earlier]);
    expect(doc.services['2026-09-26']).toEqual([{ slot: 'pw', number: 108, title: 'Amazing Grace' }]);
    expect(summary.skipped).toBe(1);
    expect(report).toContain(`${earlier.file} ("Order of Service .pdf"), email 2026-09-25T08:00:00Z: replaced by a later email for 2026-09-26`);
  });

  it('merges with an existing document: both kept, and an existing week wins over a PDF', () => {
    const existing = {
      v: 1,
      services: {
        '2026-12-19': [{ slot: 'pw', number: 305, title: 'Give Me Jesus' }],
        '2026-09-19': [{ slot: 'closing', number: 518, title: 'Standing on the Promises' }],
      },
      updatedAt: '2026-12-12T00:00:00.000Z',
    };
    const { doc, report, summary } = build(
      [
        entry(sheet('Sep 19', ['163 At the Cross - C']), { emailDate: '2026-09-18T21:00:00Z' }),
        entry(sheet('26 September', ['108 - Amazing Grace']), { emailDate: '2026-09-25T21:00:00Z' }),
      ],
      existing,
    );
    expect(Object.keys(doc.services)).toEqual(['2026-09-19', '2026-09-26', '2026-12-19']);
    expect(doc.services['2026-09-19']).toEqual(existing.services['2026-09-19']);
    expect(doc.services['2026-12-19']).toEqual(existing.services['2026-12-19']);
    expect(doc.services['2026-09-26']).toEqual([{ slot: 'pw', number: 108, title: 'Amazing Grace' }]);
    expect(summary.servicesFromPdfs).toBe(1);
    expect(summary.servicesKeptFromExisting).toBe(2);
    expect(report).toMatch(/## Weeks kept from the existing history[^#]*2026-09-19/);
  });

  it('lists a Saturday in the range with no PDF', () => {
    const { report, summary } = build([
      entry(sheet('Sep 12', ['108 - Amazing Grace']), { emailDate: '2026-09-11T21:00:00Z' }),
      entry(sheet('26 September', ['92 - This is My Father’s World']), { emailDate: '2026-09-25T21:00:00Z' }),
    ]);
    expect(summary.weeksWithNoPdf).toBe(1);
    expect(report).toMatch(/## Saturdays with no service\n\n- 2026-09-19\n/);
  });

  it('reports disagreements, out-of-hymnal numbers, unreadable lines, items and non-Saturday dates', () => {
    const { doc, report, summary } = build([
      entry(
        sheet('July 26', ['92 – Amazing Grace', '1024 Holy Holy', '### ~~ ##'], ['Hymn: ITEM - Cordelia Brisk', 'Hymn: 305 Give Me Jesus']),
        { emailDate: '2024-07-26T11:00:00Z', originalName: 'Order of Service 26:7.pdf' },
      ),
    ]);
    expect(doc.services['2024-07-26']).toEqual([
      { slot: 'pw', number: 92, title: 'This is My Father’s World' },
      { slot: 'pw', number: null, title: 'Holy Holy' },
      { slot: 'beforeSermon', number: 305, title: 'Give Me Jesus' },
    ]);
    expect(summary).toMatchObject({ disagreements: 1, outOfHymnal: 1, unreadable: 1, itemsWithNoSong: 1, nonSaturday: 1 });
    expect(report).toContain('2024-07-26: `92 – Amazing Grace`: #92 is "This is My Father’s World" in the hymnal');
    expect(report).toContain('2024-07-26: 1024 "Holy Holy"');
    expect(report).toContain('2024-07-26: `### ~~ ##`');
    expect(report).toContain('2024-07-26 is a Friday');
  });

  it('skips a PDF with no date, no text, no songs or a read error, and says why', () => {
    const { doc, report, summary } = build([
      entry(['Praise & Worship:', '108 - Amazing Grace'], { emailDate: '2026-09-25T21:00:00Z', originalName: 'Order of Service - 26 September 2026.pdf' }),
      entry([], { emailDate: '2026-09-25T21:00:00Z', hasText: false, whole: [] }),
      entry(sheet('26 September', []), { emailDate: '2026-09-25T21:00:00Z' }),
      { file: 'gone.pdf', originalName: 'x.pdf', emailDate: '2026-09-25T21:00:00Z', error: 'file not found' },
    ]);
    expect(doc.services).toEqual({});
    expect(summary.skipped).toBe(4);
    expect(report).toContain('has no readable service date in its header; its file name says 2026-09-26');
    expect(report).toContain('has no text in it (a scanned image?)');
    expect(report).toContain('has no songs (service 2026-09-26)');
    expect(report).toContain('gone.pdf ("x.pdf"), email 2026-09-25T21:00:00Z: could not be read (file not found)');
  });

  it('falls back to the whole page when the left half has no songs, and says so', () => {
    const lines = sheet('26 September', ['108 - Amazing Grace']);
    const { doc, report, summary } = build([entry([], { emailDate: '2026-09-25T21:00:00Z', whole: lines })]);
    expect(doc.services['2026-09-26']).toEqual([{ slot: 'pw', number: 108, title: 'Amazing Grace' }]);
    expect(summary.fallback).toBe(1);
    expect(report).toMatch(/## PDFs read with the whole-page fallback\n\n- 2026-09-26: /);
  });

  it('lists a file name whose date disagrees with the header', () => {
    const { doc, report } = build([
      entry(sheet('January 11', ['108 - Amazing Grace']), { emailDate: '2025-01-10T21:00:00Z', originalName: 'Order of Service 11 Jan 2024.pdf' }),
    ]);
    expect(Object.keys(doc.services)).toEqual(['2025-01-11']);
    expect(report).toContain('("Order of Service 11 Jan 2024.pdf"): header 2025-01-11, file name 2024-01-11');
  });

  it('keeps no names from people, class or notice lines in history.json', () => {
    const names = ['Quentin', 'Marlowe', 'Ottoline', 'Brack', 'Wendell', 'Fern', 'Tasker', 'Barnaby', 'Quill', 'Cordelia', 'Alaric', 'Venn'];
    const { doc, report } = build([
      entry(
        sheet('26 September', ['92 – This is My Father’s World – C', 'Kids Song – Jesus Loves Me'], [
          'Invocational: 478 – Sweet Hour of Prayer',
          'Children’s Story – Alaric Venn',
          'Hymn: 305 Give Me Jesus',
          'Sermon – Pr Alaric Venn',
          'Special Item - Cordelia',
          'Hymn: 518 Standing on the Promises',
          'Benediction – Alaric',
        ]),
        { emailDate: '2026-09-25T21:00:00Z' },
      ),
    ]);
    const out = JSON.stringify(doc);
    for (const name of names) expect(out).not.toContain(name);
    expect(doc.services['2026-09-26']).toHaveLength(5);
    // The people and class lines are not in a song part, so not even the report quotes them.
    for (const name of ['Quentin', 'Ottoline', 'Wendell', 'Barnaby']) expect(report).not.toContain(name);
  });
});

describe('runBuild on a folder', () => {
  let dir;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'hymn-history-test-'));
    mkdirSync(join(dir, 'pdfs'));
    const pdf = await renderSheet((state) => {
      state.date = { day: '19', month: 'September' };
      state.people = { av: 'Quentin Marlowe', pianist: 'Ottoline Brack', songTeam: 'Wendell Tasker' };
      state.praiseWorship = [{ id: 'a', ...song(163, 'At the Cross', 'C') }];
      state.kidsSong = { id: 'kids', ...song(null, 'Jesus Loves Me', 'C') };
      state.hymns.invocational = song(661, 'Holy, Holy, Holy', 'Eb');
      state.hymns.closing = song(518, 'Standing on the Promises', 'C');
    });
    writeFileSync(join(dir, 'pdfs', 'a.pdf'), pdf);
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify([
        { file: 'a.pdf', originalName: 'Order of Service .pdf', emailDate: '2026-09-18T21:00:00Z', messageId: 'm1' },
        { file: 'missing.pdf', originalName: 'Order of Service .pdf', emailDate: '2026-09-11T21:00:00Z', messageId: 'm2' },
      ]),
    );
    writeFileSync(
      join(dir, 'existing.json'),
      JSON.stringify({ v: 1, services: { '2026-12-19': [{ slot: 'pw', number: 305, title: 'Give Me Jesus' }] }, updatedAt: '2026-12-12T00:00:00.000Z' }),
    );
  }, 60000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('reads the PDFs and writes only history.json and report.md', async () => {
    const before = readdirSync(dir).sort();
    const { summary } = await runBuild(dir, { existingPath: join(dir, 'existing.json'), now: NOW });
    expect(readdirSync(dir).sort()).toEqual([...before, 'history.json', 'report.md'].sort());
    const doc = JSON.parse(readFileSync(join(dir, 'history.json'), 'utf8'));
    expect(doc.services).toEqual({
      '2026-09-19': [
        { slot: 'pw', number: 163, title: 'At the Cross' },
        { slot: 'kids', number: null, title: 'Jesus Loves Me' },
        { slot: 'invocational', number: 661, title: 'Holy, Holy, Holy' },
        { slot: 'closing', number: 518, title: 'Standing on the Promises' },
      ],
      '2026-12-19': [{ slot: 'pw', number: 305, title: 'Give Me Jesus' }],
    });
    expect(summary).toMatchObject({ servicesFromPdfs: 1, servicesKeptFromExisting: 1, skipped: 1 });
    const report = readFileSync(join(dir, 'report.md'), 'utf8');
    expect(report).toContain('missing.pdf ("Order of Service .pdf"), email 2026-09-11T21:00:00Z: could not be read (file not found)');
    expect(readFileSync(join(dir, 'history.json'), 'utf8')).not.toMatch(/Quentin|Ottoline|Wendell/);
  }, 60000);
});
