// @vitest-environment happy-dom
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseEmail } from '../../src/prefill/mime.js';
import { createMatcher } from '../../src/prefill/hymnal.js';
import { readWorshipEmail } from '../../src/prefill/pastor.js';

const catalogue = JSON.parse(readFileSync(join(process.cwd(), 'public/hymns.json'), 'utf8'));
const matcher = createMatcher(catalogue);

const read = async (file) => readWorshipEmail(await parseEmail(readFileSync(join(process.cwd(), 'test/fixtures', file))), matcher);
// A hand-made parsed email (the shape parseEmail returns) for the edge cases.
const make = (lines, subject = '', date = '2026-12-10T00:00:00.000Z') =>
  readWorshipEmail({ from: 'x@example.org', fromName: '', subject, date, messageId: '', text: lines, isAttachmentForward: false }, matcher);

const slotNums = (r) => [r.hymns.postOffering?.number ?? null, r.hymns.beforeSermon?.number ?? null, r.hymns.closing?.number ?? null];
const INFO = { kind: 'info', text: 'To be chosen by the music team' };

describe('the six pastor emails', () => {
  it('sample 1: labelled opening / before the sermon / closing, story offered', async () => {
    const r = await read('pastor/1-2026-12-12-opening-before-closing.eml');
    expect(r.isWorship).toBe(true);
    expect(r.sabbathDate.iso).toBe('2026-12-12');
    expect(r.hymns).toEqual({
      postOffering: { number: 286, title: 'Wonderful Words of Life' },
      beforeSermon: { number: 590, title: 'Trust and Obey' },
      closing: { number: 518, title: 'Standing on the Promises' },
    });
    expect(r.childrensStory).toBe(true);
    expect(r.flags).toEqual({});
    expect(r.sourceLines).toContain('Opening: #286 Wonderful Words of Life');
    expect(r.sourceLines.join('\n')).not.toMatch(/PASTOR|disclaimer/);
  });

  it("sample 2: the guest's list below a forwarded header; KIDS STORY", async () => {
    const r = await read('pastor/2-2026-12-05-guest-forwarded-list.eml');
    expect(r.isWorship).toBe(true);
    expect(slotNums(r)).toEqual([204, 305, 632]);
    expect(r.hymns.postOffering.title).toBe('Come, Thou Long Expected Jesus');
    expect(r.childrensStory).toBe(true);
    expect(r.flags).toEqual({});
    expect(r.sabbathDate.iso).toBe('2026-12-05');
  });

  it('sample 3: a Hymns: list, story offered', async () => {
    const r = await read('pastor/3-2026-10-17-hymns-list.eml');
    expect(r.isWorship).toBe(true);
    expect(slotNums(r)).toEqual([618, 538, 573]);
    expect(r.hymns.closing.title).toBe('I’ll Go Where You Want Me to Go');
    expect(r.childrensStory).toBe(true);
    expect(r.flags).toEqual({});
    expect(r.sabbathDate.iso).toBe('2026-10-17');
  });

  it('sample 4: the music team chooses all three, no children\'s story', async () => {
    const r = await read('pastor/4-2026-10-10-music-team-chooses-no-story.eml');
    expect(r.isWorship).toBe(true);
    expect(r.hymns).toEqual({ postOffering: null, beforeSermon: null, closing: null });
    expect(r.flags['hymns.postOffering']).toEqual([INFO]);
    expect(r.flags['hymns.beforeSermon']).toEqual([INFO]);
    expect(r.flags['hymns.closing']).toEqual([INFO]);
    expect(r.flags.hymns).toBeUndefined();
    expect(r.childrensStory).toBe(false);
    expect(r.flags.childrensStory).toHaveLength(1);
    expect(r.flags.childrensStory[0].kind).toBe('story');
    expect(r.flags.childrensStory[0].text).toMatch(/no children's story/i);
    expect(r.sabbathDate.iso).toBe('2026-10-10');
  });

  it('sample 5: hymn 1 to be chosen never shifts hymns 2 and 3', async () => {
    const r = await read('pastor/5-2026-09-26-hymn1-to-be-chosen.eml');
    expect(r.isWorship).toBe(true);
    expect(r.hymns.postOffering).toBeNull();
    expect(r.flags['hymns.postOffering']).toEqual([INFO]);
    expect(r.hymns.beforeSermon).toEqual({ number: 294, title: 'Power in the Blood' });
    expect(r.hymns.closing).toEqual({ number: 612, title: 'Onward, Christian Soldiers!' });
    expect(r.flags['hymns.beforeSermon']).toBeUndefined();
    expect(r.flags['hymns.closing']).toBeUndefined();
    expect(r.flags.hymns).toBeUndefined();
    expect(r.childrensStory).toBe(true);
    expect(r.flags.childrensStory).toBeUndefined();
    expect(r.sabbathDate.iso).toBe('2026-09-26');
  });

  it('sample 6: member titles only, quoted, one not in the hymnal, story not mentioned', async () => {
    const r = await read('pastor/6-2026-10-31-member-forwarded-titles-only.eml');
    expect(r.isWorship).toBe(true);
    expect(r.hymns.postOffering).toEqual({ number: 181, title: 'Does Jesus Care?' });
    expect(r.hymns.beforeSermon).toEqual({ number: 612, title: 'Onward, Christian Soldiers!' });
    expect(r.hymns.closing.number).toBeNull();
    expect(r.hymns.closing.title).toBe("Seven C's of History");
    expect(r.flags['hymns.postOffering']).toBeUndefined();
    expect(r.flags['hymns.beforeSermon']).toBeUndefined();
    expect(r.flags['hymns.closing']).toEqual([{ kind: 'uncertain', text: 'Not in the hymnal — check' }]);
    expect(r.childrensStory).toBeNull();
    expect(r.flags.childrensStory).toEqual([{ kind: 'story', text: "Children's story not mentioned — check" }]);
    // The sent date of the forwarded message is not the Sabbath.
    expect(r.sabbathDate).toBeNull();
  });
});

describe('forwarded fixtures', () => {
  it('reads the owner\'s inline forward of the pastor email', async () => {
    const r = await read('forwarded/owner-inline-forward-of-pastor.eml');
    expect(r.isWorship).toBe(true);
    expect(slotNums(r)).toEqual([286, 590, 518]);
    expect(r.childrensStory).toBe(true);
    expect(r.flags).toEqual({});
    expect(r.sabbathDate.iso).toBe('2026-12-12');
  });
  it('reads the owner\'s attachment forward of the pastor email', async () => {
    const r = await read('forwarded/owner-attachment-forward-of-pastor.eml');
    expect(r.isWorship).toBe(true);
    expect(slotNums(r)).toEqual([618, 538, 573]);
    expect(r.childrensStory).toBe(true);
  });
});

describe('not worship emails', () => {
  it.each(['pastor/negative-prayer-meeting.eml', 'pastor/negative-prayer-meeting-tonight.eml', 'pastor/negative-business-meeting.eml'])('%s', async (f) => {
    const r = await read(f);
    expect(r.isWorship).toBe(false);
    expect(r.hymns).toEqual({ postOffering: null, beforeSermon: null, closing: null });
    expect(r.flags).toEqual({});
    expect(r.childrensStory).toBeNull();
  });
  it('a lone "Hymn practice Wednesday" does not qualify', () => {
    expect(make(['Hymn practice Wednesday at 7pm.']).isWorship).toBe(false);
  });
});

describe('hymn line shapes', () => {
  it('reads #N, N, N – Title., Title N, Hymn N - Title N and quoted titles, with bullets', () => {
    const r = make(['Hymns:', '* #286 Wonderful Words of Life', '  * 590 Trust and Obey', '518 – Standing on the Promises.']);
    expect(slotNums(r)).toEqual([286, 590, 518]);
    const r2 = make(['Hymns:', 'Wonderful Words of Life 286', 'Trust and Obey 590', 'Standing on the Promises 518']);
    expect(slotNums(r2)).toEqual([286, 590, 518]);
  });
  it('an unlabelled list fills the slots in order', () => {
    const r = make(['Please use these:', '#590 Trust and Obey', '#286 Wonderful Words of Life', '#518 Standing on the Promises']);
    expect(r.isWorship).toBe(true);
    expect(slotNums(r)).toEqual([590, 286, 518]);
  });
  it('Sermon, KIDS STORY, Main prayer and Benediction lines are not hymns', () => {
    const r = make(['Sermon: 12 Angry Men', 'KIDS STORY: Ants', 'Main prayer', 'Benediction', 'Hymns:', '286 Wonderful Words of Life']);
    expect(r.hymns.postOffering.number).toBe(286);
    expect(r.hymns.beforeSermon).toBeNull();
  });
  it('flags fewer than three hymns on the summary path', () => {
    const r = make(['Hymns:', '286 Wonderful Words of Life', '590 Trust and Obey']);
    expect(r.flags.hymns).toEqual([{ kind: 'uncertain', text: 'Found 2 hymns — check' }]);
    expect(r.hymns.closing).toBeNull();
  });
  it('flags more than three hymns and fills the first three', () => {
    const r = make(['Hymns:', '286 A', '590 B', '518 C', '294 D']);
    expect(r.flags.hymns).toEqual([{ kind: 'uncertain', text: 'Found 4 hymns — check' }]);
    expect(slotNums(r)).toEqual([286, 590, 518]);
  });
});

describe('hymnal resolution inside the reader', () => {
  it('flags a number whose title disagrees', () => {
    const r = make(['Opening: #590 Onward Christian Soldiers', 'Before the sermon: #286', 'Closing: #518']);
    expect(r.hymns.postOffering).toEqual({ number: 590, title: 'Trust and Obey' });
    expect(r.flags['hymns.postOffering'][0].text).toBe('Email says "Onward Christian Soldiers" but #590 is "Trust and Obey" — check');
  });
  it('keeps text and flags a number outside the book', () => {
    const r = make(['Hymns:', 'Hymn 1016', '286 Wonderful Words of Life', '590 Trust and Obey']);
    expect(r.hymns.postOffering.number).toBeNull();
    expect(r.hymns.postOffering.title).toBe('Hymn 1016');
    expect(r.flags['hymns.postOffering']).toHaveLength(1);
  });
  it('flags a title used twice', () => {
    const r = make(['Hymn 1 - Just As I Am', 'Hymn 2 - #286', 'Hymn 3 - #518']);
    expect(r.hymns.postOffering.number).toBe(313);
    expect(r.flags['hymns.postOffering'][0].text).toBe('Two hymns share this title (#313, #314) — check');
  });
  it('flags a close misspelling as a best guess', () => {
    const r = make(['Hymn 1 - Standing on the Promise', 'Hymn 2 - #286', 'Hymn 3 - #590']);
    expect(r.hymns.postOffering.number).toBe(518);
    expect(r.flags['hymns.postOffering'][0].text).toBe('Best guess for "Standing on the Promise" — check');
  });
});

describe('Sabbath date', () => {
  it('reports a different Sabbath for the assembler to decide', () => {
    const r = make(['Sabbath 19 December', 'Hymns:', '286 Wonderful Words of Life'], 'Worship', '2026-12-08T00:00:00.000Z');
    expect(r.sabbathDate.iso).toBe('2026-12-19');
  });
  it('is null when no date is mentioned', () => {
    expect(make(['Hymns:', '286 Wonderful Words of Life']).sabbathDate).toBeNull();
  });
});

describe("children's story", () => {
  it.each([
    [['Happy to tell a children\'s story.'], true],
    [['Children\'s story: The Lost Sheep'], true],
    [['Kids story: none'], false],
    [['Kids story: No, thank you'], false],
    [['Children\'s story:', 'NO, unless someone is willing'], false],
    [['Children\'s story:', 'What are you afraid of?'], true],
  ])('%j -> %s', (lines, expected) => {
    expect(make(['Hymns:', '286 Wonderful Words of Life', ...lines]).childrensStory).toBe(expected);
  });
  it('flags a declined story and an unmentioned one', () => {
    const no = make(['Hymns:', '286 Wonderful Words of Life', 'Kids story: none']);
    expect(no.flags.childrensStory).toEqual([{ kind: 'story', text: "Email says no children's story" }]);
    const none = make(['Hymns:', '286 Wonderful Words of Life']);
    expect(none.childrensStory).toBeNull();
    expect(none.flags.childrensStory).toEqual([{ kind: 'story', text: "Children's story not mentioned — check" }]);
  });
  it('a story line alone makes it a worship email', () => {
    expect(make(['Happy to do a children\'s story this week.']).isWorship).toBe(true);
  });
});

describe('cleaning', () => {
  it('ignores hymns quoted below "On … wrote:" and in ">" lines', () => {
    const r = make([
      'Hymns:', '286 Wonderful Words of Life', '590 Trust and Obey', '518 Standing on the Promises',
      'On Thu, 3 Dec 2026 at 10:00 Someone <a@example.org> wrote:',
      '294 Power in the Blood', '612 Onward Christian Soldiers',
    ]);
    expect(slotNums(r)).toEqual([286, 590, 518]);
    expect(r.flags.hymns).toBeUndefined();
    const q = make(['Hymns:', '286 Wonderful Words of Life', '> 590 Trust and Obey', '> 518 Standing on the Promises']);
    expect(slotNums(q)).toEqual([286, null, null]);
  });
  it('drops the signature and disclaimer but reads below a forwarded header', () => {
    const r = make([
      'Hi team,', 'Blessings,', 'Pastor Name', '0400 000 000',
      '286 Wonderful Words of Life',
      '________________________________',
      'From: a@example.org', 'Sent: Wednesday, 2 December 2026 1:00 PM', 'To: b@example.org', 'Subject: Hymns',
      'CAUTION: External email',
      'Hymns:', '590 Trust and Obey', '518 Standing on the Promises', '294 Power in the Blood',
    ]);
    expect(slotNums(r)).toEqual([590, 518, 294]);
  });
});

// The real emails are git-ignored. When present, they must give the same hymn
// numbers, slots and story outcomes as their anonymised twins.
const PRIVATE = join(process.cwd(), 'test/fixtures-private/source/pastor');
const TWINS = {
  '1-2026-12-12-opening-before-closing': { slots: [286, 590, 518], story: true },
  '2-2026-12-05-guest-forwarded-list': { slots: [204, 305, 632], story: true },
  '3-2026-10-17-hymns-list': { slots: [618, 538, 573], story: true },
  '4-2026-10-10-music-team-chooses-no-story': { slots: [null, null, null], story: false },
  '5-2026-09-26-hymn1-to-be-chosen': { slots: [null, 294, 612], story: true },
  '6-2026-10-31-member-forwarded-titles-only': { slots: [181, 612, null], story: null },
};
describe.skipIf(!existsSync(PRIVATE))('readWorshipEmail: private real emails', () => {
  for (const [name, want] of Object.entries(TWINS)) {
    it(`${name} matches its anonymised twin`, async () => {
      const file = readdirSync(PRIVATE).find((f) => f.startsWith(name));
      expect(file).toBeTruthy();
      const parsed = await parseEmail(readFileSync(join(PRIVATE, file)));
      const r = readWorshipEmail(parsed, matcher);
      expect(r.isWorship).toBe(true);
      expect(slotNums(r)).toEqual(want.slots);
      expect(r.childrensStory).toBe(want.story);
      const twin = await read(`pastor/${name}.eml`);
      expect(r.sabbathDate?.iso ?? null).toBe(twin.sabbathDate?.iso ?? null);
      expect(Object.keys(r.flags).sort()).toEqual(Object.keys(twin.flags).sort());
    });
  }
});

describe('a backup hymn and the "before the pastoral prayer" label', () => {
  const lines = [
    'Hi team,',
    'Thanks for helping with the service tomorrow, 12 December. I am happy to take the children s story.',
    'Opening: #499 What a Friend We Have in Jesus',
    'Before the pastoral prayer: #478 Sweet Hour of Prayer',
    'Closing: #284 For You I Am Praying',
    'If #284 isn t familiar enough for the congregation to sing confidently, please use',
    '#545 Saviour, Like a Shepherd Lead Us instead, including verse 2.',
    'Blessings,',
  ];

  it('puts the labelled middle hymn before the sermon and keeps the backup out of the slots', () => {
    const r = make(lines, 'Fairhaven worship details | Sabbath 12 December');
    expect(slotNums(r)).toEqual([499, 478, 284]);
    expect(r.flags.hymns).toBeUndefined();
  });

  it('flags the hymn the backup would replace', () => {
    const r = make(lines, 'Fairhaven worship details | Sabbath 12 December');
    const closing = r.flags['hymns.closing'] ?? [];
    expect(closing.some((f) => f.kind === 'uncertain' && /#545/.test(f.text) && /backup/.test(f.text))).toBe(true);
    expect(r.flags['hymns.beforeSermon']).toBeUndefined();
  });

  it('flags the whole list when the backup names no hymn it replaces', () => {
    const r = make(['Opening: #499', 'Middle hymn: #478', 'Closing: #284', 'Thanks so much.', 'Or #545 instead if you prefer.']);
    expect(slotNums(r)).toEqual([499, 478, 284]);
    expect((r.flags.hymns ?? []).some((f) => /#545/.test(f.text))).toBe(true);
  });

  it('a backup straight after a hymn flags that hymn', () => {
    const r = make(['Opening: #499', 'Middle hymn: #478', 'Closing: #284', 'Or #545 instead if you prefer.']);
    expect(slotNums(r)).toEqual([499, 478, 284]);
    expect((r.flags['hymns.closing'] ?? []).some((f) => /#545/.test(f.text))).toBe(true);
  });
});
