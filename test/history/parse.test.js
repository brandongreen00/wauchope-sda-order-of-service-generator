import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMatcher } from '../../src/prefill/hymnal.js';
import { parseService, readSongText, stripKey, fileNameDate, headerDate } from '../../scripts/hymn-history/parse.js';

// Every sheet here is invented: the names are made up, the songs are public
// hymnal titles (public/hymns.json) or well-known choruses.

const catalogue = JSON.parse(readFileSync(join(process.cwd(), 'public/hymns.json'), 'utf8'));
const matcher = createMatcher(catalogue);

const parse = (lines, opts = {}) =>
  parseService(lines, { fileName: 'Order of Service .pdf', emailDate: '2026-09-24T21:00:00Z', matcher, ...opts });
const rows = (r) => r.songs.map((s) => [s.slot, s.number, s.title]);
const kinds = (r, kind) => r.problems.filter((p) => p.kind === kind);

// The app's own layout (src/pdf/OrderOfServicePDF.jsx), as the extractor reads it.
const APP_SHEET = [
  'Order of Service for 26 September',
  'AV: Quentin Marlowe',
  'Pianist: Ottoline Brack',
  'Song Team: Wendell & Fern Tasker',
  'Welcome/Mission Spotlight/Offering/Prayer',
  'Divide for classes:',
  'Front of the Church Lesson: Barnaby Quill',
  'Back of the Church Lesson: Henrietta Voss',
  'Seeker’s Lesson in the Hall: Ignatius Pell',
  '3 Angels Class: Rosalind Thorne',
  'Praise & Worship:',
  '92 – This is My Father’s World – C → D',
  '520 – He Hideth My Soul – C',
  'Kids Song – I’m in The Lord’s Army – C',
  'Welcome & Announcements',
  'Invocational: 478 – Sweet Hour of Prayer – A',
  'Prayer',
  'Hymn: 618 – Stand Up! Stand Up for Jesus! – G',
  'Main offering',
  'Children’s Story',
  'Hymn: 294 – Power in the Blood – G',
  'Sermon',
  'Hymn: 612 – Onward, Christian Soldiers! – D',
  'Benediction',
];

describe('the app layout', () => {
  it('reads every slot in order, without keys', () => {
    const r = parse(APP_SHEET);
    expect(r.date).toBe('2026-09-26');
    expect(rows(r)).toEqual([
      ['pw', 92, 'This is My Father’s World'],
      ['pw', 520, 'He Hideth My Soul'],
      ['kids', null, 'I’m in The Lord’s Army'],
      ['invocational', 478, 'Sweet Hour of Prayer'],
      ['postOffering', 618, 'Stand Up! Stand Up for Jesus!'],
      ['beforeSermon', 294, 'Power in the Blood'],
      ['closing', 612, 'Onward, Christian Soldiers!'],
    ]);
    expect(r.problems).toEqual([]);
    expect(JSON.stringify(r.songs)).not.toMatch(/→| – [A-G]\b/);
  });

  it('puts three Hymn lines in order when there is no Sermon line', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Praise & Worship:',
      '92 – This is My Father’s World – C → D',
      'Kids Song – I’m in The Lord’s Army – C',
      'Invocational: 478 – Sweet Hour of Prayer – A',
      'Hymn: 618 – Stand Up! Stand Up for Jesus! – G',
      'Hymn: 294 – Power in the Blood – G',
      'Hymn: 612 – Onward, Christian Soldiers! – D',
    ]);
    expect(r.songs.map((s) => s.slot)).toEqual(['pw', 'kids', 'invocational', 'postOffering', 'beforeSermon', 'closing']);
  });
});

describe("the other preparer's layout", () => {
  const SHEET = [
    'Order of Service for Sep 19',
    'AV: Quentin Marlowe',
    'Welcome',
    'Praise & Worship:',
    'Welcome/Mission Spotlight/Offering/Prayer',
    'Divide for classes:',
    'Front of the Church Lesson: Barnaby Quill',
    'Young Adults: Cosmo Pettibone',
    'Praise & Worship:',
    '163 At the Cross - C',
    '216 When the Roll is Called Up Yonder - Bb',
    '190 Jesus Loves Me - C',
    'Welcome & Announcements',
    'Invocational: 661 Holy Holy Holy -Eb',
    'Prayer',
    'Hymn: 515 The Lord is My Light - F',
    'Offering',
    'Children’s Story',
    'Hymn: 511 I Know Whom I Have Believed - C',
    'Sermon',
    'Hymn: 518 Standing on the Promises - C',
    'Benediction',
  ];

  it('dates the sheet from the header and the email, and records every Praise & Worship line as pw', () => {
    const r = parse(SHEET, { fileName: 'Order of Service .pdf', emailDate: '2026-09-17T21:43:48Z' });
    expect(r.date).toBe('2026-09-19');
    expect(r.fileDate).toBeNull();
    expect(rows(r)).toEqual([
      ['pw', 163, 'At the Cross'],
      ['pw', 216, 'When the Roll Is Called Up Yonder'],
      ['pw', 190, 'Jesus Loves Me'], // no Kids Song label: not guessed (choice 29)
      ['invocational', 661, 'Holy, Holy, Holy'],
      ['postOffering', 515, 'The Lord Is My Light'],
      ['beforeSermon', 511, 'I Know Whom I Have Believed'],
      ['closing', 518, 'Standing on the Promises'],
    ]);
    expect(r.problems).toEqual([]);
  });
});

describe('the 2024 variant', () => {
  it('keeps both Praise & Worship blocks in order and drops a number from another songbook', () => {
    const r = parse(
      [
        'Order of Service for January 20',
        'AV: Quentin Marlowe',
        'Welcome',
        'Praise & Worship:',
        '343 - I Will Sing of My Redeemer',
        '526 - Because He Lives',
        'Welcome/Mission Spotlight/Offering/Prayer',
        'Divide for classes:',
        '3 Angels Class: Rosalind Thorne',
        'Praise & Worship:',
        '109: Marvellous Grace',
        '294: Power in The Blood',
        'Welcome & Announcements',
        'Invocational Hymn - 1024 Holy Holy',
        'Prayer',
        'Main offering (DON’T PRAY)',
        'Hymn: 311 I Would Be Like Jesus',
        'Children’s Story',
        'Hymn: 590 Trust and Obey',
        'Sermon',
        'Hymn: 290 Turn Your Eyes Upon Jesus',
      ],
      { emailDate: '2024-01-19T10:05:49Z' },
    );
    expect(r.date).toBe('2024-01-20');
    expect(rows(r)).toEqual([
      ['pw', 343, 'I Will Sing of My Redeemer'],
      ['pw', 526, 'Because He Lives'],
      ['pw', 109, 'Marvelous Grace'],
      ['pw', 294, 'Power in the Blood'],
      ['invocational', null, 'Holy Holy'],
      ['postOffering', 311, 'I Would Be Like Jesus'],
      ['beforeSermon', 590, 'Trust and Obey'],
      ['closing', 290, 'Turn Your Eyes Upon Jesus'],
    ]);
    expect(kinds(r, 'out-of-hymnal')).toEqual([expect.objectContaining({ number: 1024, title: 'Holy Holy' })]);
    expect(kinds(r, 'disagree')).toEqual([]);
  });

  it('reads dashes before numbers, numbered hymn labels and keys in brackets', () => {
    const r = parse([
      'Order of Service for April 06',
      'Praise & Worship:',
      '- 184 - Jesus paid it all',
      '-',
      '001 - Praise to the Lord - F',
      '1002 - As the Deer',
      'KIDS SONG - Jesus Loves Me (C)',
      'Welcome & Announcements',
      'Hymn 1: 216 - When the Roll is called up yonder',
      'Children’s Story',
      'Hymn 2: 428 Sweet by and by',
      'Sermon',
      'Hymn: - 184 - Jesus Paid it All (Bb)',
    ]);
    expect(rows(r)).toEqual([
      ['pw', 184, 'Jesus Paid It All'],
      ['pw', 1, 'Praise to the Lord'],
      ['pw', null, 'As the Deer'],
      ['kids', null, 'Jesus Loves Me'],
      ['postOffering', 216, 'When the Roll Is Called Up Yonder'],
      ['beforeSermon', 428, 'Sweet By and By'],
      ['closing', 184, 'Jesus Paid It All'],
    ]);
  });
});

describe('dates', () => {
  it('picks the year nearest the email', () => {
    expect(parse(['Order of Service for Jan 6'], { emailDate: '2024-01-04T09:00:00Z' }).date).toBe('2024-01-06');
    expect(parse(['Order of Service for Dec 28'], { emailDate: '2025-01-02T09:00:00Z' }).date).toBe('2024-12-28');
  });

  it('reads header forms seen on the sheets', () => {
    const at = '2025-05-16T11:00:00Z';
    expect(headerDate('Order of Service for May 17, 2025', at)).toBe('2025-05-17');
    expect(headerDate('Order of Service for February 15th', at)).toBe('2025-02-15');
    expect(headerDate('Order of Service for 1 November', '2025-10-31T20:00:00Z')).toBe('2025-11-01');
    expect(headerDate('Order of Service for Sept 14', '2024-09-13T20:00:00Z')).toBe('2024-09-14');
  });

  it('reads the date in a file name', () => {
    const at = '2024-07-26T11:00:00Z';
    expect(fileNameDate('Order of Service - 26 September 2026.pdf', at)).toBe('2026-09-26');
    expect(fileNameDate('Order of Service - 06-04-2024.pdf', at)).toBe('2024-04-06');
    expect(fileNameDate('Order of Service 26:7.pdf', at)).toBe('2024-07-26');
    expect(fileNameDate('order_of_service_12_apr_25.pdf', at)).toBe('2025-04-12');
    expect(fileNameDate('Order of Service - Communion - 8 Nov 2025.pdf', at)).toBe('2025-11-08');
    expect(fileNameDate('Order of Service .pdf', at)).toBeNull();
  });

  it('trusts the header over a file name with the wrong year, and says so', () => {
    const r = parse(['Order of Service for January 11', 'Praise & Worship:', '108 - Amazing Grace'], {
      fileName: 'Order of Service 11 Jan 2024.pdf',
      emailDate: '2025-01-10T21:00:00Z',
    });
    expect(r.date).toBe('2025-01-11');
    expect(kinds(r, 'file-date')).toEqual([expect.objectContaining({ fileDate: '2024-01-11', headerDate: '2025-01-11' })]);
  });

  it('has no date when the header has none', () => {
    const r = parse(['Praise & Worship:', '108 - Amazing Grace']);
    expect(r.date).toBeNull();
    expect(kinds(r, 'no-date')).toHaveLength(1);
  });
});

describe('keys and titles', () => {
  it('removes a trailing key but keeps a title that ends like one', () => {
    const r = parse(['Order of Service for 26 September', 'Praise & Worship:', '618 – Stand Up! Stand Up for Jesus! – G']);
    expect(rows(r)).toEqual([['pw', 618, 'Stand Up! Stand Up for Jesus!']]);
  });

  it('keeps a title with an inner hyphen whole', () => {
    expect(readSongText('23 – Now the Joyful Bells A-Ringing – D')).toMatchObject({ number: 23, title: 'Now the Joyful Bells A-Ringing' });
    expect(readSongText('You Will See Your Lord A-Coming - C')).toMatchObject({ number: null, title: 'You Will See Your Lord A-Coming' });
  });

  it('strips the key forms seen on the sheets', () => {
    expect(stripKey('Day by Day - C to D')).toBe('Day by Day');
    expect(stripKey('It Is Well - G → A')).toBe('It Is Well');
    expect(stripKey('Holy Holy Holy -Eb')).toBe('Holy Holy Holy');
    expect(stripKey('Seeking the Lost F')).toBe('Seeking the Lost');
    expect(stripKey('Give Me Oil (D)')).toBe('Give Me Oil');
    expect(stripKey('If I Were A ButterflyC')).toBe('If I Were A Butterfly');
    expect(stripKey('I Am A C')).toBe('I Am A C'); // a chorus title, not a key
    expect(stripKey('I Am A C - G')).toBe('I Am A C');
  });

  it('reads verses, notes and a number written after the title', () => {
    expect(readSongText('336 There is a Fountain (vs1,2,4) - F')).toMatchObject({ number: 336, title: 'There is a Fountain' });
    expect(readSongText('290 - Turn Your Eyes Upon Jesus (290) v1 ONLY')).toMatchObject({ number: 290, title: 'Turn Your Eyes Upon Jesus' });
    expect(readSongText('I Have Decided to Follow Jesus - 1061 – F')).toMatchObject({ number: 1061, title: 'I Have Decided to Follow Jesus' });
    expect(readSongText('Faith is the Victory - (C)')).toMatchObject({ number: null, title: 'Faith is the Victory' });
    expect(readSongText('____ - The BIBLE')).toMatchObject({ number: null, title: 'The BIBLE' });
  });
});

describe('number and title', () => {
  it('leaves the song out when number and title disagree, and lists it', () => {
    const r = parse(['Order of Service for 26 September', 'Praise & Worship:', '92 – Amazing Grace', '100 – Great Is Thy Faithfulness']);
    expect(rows(r)).toEqual([['pw', 100, 'Great Is Thy Faithfulness']]);
    expect(kinds(r, 'disagree')).toEqual([expect.objectContaining({ number: 92, given: 'Amazing Grace', hymnal: 'This is My Father’s World' })]);
  });

  it('accepts a hymn named by its first line (671)', () => {
    const r = parse(['Order of Service for 26 September', 'Welcome & Announcements', 'Invocational: 671 - Now Dear Lord as we Pray (Bb)']);
    expect(kinds(r, 'disagree')).toEqual([]);
    expect(rows(r).map((x) => x[1])).toEqual([671]);
  });

  it('does not call a shortened or differently spelt title a disagreement', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Praise & Worship:',
      '499 What A Friend - D',
      '428 - In The Sweet By and By - D',
      '545 Saviour Like a Shepherd Lead Us - A',
      '109: Marvellous Grace',
    ]);
    expect(r.songs.map((s) => s.number)).toEqual([499, 428, 545, 109]);
    expect(kinds(r, 'disagree')).toEqual([]);
  });

  it('fills the title from the hymnal for a bare number', () => {
    const r = parse(['Order of Service for 26 September', 'Praise & Worship:', '108']);
    expect(rows(r)).toEqual([['pw', 108, 'Amazing Grace']]);
  });
});

describe('kids song', () => {
  it('reads the label spellings seen on the sheets', () => {
    const labels = [
      'KIDS SONG - Jesus Loves Me',
      'Kids Song – Jesus Loves Me – C',
      'Kids song: Jesus Loves Me',
      'Kid’s Song - Jesus Loves Me',
      'Children’s Song - Jesus Loves Me',
      'Kids Song (if there are any) – Jesus Loves Me',
      '____ - Jesus Loves Me (Children’s Song)',
    ];
    for (const label of labels) {
      const r = parse(['Order of Service for 26 September', 'Praise & Worship:', label]);
      expect(rows(r), label).toEqual([['kids', null, 'Jesus Loves Me']]);
    }
  });

  it('keeps a hymnal number on the kids song', () => {
    const r = parse(['Order of Service for 26 September', 'Praise & Worship:', 'KIDS SONG – 190 - Jesus Loves Me (A)']);
    expect(rows(r)).toEqual([['kids', 190, 'Jesus Loves Me']]);
  });

  it('takes the next line after a bare Kids Song label, and nothing for a placeholder', () => {
    expect(rows(parse(['Order of Service for 26 September', 'Praise & Worship:', 'Kids Song', 'Read Your Bible - D']))).toEqual([
      ['kids', null, 'Read Your Bible'],
    ]);
    const r = parse([
      'Order of Service for 26 September',
      'Praise & Worship:',
      'Favourites',
      'Kids Song',
      '<no kids song this week>',
      'Welcome & Announcements',
    ]);
    expect(r.songs).toEqual([]);
    expect(kinds(r, 'unreadable')).toEqual([]);
  });
});

describe('the hymn part', () => {
  it('uses the Sermon line to place the hymns, and puts every hymn after it as closing', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Welcome & Announcements',
      'Hymn: 12 - Joyful Joyful',
      'Hymn: 341 - To God Be The Glory',
      'Sermon',
      'ITEM: "A Song Performed"',
      'Hymn: 271 - Break Thou the Bread of Life',
      'Hymn: 301 - Nearer Still Nearer',
    ]);
    expect(rows(r)).toEqual([
      ['postOffering', 12, 'Joyful, Joyful, We Adore Thee'],
      ['beforeSermon', 341, 'To God Be the Glory'],
      ['closing', 271, 'Break Thou the Bread of Life'],
      ['closing', 301, 'Nearer, Still Nearer'],
    ]);
  });

  it('leaves the before-sermon slot empty when only one hymn comes before the sermon', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Welcome & Announcements',
      'Invocational - Holy Holy Holy',
      'Hymn - 647 Mine Eyes Have Seen the Glory - G',
      'Children’s Story',
      'Sermon – Pr Alaric Venn',
      'Hymn – 554 O Let Me Walk - G',
      'Benediction – Alaric',
    ]);
    expect(rows(r)).toEqual([
      ['invocational', null, 'Holy Holy Holy'],
      ['postOffering', 647, 'Mine Eyes Have Seen the Glory'],
      ['closing', 554, 'O Let Me Walk With Thee'],
    ]);
  });

  it('reads communion and offering songs, and numbered carols after the sermon', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Welcome & Announcements',
      'Hymn: 287 Softly & Tenderly Eb',
      'Offering 286 Wonderful Words (F)',
      'Main offering "Day by Day" - Recording',
      'Hymn: 312 Near the Cross',
      'Sermon',
      'Footwashing',
      'Bread: 159 Old Rugged Cross',
      'Prayer on Cup - Distribution Hymn - 301 Nearer Still Nearer - G',
      'Cup Collection Hymn - 524 Tis So Sweet - E',
      '143 Silent Night',
    ]);
    // No "Invocational" label and the first hymn comes before the offering,
    // so it is the invocational; the offering song and the hymn after it are
    // both in the post-offering part.
    expect(rows(r)).toEqual([
      ['invocational', 287, 'Softly and Tenderly'],
      ['postOffering', 286, 'Wonderful Words of Life'],
      ['postOffering', 312, 'Near the Cross'],
      ['closing', 159, 'The Old Rugged Cross'],
      ['closing', 301, 'Nearer, Still Nearer'],
      ['closing', 524, '‘Tis So Sweet To Trust in Jesus'],
      ['closing', 143, 'Silent Night, Holy Night'],
    ]);
  });

  it('reads an unlabelled hymn before the first prayer as the invocational', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Welcome & Announcements – Ottoline Brack',
      'Hymn: 12 - Joyful Joyful',
      'Prayer – Quentin Marlowe',
      'Hymn: 341 - To God Be The Glory',
      'Children’s Story',
      'Hymn: 312 Near the Cross',
      'Sermon',
      'Hymn: 301 - Nearer Still Nearer',
    ]);
    expect(rows(r)).toEqual([
      ['invocational', 12, 'Joyful, Joyful, We Adore Thee'],
      ['postOffering', 341, 'To God Be the Glory'],
      ['beforeSermon', 312, 'Near the Cross'],
      ['closing', 301, 'Nearer, Still Nearer'],
    ]);
  });

  it('reads an unlabelled hymn before the first offering line as the invocational', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Welcome & Announcements',
      'Hymn - 499 What A Friend',
      'Offering – Missions',
      'Hymn - 341 To God Be The Glory',
      'Sermon – Pr Alaric Venn',
      'Hymn – 554 O Let Me Walk - G',
    ]);
    expect(rows(r)).toEqual([
      ['invocational', 499, 'What a Friend We Have in Jesus'],
      ['postOffering', 341, 'To God Be the Glory'],
      ['closing', 554, 'O Let Me Walk With Thee'],
    ]);
  });

  it('keeps the hymn order when the sheet labels its invocational', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Welcome & Announcements',
      'Invocational - Holy Holy Holy',
      'Hymn: 12 - Joyful Joyful',
      'Prayer',
      'Hymn: 341 - To God Be The Glory',
      'Sermon',
      'Hymn: 301 - Nearer Still Nearer',
    ]);
    expect(rows(r)).toEqual([
      ['invocational', null, 'Holy Holy Holy'],
      ['postOffering', 12, 'Joyful, Joyful, We Adore Thee'],
      ['beforeSermon', 341, 'To God Be the Glory'],
      ['closing', 301, 'Nearer, Still Nearer'],
    ]);
  });

  it('keeps the hymn order when the sheet has no prayer or offering line', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Welcome & Announcements',
      'Hymn: 12 - Joyful Joyful',
      'Hymn: 341 - To God Be The Glory',
      'Children’s Story',
      'Sermon',
      'Hymn: 301 - Nearer Still Nearer',
    ]);
    expect(rows(r)).toEqual([
      ['postOffering', 12, 'Joyful, Joyful, We Adore Thee'],
      ['beforeSermon', 341, 'To God Be the Glory'],
      ['closing', 301, 'Nearer, Still Nearer'],
    ]);
  });

  it('does not treat a hymn before a prayer that comes only after the sermon as the invocational', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Welcome & Announcements',
      'Hymn: 12 - Joyful Joyful',
      'Sermon',
      'Prayer',
      'Hymn: 301 - Nearer Still Nearer',
    ]);
    expect(rows(r)).toEqual([
      ['postOffering', 12, 'Joyful, Joyful, We Adore Thee'],
      ['closing', 301, 'Nearer, Still Nearer'],
    ]);
  });

  it('stores no song for a special item or an empty spot', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Welcome & Announcements',
      'NO Invocational Hymn as Communion Service',
      'Hymn: 499 - What A Friend',
      'Offering: ITEM - Cordelia Brisk Missions',
      'Hymn - Item (Cordelia)',
      'Sermon',
      'Hymn: NO 3RD HYMN',
    ]);
    expect(rows(r)).toEqual([['postOffering', 499, 'What a Friend We Have in Jesus']]);
    expect(kinds(r, 'item')).toHaveLength(1);
    expect(JSON.stringify(r.songs)).not.toMatch(/Cordelia/);
  });

  it('keeps songs played from a recording and lists them', () => {
    const r = parse(['Order of Service for 26 September', 'Welcome & Announcements', 'Hymn: "Turn Your Eyes upon Jesus" - Recording']);
    expect(rows(r)).toEqual([['postOffering', null, 'Turn Your Eyes upon Jesus']]);
    expect(kinds(r, 'recording')).toHaveLength(1);
  });
});

describe('unreadable lines', () => {
  it('leaves a garbled line in a song part out, lists it, and does not guess', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Praise & Worship:',
      '108 - Amazing Grace',
      '### ~~ ##',
      'Welcome & Announcements',
      'Hymn: %%%',
      'Hymn: 618 – Stand Up! Stand Up for Jesus! – G',
    ]);
    expect(rows(r)).toEqual([
      ['pw', 108, 'Amazing Grace'],
      ['beforeSermon', 618, 'Stand Up! Stand Up for Jesus!'],
    ]);
    expect(kinds(r, 'unreadable').map((p) => p.line)).toEqual(['### ~~ ##', 'Hymn: %%%']);
  });

  it('treats a note in the song part as unreadable, not a song', () => {
    const r = parse([
      'Order of Service for 26 September',
      'Praise & Worship:',
      'Song leaders choose hymns - not sure if Imogen has chosen some',
      'Welcome & Announcements',
      'Hymn 3: a video clip (Some Song) please check with',
      'Imogen',
    ]);
    expect(r.songs).toEqual([]);
    expect(JSON.stringify(r.songs)).not.toMatch(/Imogen/);
    expect(kinds(r, 'unreadable')).toHaveLength(1);
  });

  it('never keeps a lone unknown word or a lower-case continuation as a song', () => {
    const r = parse(['Order of Service for 26 September', 'Praise & Worship:', '108 - Amazing Grace', 'Peregrine', 'with Peregrine and Tamsin']);
    expect(rows(r)).toEqual([['pw', 108, 'Amazing Grace']]);
    expect(kinds(r, 'unreadable')).toHaveLength(2);
  });
});

describe('privacy', () => {
  it('copies no name from the people, class or notice lines into the songs', () => {
    const names = ['Quentin', 'Marlowe', 'Ottoline', 'Brack', 'Wendell', 'Fern', 'Tasker', 'Barnaby', 'Quill', 'Henrietta', 'Voss', 'Ignatius', 'Pell', 'Rosalind', 'Thorne', 'Alaric', 'Venn'];
    const r = parse([
      ...APP_SHEET,
      'Children’s Story – Alaric Venn',
      'Sermon – Pr Alaric Venn',
      'Special Item - Rosalind Thorne',
      'Welcome & Announcements (Elder Barnaby Quill)',
    ]);
    const out = JSON.stringify(r.songs);
    for (const n of names) expect(out).not.toContain(n);
    expect(r.songs).toHaveLength(7);
  });
});
