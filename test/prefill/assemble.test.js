// @vitest-environment happy-dom
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEmail } from '../../src/prefill/mime.js';
import { createMatcher } from '../../src/prefill/hymnal.js';
import { assemblePrefill, worshipSubjectRank } from '../../src/prefill/assemble.js';

const root = process.cwd();
const matcher = createMatcher(JSON.parse(readFileSync(join(root, 'public/hymns.json'), 'utf8')));
const load = (file) => parseEmail(readFileSync(join(root, 'test/fixtures', file)));

// Instants written as Sydney local time in summer/spring (AEDT = UTC+11, AEST = UTC+10).
const aedt = (iso, h = 10, m = 0) => new Date(Date.parse(`${iso}T00:00:00Z`) + (h * 60 + m) * 60000 - 11 * 3600000);
const aest = (iso, h = 10, m = 0) => new Date(Date.parse(`${iso}T00:00:00Z`) + (h * 60 + m) * 60000 - 10 * 3600000);

const ROSTER = ['people.av', 'people.pianist', 'people.songTeam', 'classes.frontOfChurch', 'classes.backOfChurch', 'classes.seekersHall', 'classes.threeAngels'];
const FALLBACK = { kind: 'fallback', text: "From last week's bulletin — may change" };
const kinds = (r) => r.notices.map((n) => n.kind);

let prayerTonight, b1212, b1205, pastor1, pastor2, pastor4, pastor5, pastor6, fwdBulletin, fwdPastor;
beforeAll(async () => {
  [prayerTonight, b1212, b1205, pastor1, pastor2, pastor4, pastor5, pastor6, fwdBulletin, fwdPastor] = await Promise.all([
    load('pastor/negative-prayer-meeting-tonight.eml'),
    load('bulletins/2026-12-12.eml'),
    load('bulletins/2026-12-05.eml'),
    load('pastor/1-2026-12-12-opening-before-closing.eml'),
    load('pastor/2-2026-12-05-guest-forwarded-list.eml'),
    load('pastor/4-2026-10-10-music-team-chooses-no-story.eml'),
    load('pastor/5-2026-09-26-hymn1-to-be-chosen.eml'),
    load('pastor/6-2026-10-31-member-forwarded-titles-only.eml'),
    load('forwarded/owner-attachment-forward-of-bulletin.eml'),
    load('forwarded/owner-attachment-forward-of-pastor.eml'),
  ]);
});

const item = (id, kind, receivedAt, parsed) => ({ id, kind, receivedAt: new Date(receivedAt).toISOString(), parsed });

describe('Thursday, normal week', () => {
  it('fills the roster, hymns and story, with flags only from the readers', () => {
    const now = aedt('2026-12-10');
    const r = assemblePrefill({
      items: [
        item('b', 'bulletin', aedt('2026-12-09', 20), b1212),
        item('p', 'pastor', aedt('2026-12-09', 21), pastor1),
      ],
      now,
      matcher,
    });
    expect(r.sabbath.iso).toBe('2026-12-12');
    expect(r.values).toEqual({
      'date.day': '12',
      'date.month': 'December',
      'people.av': 'Sloane & Uma',
      'people.pianist': 'Mika',
      'people.songTeam': 'Harper, Indy, Nyla, Gray, Orla-Pax, Remy',
      'classes.frontOfChurch': 'Corin',
      'classes.backOfChurch': 'Hollis',
      'classes.seekersHall': 'Emery',
      'classes.threeAngels': 'Fern',
      'hymns.postOffering.number': 286,
      'hymns.postOffering.title': 'Wonderful Words of Life',
      'hymns.beforeSermon.number': 590,
      'hymns.beforeSermon.title': 'Trust and Obey',
      'hymns.closing.number': 518,
      'hymns.closing.title': 'Standing on the Promises',
      childrensStory: true,
    });
    expect(r.flags).toEqual({});
    expect(r.notices).toEqual([]);
    expect(r.sources.bulletin).toMatchObject({ id: 'b', block: 'thisWeek', date: '2026-12-12' });
    expect(r.sources.worship.id).toBe('p');
    expect(r.sources.worship.sourceLines).toContain('Opening: #286 Wonderful Words of Life');
    expect(r.sources.otherWorship).toEqual([]);
  });

  it('never offers invocational, praiseWorship or kidsSong', () => {
    const r = assemblePrefill({
      items: [item('b', 'bulletin', aedt('2026-12-09', 20), b1212), item('p', 'pastor', aedt('2026-12-09', 21), pastor1)],
      now: aedt('2026-12-10'),
      matcher,
    });
    const paths = [...Object.keys(r.values), ...Object.keys(r.flags)];
    expect(paths.filter((p) => /invocational|praiseWorship|kidsSong|\.key|modulation/.test(p))).toEqual([]);
  });
});

describe('Tuesday with only last week\'s bulletin', () => {
  it('uses NEXT WEEK with seven fallback flags and says there is no worship email', () => {
    const r = assemblePrefill({
      items: [item('b', 'bulletin', aedt('2026-12-02', 22), b1205)],
      now: aedt('2026-12-08'),
      matcher,
    });
    expect(r.sabbath.iso).toBe('2026-12-12');
    expect(r.sources.bulletin).toMatchObject({ id: 'b', block: 'nextWeek', date: '2026-12-12' });
    expect(r.values['people.av']).toBe('Sloane & Uma');
    for (const path of ROSTER) expect(r.flags[path]).toContainEqual(FALLBACK);
    expect(Object.keys(r.flags).filter((p) => r.flags[p].some((f) => f.kind === 'fallback'))).toHaveLength(7);
    expect(kinds(r)).toEqual(['lastWeeksBulletin', 'noWorship']);
    expect(r.notices[0].text).toBe("Roster from last week's bulletin — may change");
    expect(r.notices[1].text).toBe('No worship email found for 12 Dec');
    expect(r.values.childrensStory).toBeUndefined();
    expect(Object.keys(r.values).filter((p) => p.startsWith('hymns'))).toEqual([]);
  });
});

describe('choosing between emails', () => {
  it('uses the newest of two bulletins for one week', () => {
    const resend = { ...b1212, text: b1212.text.map((l) => l.replace('Sloane & Uma', 'Reed & Uma')) };
    const items = [item('first', 'bulletin', aedt('2026-12-09', 20), b1212), item('resend', 'bulletin', aedt('2026-12-10', 8), resend)];
    const r = assemblePrefill({ items, now: aedt('2026-12-10'), matcher });
    expect(r.sources.bulletin.id).toBe('resend');
    expect(r.values['people.av']).toBe('Reed & Uma');
    // Order of the input does not matter.
    expect(assemblePrefill({ items: [...items].reverse(), now: aedt('2026-12-10'), matcher })).toEqual(r);
  });

  it('uses a pastor correction a day later and lists both', () => {
    const corrected = {
      ...pastor1,
      text: pastor1.text.map((l) => l.replace('#518 Standing on the Promises', '#286 Wonderful Words of Life')),
    };
    expect(corrected.text).not.toEqual(pastor1.text);
    const r = assemblePrefill({
      items: [item('p1', 'pastor', aedt('2026-12-08', 9), pastor1), item('p2', 'pastor', aedt('2026-12-09', 9), corrected)],
      now: aedt('2026-12-10'),
      matcher,
    });
    expect(r.sources.worship.id).toBe('p2');
    expect(r.values['hymns.closing.number']).toBe(286);
    expect(r.sources.otherWorship.map((o) => o.id)).toEqual(['p1']);
    expect(r.sources.otherWorship[0]).toHaveProperty('subject');
    expect(r.sources.otherWorship[0]).toHaveProperty('receivedAt');
  });

  it('ignores a pastor email that names the following Sabbath', () => {
    // Sample 2 names 5 Dec; with the coming Sabbath on 12 Dec it does not apply.
    const r = assemblePrefill({
      items: [item('p', 'pastor', aedt('2026-12-08', 9), pastor2), item('b', 'bulletin', aedt('2026-12-09', 20), b1212)],
      now: aedt('2026-12-10'),
      matcher,
    });
    expect(r.sources.worship).toBeNull();
    expect(r.sources.otherWorship).toEqual([]);
    expect(kinds(r)).toContain('noWorship');
    expect(Object.keys(r.values).filter((p) => p.startsWith('hymns'))).toEqual([]);
  });

  it('ignores a worship email received before last Sunday', () => {
    const r = assemblePrefill({
      items: [item('p', 'pastor', aedt('2026-12-05', 9), pastor1)],
      now: aedt('2026-12-10'),
      matcher,
    });
    expect(kinds(r)).toContain('noWorship');
  });

  it('never uses a bulletin whose THIS WEEK is two weeks ahead', () => {
    // 12-12 bulletin (THIS 12 Dec, NEXT 19 Dec) seen on Sat 28 Nov: coming Sabbath 28 Nov, no match.
    const r = assemblePrefill({
      items: [item('b', 'bulletin', aedt('2026-11-25', 20), b1212)],
      now: aedt('2026-11-26'),
      matcher,
    });
    expect(r.sources.bulletin).toBeNull();
    expect(kinds(r)).toContain('noBulletin');
    expect(r.notices.find((n) => n.kind === 'noBulletin').text).toBe('No bulletin for 28 Nov yet');
  });
});

describe('staleness and empty states', () => {
  it('warns when the newest bulletin is 10 days old, even when it was used', () => {
    const r = assemblePrefill({
      items: [item('b', 'bulletin', aedt('2026-12-01', 10), b1205)],
      now: aedt('2026-12-11', 10),
      matcher,
    });
    const stale = r.notices.find((n) => n.kind === 'stale');
    expect(stale.text).toBe('Latest bulletin arrived 10 days ago. Check forwarding.');
    expect(r.sources.bulletin.block).toBe('nextWeek');
  });

  it('is not stale at 9 days or less', () => {
    const r = assemblePrefill({
      items: [item('b', 'bulletin', aedt('2026-12-02', 10), b1205)],
      now: aedt('2026-12-11', 10),
      matcher,
    });
    expect(kinds(r)).not.toContain('stale');
  });

  it('gives only nothingSaved when there are no emails', () => {
    const r = assemblePrefill({ items: [], now: aedt('2026-12-10'), matcher });
    expect(r.notices).toEqual([{ kind: 'nothingSaved', text: 'No emails received yet. Forwarding may not be set up.' }]);
    expect(r.values).toEqual({ 'date.day': '12', 'date.month': 'December' });
    expect(r.flags).toEqual({});
    expect(r.sources).toEqual({ bulletin: null, worship: null, otherWorship: [] });
  });

  it('on Saturday 9 am the coming Sabbath is today and this week\'s emails apply', () => {
    const r = assemblePrefill({
      items: [item('b', 'bulletin', aedt('2026-12-09', 20), b1212), item('p', 'pastor', aedt('2026-12-09', 21), pastor1)],
      now: aedt('2026-12-12', 9),
      matcher,
    });
    expect(r.sabbath.iso).toBe('2026-12-12');
    expect(r.sources.bulletin.block).toBe('thisWeek');
    expect(r.sources.worship.id).toBe('p');
    expect(r.notices).toEqual([]);
  });

  it('on Sunday the next Sabbath is six days away and Sunday emails count', () => {
    const r = assemblePrefill({
      items: [item('p', 'pastor', aedt('2026-12-13', 8), pastor1)],
      now: aedt('2026-12-13', 9),
      matcher,
    });
    expect(r.sabbath.iso).toBe('2026-12-19');
    // pastor1 names 12 Dec, so it does not apply to 19 Dec.
    expect(r.sources.worship).toBeNull();
  });
});

describe('forwards and errors', () => {
  it('uses a forward that holds a bulletin as a bulletin', () => {
    const r = assemblePrefill({ items: [item('f', 'forward', aedt('2026-12-09', 20), fwdBulletin)], now: aedt('2026-12-10'), matcher });
    expect(r.sources.bulletin).toMatchObject({ id: 'f', block: 'thisWeek' });
    expect(r.values['people.pianist']).toBe('Mika');
    expect(kinds(r)).not.toContain('ignoredForward');
  });

  it('uses a forward that holds a worship email as a worship email', () => {
    const r = assemblePrefill({ items: [item('f', 'forward', aest('2026-10-15', 20), fwdPastor)], now: aest('2026-10-16'), matcher });
    expect(r.sabbath.iso).toBe('2026-10-17');
    expect(kinds(r)).not.toContain('ignoredForward');
    expect(r.sources.worship.id).toBe('f');
    expect(r.values['hymns.postOffering.number']).toBe(618);
  });

  it('notes a forward that is neither', () => {
    const neither = { ...pastor1, text: ['Hi', 'Lunch on Sunday?'], subject: 'Lunch' };
    const r = assemblePrefill({
      items: [item('f', 'forward', aedt('2026-12-09', 20), neither), item('b', 'bulletin', aedt('2026-12-09', 20), b1212)],
      now: aedt('2026-12-10'),
      matcher,
    });
    expect(r.notices).toContainEqual({ kind: 'ignoredForward', text: "A forwarded email wasn't a bulletin or worship email" });
    expect(r.values['people.av']).toBe('Sloane & Uma');
  });

  it('skips a pastor email that is not about worship, without a notice', () => {
    const r = assemblePrefill({
      items: [item('p', 'pastor', aedt('2026-12-14', 12), prayerTonight), item('b', 'bulletin', aedt('2026-12-09', 20), b1212), item('w', 'pastor', aedt('2026-12-09', 21), pastor1)],
      now: aedt('2026-12-10'),
      matcher,
    });
    expect(kinds(r)).not.toContain('unreadable');
    expect(kinds(r)).not.toContain('ignoredForward');
    expect(r.sources.worship.id).toBe('w');
    expect(r.sources.otherWorship).toEqual([]);
    expect(r.values['hymns.closing.number']).toBe(518);
    // On its own it leaves nothing but the usual "no worship email" notice.
    const alone = assemblePrefill({ items: [item('p', 'pastor', aedt('2026-12-09', 12), prayerTonight)], now: aedt('2026-12-10'), matcher });
    expect(kinds(alone)).toEqual(['noBulletin', 'noWorship']);
  });

  it('notes an unreadable email and still applies the others', () => {
    const r = assemblePrefill({
      items: [item('p', 'pastor', aedt('2026-12-09', 21), { error: 'bad mime' }), item('b', 'bulletin', aedt('2026-12-09', 20), b1212)],
      now: aedt('2026-12-10'),
      matcher,
    });
    expect(r.notices).toContainEqual({ kind: 'unreadable', text: "Couldn't read the pastor's email" });
    expect(r.values['people.av']).toBe('Sloane & Uma');
    const r2 = assemblePrefill({
      items: [item('b', 'bulletin', aedt('2026-12-09', 20), { error: 'x' }), item('f', 'forward', aedt('2026-12-09', 20), { error: 'x' }), item('p', 'pastor', aedt('2026-12-09', 21), pastor1)],
      now: aedt('2026-12-10'),
      matcher,
    });
    expect(r2.notices.filter((n) => n.kind === 'unreadable').map((n) => n.text)).toEqual(["Couldn't read the bulletin", "Couldn't read a forwarded email"]);
    expect(r2.values['hymns.closing.number']).toBe(518);
    expect(kinds(r2)).toContain('noBulletin');
  });
});

describe('children\'s story and hymn flags', () => {
  it('sample 4: declined story switches off with a story flag; hymns all to be chosen', () => {
    const r = assemblePrefill({ items: [item('p', 'pastor', aest('2026-10-07', 9), pastor4)], now: aest('2026-10-08'), matcher });
    expect(r.sabbath.iso).toBe('2026-10-10');
    expect(r.values.childrensStory).toBe(false);
    expect(r.flags.childrensStory).toHaveLength(1);
    expect(r.flags.childrensStory[0].kind).toBe('story');
    expect(Object.keys(r.values).filter((p) => p.startsWith('hymns'))).toEqual([]);
    expect(r.flags['hymns.postOffering'][0].kind).toBe('info');
  });

  it('sample 6: story not mentioned switches on with the reader\'s flag', () => {
    const r = assemblePrefill({ items: [item('p', 'pastor', aedt('2026-10-28', 9), pastor6)], now: aedt('2026-10-29'), matcher });
    expect(r.sabbath.iso).toBe('2026-10-31');
    expect(r.values.childrensStory).toBe(true);
    expect(r.flags.childrensStory).toEqual([{ kind: 'story', text: "Children's story not mentioned — check" }]);
  });

  it('sample 5: a slot to be chosen offers nothing but keeps its info flag', () => {
    const r = assemblePrefill({ items: [item('p', 'pastor', aest('2026-09-23', 9), pastor5)], now: aest('2026-09-24'), matcher });
    expect(r.sabbath.iso).toBe('2026-09-26');
    expect(r.values['hymns.postOffering.number']).toBeUndefined();
    expect(r.values['hymns.postOffering.title']).toBeUndefined();
    expect(r.flags['hymns.postOffering']).toEqual([{ kind: 'info', text: 'To be chosen by the music team' }]);
    expect(r.values['hymns.beforeSermon.number']).toBeTypeOf('number');
  });
});

describe('purity', () => {
  it('gives the same answer twice and does not change its inputs', () => {
    const items = [item('b', 'bulletin', aedt('2026-12-09', 20), b1212), item('p', 'pastor', aedt('2026-12-09', 21), pastor1)];
    const before = JSON.stringify(items);
    const a = assemblePrefill({ items, now: aedt('2026-12-10'), matcher });
    const b = assemblePrefill({ items, now: aedt('2026-12-10'), matcher });
    expect(b).toEqual(a);
    expect(JSON.stringify(items)).toBe(before);
  });
});

describe('choosing the worship email by its subject', () => {
  const withSubject = (parsed, subject, swap) => ({
    ...parsed,
    subject,
    text: swap ? parsed.text.map((l) => l.replace('#518 Standing on the Promises', '#286 Wonderful Words of Life')) : parsed.text,
  });

  it('ranks subjects: worship details, then worship, then anything else, and never a newsletter', () => {
    expect(worshipSubjectRank('Fairhaven worship details | Sabbath 12 December')).toBe(3);
    expect(worshipSubjectRank('Re: Fwd: Fairhaven Worship Details')).toBe(3);
    expect(worshipSubjectRank('FHSDA - Worship service 26th September')).toBe(2);
    expect(worshipSubjectRank('FHSDA 17th October')).toBe(1);
    expect(worshipSubjectRank('')).toBe(1);
    expect(worshipSubjectRank('Fairhaven Seventh-day Adventist Church Weekly church-family newsletter')).toBe(0);
    expect(worshipSubjectRank('Worship News Letter')).toBe(0);
  });

  it('never uses a later newsletter, even when its body reads as worship', () => {
    const newsletter = withSubject(pastor1, 'Fairhaven Seventh-day Adventist Church Weekly church-family newsletter', true);
    const r = assemblePrefill({
      items: [item('p', 'pastor', aedt('2026-12-09', 9), pastor1), item('n', 'pastor', aedt('2026-12-10', 9), newsletter)],
      now: aedt('2026-12-10', 12),
      matcher,
    });
    expect(r.sources.worship.id).toBe('p');
    expect(r.values['hymns.closing.number']).toBe(518);
    expect(r.sources.otherWorship).toEqual([]);
    expect(kinds(r)).not.toContain('unreadable');
  });

  it('a newsletter alone gives no worship email', () => {
    const newsletter = withSubject(pastor1, 'Weekly church-family newsletter');
    const r = assemblePrefill({ items: [item('n', 'pastor', aedt('2026-12-09', 9), newsletter)], now: aedt('2026-12-10'), matcher });
    expect(r.sources.worship).toBeNull();
    expect(kinds(r)).toContain('noWorship');
  });

  it('keeps the earlier "worship details" email over a later one with a weaker subject', () => {
    const later = withSubject(pastor1, 'FHSDA 12th December', true);
    const r = assemblePrefill({
      items: [item('p', 'pastor', aedt('2026-12-08', 9), pastor1), item('l', 'pastor', aedt('2026-12-09', 9), later)],
      now: aedt('2026-12-10'),
      matcher,
    });
    expect(r.sources.worship.id).toBe('p');
    expect(r.values['hymns.closing.number']).toBe(518);
    expect(r.sources.otherWorship.map((o) => o.id)).toEqual(['l']);
  });

  it('takes a later email whose subject is a closer match', () => {
    const earlier = withSubject(pastor1, 'FHSDA 12th December');
    const later = withSubject(pastor1, 'Fairhaven worship details | Sabbath 12 December', true);
    const r = assemblePrefill({
      items: [item('e', 'pastor', aedt('2026-12-08', 9), earlier), item('w', 'pastor', aedt('2026-12-09', 9), later)],
      now: aedt('2026-12-10'),
      matcher,
    });
    expect(r.sources.worship.id).toBe('w');
    expect(r.values['hymns.closing.number']).toBe(286);
  });
});
