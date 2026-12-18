// @vitest-environment happy-dom
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEmail } from '../../src/prefill/mime.js';
import { createMatcher } from '../../src/prefill/hymnal.js';
import { digestParsed, itemFromDigest, sabbathReadiness, unreadableDigest } from '../../src/prefill/readiness.js';
import { parse5Html } from '../../worker/html.js';

const root = process.cwd();
const matcher = createMatcher(JSON.parse(readFileSync(join(root, 'public/hymns.json'), 'utf8')));
const raw = (file) => readFileSync(join(root, 'test/fixtures', file));
const aedt = (iso, h = 10, m = 0) => new Date(Date.parse(`${iso}T00:00:00Z`) + (h * 60 + m) * 60000 - 11 * 3600000);

const FILES = {
  b1212: 'bulletins/2026-12-12.eml',
  b1205: 'bulletins/2026-12-05.eml',
  pastor1: 'pastor/1-2026-12-12-opening-before-closing.eml',
  pastor2: 'pastor/2-2026-12-05-guest-forwarded-list.eml',
  pastor4: 'pastor/4-2026-10-10-music-team-chooses-no-story.eml',
  prayer: 'pastor/negative-prayer-meeting-tonight.eml',
  fwdBulletin: 'forwarded/owner-attachment-forward-of-bulletin.eml',
  fwdPastor: 'forwarded/owner-attachment-forward-of-pastor.eml',
};
const dom = {}; // parsed in the browser's way (DOMParser)
const digests = {}; // digested in the Worker's way (parse5)
beforeAll(async () => {
  for (const [name, file] of Object.entries(FILES)) {
    dom[name] = await parseEmail(raw(file));
    digests[name] = digestParsed(await parseEmail(raw(file), { html: parse5Html }));
  }
});

// Each scenario: [name, now, [[fixture, kind, receivedAt], ...]]
const SCENARIOS = () => [
  ['normal week', aedt('2026-12-10'), [['b1212', 'bulletin', aedt('2026-12-09', 20)], ['pastor1', 'pastor', aedt('2026-12-09', 21)]]],
  ['bulletin only', aedt('2026-12-10'), [['b1212', 'bulletin', aedt('2026-12-09', 20)]]],
  ['worship email only', aedt('2026-12-10'), [['pastor1', 'pastor', aedt('2026-12-09', 21)]]],
  ["last week's bulletin (NEXT WEEK block) and the worship email", aedt('2026-12-10'), [['b1205', 'bulletin', aedt('2026-12-02', 20)], ['pastor1', 'pastor', aedt('2026-12-09', 21)]]],
  ['a worship email received before last Sunday', aedt('2026-12-10'), [['b1212', 'bulletin', aedt('2026-12-09', 20)], ['pastor1', 'pastor', aedt('2026-12-05', 21)]]],
  ['a pastor email that is not about worship', aedt('2026-12-10'), [['b1212', 'bulletin', aedt('2026-12-09', 20)], ['prayer', 'pastor', aedt('2026-12-09', 21)]]],
  ['a forwarded bulletin and the worship email', aedt('2026-12-10'), [['fwdBulletin', 'forward', aedt('2026-12-09', 20)], ['pastor1', 'pastor', aedt('2026-12-09', 21)]]],
  ['a forwarded worship email (17 Oct)', aedt('2026-10-16', 13), [['fwdPastor', 'forward', aedt('2026-10-16', 12)]]],
  ['hymns all to be chosen by the music team', aedt('2026-10-08', 21), [['pastor4', 'pastor', aedt('2026-10-08', 20)]]],
  ['nothing saved', aedt('2026-12-10'), []],
];

describe('sabbathReadiness', () => {
  it('reads a normal week as ready', () => {
    const items = [
      { id: 'b', kind: 'bulletin', receivedAt: aedt('2026-12-09', 20).toISOString(), parsed: dom.b1212 },
      { id: 'p', kind: 'pastor', receivedAt: aedt('2026-12-09', 21).toISOString(), parsed: dom.pastor1 },
    ];
    expect(sabbathReadiness(items, aedt('2026-12-10'), matcher)).toEqual({ sabbath: '2026-12-12', bulletin: true, worship: true, ready: true });
  });

  it.each(SCENARIOS().map((s) => [s[0], s]))('gives the same answer from digests as from the full emails: %s', (_, [, now, list]) => {
    const full = list.map(([f, kind, at], i) => ({ id: String(i), kind, receivedAt: at.toISOString(), parsed: dom[f] }));
    const digested = list.map(([f, kind, at], i) =>
      itemFromDigest({ id: String(i), kind, receivedAt: at.toISOString(), digest: JSON.parse(JSON.stringify(digests[f])) }),
    );
    expect(sabbathReadiness(digested, now)).toEqual(sabbathReadiness(full, now, matcher));
  });

  it('answers each scenario as the form would', () => {
    const answers = SCENARIOS().map(([name, now, list]) => {
      const items = list.map(([f, kind, at], i) => itemFromDigest({ id: String(i), kind, receivedAt: at.toISOString(), digest: digests[f] }));
      const r = sabbathReadiness(items, now);
      return [name, r.bulletin, r.worship, r.ready];
    });
    expect(answers).toEqual([
      ['normal week', true, true, true],
      ['bulletin only', true, false, false],
      ['worship email only', false, true, false],
      ["last week's bulletin (NEXT WEEK block) and the worship email", false, true, false],
      ['a worship email received before last Sunday', true, false, false],
      ['a pastor email that is not about worship', true, false, false],
      ['a forwarded bulletin and the worship email', true, true, true],
      ['a forwarded worship email (17 Oct)', false, true, false],
      ['hymns all to be chosen by the music team', false, true, false],
      ['nothing saved', false, false, false],
    ]);
  });

  it('keeps a digest small, without names from the roster', () => {
    const d = digests.b1212;
    const text = JSON.stringify(d);
    expect(text.length).toBeLessThan(400);
    expect(text).not.toContain('Sloane');
    expect(d.bulletin.thisWeek).toEqual({ date: '2026-12-12' });
    expect(digests.pastor1.worship).toEqual({ sabbath: '2026-12-12', hymns: ['postOffering', 'beforeSermon', 'closing'], chosen: [] });
    expect(digests.pastor4.worship.chosen).toEqual(['postOffering', 'beforeSermon', 'closing']);
    expect(digests.prayer.worship).toBeNull();
  });

  it('treats an unreadable or old-version digest as an unreadable email', () => {
    const at = aedt('2026-12-09', 20).toISOString();
    for (const digest of [unreadableDigest(), { ...digests.b1212, v: 99 }, null]) {
      const item = itemFromDigest({ id: 'x', kind: 'bulletin', receivedAt: at, digest });
      expect(item.parsed).toBeNull();
      expect(sabbathReadiness([item], aedt('2026-12-10')).bulletin).toBe(false);
    }
  });
});
