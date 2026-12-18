// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMatcher } from '../../src/prefill/hymnal.js';
import { extractPdf, itemsToLines, dropRepeats } from '../../scripts/hymn-history/extract.mjs';
import { parseService } from '../../scripts/hymn-history/parse.js';
import { renderSheet, song } from './sheet-pdf.js';

// Renders the app's own Order of Service PDF (two copies side by side) with
// invented names and songs, then reads it back.

const catalogue = JSON.parse(readFileSync(join(process.cwd(), 'public/hymns.json'), 'utf8'));
const matcher = createMatcher(catalogue);

function fillSheet(state) {
  state.date = { day: '26', month: 'September' };
  state.people = { av: 'Quentin Marlowe', pianist: 'Ottoline Brack', songTeam: 'Wendell & Fern Tasker' };
  state.classes = { frontOfChurch: 'Barnaby Quill', backOfChurch: 'Henrietta Voss', seekersHall: 'Ignatius Pell', threeAngels: 'Rosalind Thorne' };
  state.praiseWorship = [
    { id: 'a', ...song(92, 'This is My Father’s World', 'C', 'D') },
    { id: 'b', ...song(520, 'He Hideth My Soul', 'C') },
    { id: 'c', ...song(197, 'The King of Love My Shepherd Is', 'Bb') },
  ];
  state.kidsSong = { id: 'kids', ...song(null, 'I’m in The Lord’s Army', 'C') };
  state.hymns = {
    invocational: song(478, 'Sweet Hour of Prayer', 'A'),
    postOffering: song(618, 'Stand Up! Stand Up for Jesus!', 'G'),
    beforeSermon: song(294, 'Power in the Blood', 'G'),
    closing: song(612, 'Onward, Christian Soldiers!', 'D'),
  };
}

describe('extracting the app PDF', () => {
  let text;
  beforeAll(async () => {
    text = await extractPdf(await renderSheet(fillSheet));
  }, 60000);

  it('reads the left copy only: each song line once', () => {
    expect(text.hasText).toBe(true);
    expect(text.pages).toBe(1);
    const once = (needle) => text.left.filter((l) => l.includes(needle)).length;
    expect(text.left[0]).toBe('Order of Service for 26 September');
    expect(once('Order of Service for')).toBe(1);
    expect(once('This is My Father’s World')).toBe(1);
    expect(once('Sweet Hour of Prayer')).toBe(1);
    expect(once('Onward, Christian Soldiers!')).toBe(1);
    expect(text.left).toContain('92 – This is My Father’s World – C → D');
    expect(text.left).toContain('Invocational: 478 – Sweet Hour of Prayer – A');
    expect(text.left).toContain('Kids Song – I’m in The Lord’s Army – C');
  });

  it('parses back to the same songs, with no names', () => {
    const r = parseService(text.left, { fileName: 'Order of Service - 26 September 2026.pdf', emailDate: '2026-09-25T21:00:00Z', matcher });
    expect(r.date).toBe('2026-09-26');
    expect(r.songs).toEqual([
      { slot: 'pw', number: 92, title: 'This is My Father’s World' },
      { slot: 'pw', number: 520, title: 'He Hideth My Soul' },
      { slot: 'pw', number: 197, title: 'The King of Love My Shepherd Is' },
      { slot: 'kids', number: null, title: 'I’m in The Lord’s Army' },
      { slot: 'invocational', number: 478, title: 'Sweet Hour of Prayer' },
      { slot: 'postOffering', number: 618, title: 'Stand Up! Stand Up for Jesus!' },
      { slot: 'beforeSermon', number: 294, title: 'Power in the Blood' },
      { slot: 'closing', number: 612, title: 'Onward, Christian Soldiers!' },
    ]);
    expect(r.problems).toEqual([]);
    expect(JSON.stringify(r.songs)).not.toMatch(/Quentin|Ottoline|Barnaby|Henrietta|Ignatius|Rosalind|Wendell/);
  });
});

describe('lines from text items', () => {
  it('joins items on one baseline in x order, adding a space only across a gap', () => {
    const items = [
      { str: 'Hymn:', x: 40, y: 500, width: 30, size: 10 },
      { str: 'Spotlight/O', x: 40, y: 480, width: 50, size: 10 },
      { str: 'ff', x: 90, y: 480, width: 6, size: 10 },
      { str: 'ering', x: 96, y: 480, width: 25, size: 10 },
      { str: '305 Give Me Jesus', x: 75, y: 500.4, width: 80, size: 10 },
    ];
    expect(itemsToLines(items)).toEqual(['Hymn: 305 Give Me Jesus', 'Spotlight/Offering']);
  });

  it('drops exact repeat lines for the whole-page fallback', () => {
    expect(dropRepeats(['a', 'b', 'a', 'c', 'b'])).toEqual(['a', 'b', 'c']);
  });
});
