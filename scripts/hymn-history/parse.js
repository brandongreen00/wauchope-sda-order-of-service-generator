// Reads the text lines of one old Order of Service PDF into the songs of that
// service, for the one-off first load of the hymn history. Pure: no file or
// PDF access (see extract.mjs and build.mjs for those).
//
//   parseService(lines, { fileName, emailDate, matcher })
//     -> { date, fileDate, songs: [{ slot, number, title }], problems }
//
// `date` is the service date from the header (year nearest the email's date
// unless the header names one); `fileDate` is what the file name says, if
// anything, and is only compared. `problems` are { kind, line, ... } with kind
// unreadable | item | recording | disagree | out-of-hymnal | file-date |
// no-date | too-many.
//
// Only song lines are kept. Names on the people, class and notice lines are
// never copied into `songs`; a line inside a song part that does not read as a
// song is left out and listed in `problems` (for the owner's report only).
//
// Layouts seen on the real sheets (all read by the same rules):
//   - the app's own: "92 – Title – C → D", "Kids Song – Title – C",
//     "Invocational: 478 – Title – A", "Hymn: 305 – Title – G";
//   - the other preparer's: "163 At the Cross - C" with no Kids Song label
//     (every Praise & Worship line is then recorded as Praise & Worship);
//   - older sheets: two Praise & Worship blocks, "343 - Title", "109: Title",
//     "Invocational Hymn - 1024 Title", "Hymn 1: 216 - Title", keys in "(C)".

import { KEYS } from '../../src/data/keys.js';
import { parseLooseDate } from '../../src/prefill/sabbath.js';
import { normaliseTitle } from '../../src/prefill/hymnal.js';

const HYMN_MIN = 1;
const HYMN_MAX = 695;
const MAX_TITLE = 100;
const MAX_SONGS = 20;

const isHymnNumber = (n) => Number.isInteger(n) && n >= HYMN_MIN && n <= HYMN_MAX;

// ---- text clean-up ----------------------------------------------------------

// One spelling for dashes, quotes and spaces so the rules below stay short.
export function tidy(line) {
  return String(line ?? '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u201C\u201D\u201E\u00AB\u00BB]/g, '"')
    .replace(/[\u00A0\u2000-\u200B\u202F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const KEY_ALT = KEYS.slice().sort((a, b) => b.length - a.length).map((k) => k.replace('#', '\\#')).join('|');
const KEY = `(?:${KEY_ALT})(?![A-Za-z0-9])`;
// A trailing key, optionally in brackets and optionally with a modulation
// ("- C", "-Eb", "(Bb)", "– C → D", "- C to D"). The separator is captured so
// a key after a bare space can be treated more carefully.
const TRAILING_KEY = new RegExp(String.raw`(\s*-\s*|\s*:\s*|\s+)\(?${KEY}\)?(?:\s*(?:\u2192|->|to)\s*\(?${KEY}\)?)?\s*$`);
// A key letter stuck to the end of the title ("ButterflyC").
const GLUED_KEY = /([a-z])(?:[A-G][b#]?)$/;

// Removes one trailing key (and modulation). After a bare space the key is
// kept when the word before it is "a" ("I Am A C" is a song title).
export function stripKey(text) {
  const m = TRAILING_KEY.exec(text);
  if (m) {
    const before = text.slice(0, m.index);
    const bareSpace = m[1].trim() === '' && !m[0].includes('(');
    return bareSpace && /(?:^|\s)a$/i.test(before) ? text : before;
  }
  if (GLUED_KEY.test(text)) return text.replace(GLUED_KEY, '$1');
  return text;
}

// Lines that are clearly not a song even where a song is expected.
const ITEM_WORDS = /\b(?:special item|item|youtube|clip|video|backing track|no words?)\b/i;
const NOTE_WORDS = /\b(?:choose|chosen|not sure|please|check|leaders?|team|stage|tbc|tba|tbd)\b/i;
const PLACEHOLDER = /^(?:favou?rites?|none|nil|n\/a|songs?|hymns?|kids song|\?+)$/i;
const RECORDING = /\s*-?\s*\(?recording\)?\s*$/i;

// ---- song text --------------------------------------------------------------

// Reads "92 - Title - C", "109: Title", "Title (vs 1, 2) - D", "Title - 1061 - F"
// into { number (raw, may be outside the hymnal), title, recording } or
// { skip: reason }. `text` is what follows any slot label.
export function readSongText(raw) {
  let text = tidy(raw).replace(/^[-:.\s]+/, '');
  if (!text) return { skip: 'empty' };
  if (/^no\b/i.test(text) || /^</.test(text)) return { skip: 'none' };
  if (ITEM_WORDS.test(text)) return { skip: 'item' };

  let recording = false;
  if (RECORDING.test(text)) {
    recording = true;
    text = text.replace(RECORDING, '');
  }

  let number = null;
  const lead = /^(\d{1,4})(?![\d,.]\d)\s*(?:[-:.]\s*)?/.exec(text);
  if (lead) {
    number = Number(lead[1]);
    text = text.slice(lead[0].length);
  } else {
    text = text.replace(/^_+\s*-?\s*/, ''); // "____ - Title": the number left blank
  }

  // Everything from the first bracket on is notes: verses, keys, other names.
  const bracket = text.search(/[([]/);
  if (bracket > 0 && /[A-Za-z]/.test(text.slice(0, bracket))) text = text.slice(0, bracket);
  text = text.replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s+/g, ' ').trim();

  text = stripKey(text.replace(/[\s\-:,;]+$/, '')).replace(/[\s\-:,;]+$/, '');

  // A number written after the title: "Title - 1061".
  if (number == null) {
    const tail = /\s*-\s*(\d{1,4})$/.exec(text);
    if (tail) {
      number = Number(tail[1]);
      text = text.slice(0, tail.index);
    }
  }

  const title = text.replace(/^["'\u2018\u2019]+|["'\u2018\u2019]+$/g, '').replace(/[\s\-:,;]+$/, '').trim();
  if (title && NOTE_WORDS.test(title)) return { skip: 'note' };
  if (title && PLACEHOLDER.test(title)) return { skip: 'none' };
  if (title && !/[A-Za-z]/.test(title)) return { skip: 'unreadable' };
  if (number == null && !title) return { skip: 'unreadable' };
  return { number, title: title.slice(0, MAX_TITLE).trim(), recording };
}

// British and American spellings of the same word.
const SPELLING = { saviour: 'savior', marvellous: 'marvelous', honour: 'honor', colour: 'color', labour: 'labor', neighbour: 'neighbor' };
const comparable = (t) =>
  normaliseTitle(t)
    .split(' ')
    .filter(Boolean)
    .map((w) => SPELLING[w] ?? w);

// Does the title written on the sheet name the hymnal's hymn `hymn`? Small
// differences, a shortened title ("What A Friend", "In the Sweet By and By")
// and a close spelling count.
// Hymns whose sheets name them by first line rather than the hymnal's title.
const FIRST_LINES = { 671: ['Now Dear Lord as We Pray'] };

function titleAgrees(given, hymn, matcher) {
  const wa = comparable(given);
  if ((FIRST_LINES[hymn.number] || []).some((t) => comparable(t).join(' ') === wa.join(' '))) return true;
  const wb = comparable(hymn.title);
  if (wa.length === 0) return true;
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  for (let start = 0; start + short.length <= long.length; start += 1) {
    if (short.every((w, i) => w === long[start + i])) return true;
  }
  const found = matcher?.matchTitle?.(given);
  if (found && (found.hymn.number === hymn.number || found.all?.some((h) => h.number === hymn.number))) return true;
  return false;
}

// ---- line kinds -------------------------------------------------------------

const HEADER = /^order of service\b/i;
const PW_START = /^praise\s*(?:&|and)\s*worship\b/i;
const SERVICE_START = /^welcome\s*(?:&|and)\s*announcements\b/i;
const CLASSES = /^(?:welcome\s*\/|divide for classes|front of the church|back of the church|seeker|3 angels|three angels|young adults)/i;
const SERMON = /^sermon\b/i;
// Lines that are part of the running order but never a song.
const STRUCTURE =
  /^(?:welcome|prayer|main prayer|(?:main |building |second |local )?offering|children['\u2019]?s story|no\b|story\b|sermon|benediction|pastor['\u2019]?s time|footwashing|foot washing|communion|special item|item\b|av\b|pianist|song team|music song team|music team|divide for classes|front of the church|back of the church|seeker|3 angels|three angels|young adults|closing prayer|baptism|dedication|lord['\u2019]?s supper)/i;

const KIDS_LABEL = /^(?:kids?['\u2019]?s?|children['\u2019]?s)\s+song\b\s*(?:\([^)]*\))?\s*[:-]?\s*/i;
const KIDS_MARK = /\(\s*(?:kids?['\u2019]?s?|children['\u2019]?s)\s+song\s*\)/i;
const INVOCATIONAL = /^invocational(?:\s+hymn)?\b\s*(?:\([^)]*\))?\s*[:-]?\s*/i;
const HYMN = /^hymn\b(?:\s*\([^)]*\))?(?:\s+[1-3](?=\s*:))?\s*[:-]?\s*/i;
const COMMUNION =
  /^(?:prayer on (?:the )?(?:bread|cup)\s*[-:]\s*)?(?:distribution hymn|cup collection(?: hymn)?|collection hymn|bread|cup)\s*[:-]\s*/i;
// An offering line counts only with a hymn number ("Offering 286 Title"); a
// recording or item played during the offering is not a song sung.
const OFFERING_SONG = /^(?:main |building |second )?offering\s*[:-]?\s*(?=\d{1,4}\b)/i;
// The prayer or offering that follows the invocational in the running order.
const PRAYER_OR_OFFERING = /^(?:main prayer|prayer|(?:main |building |second |local )?offering)\b/i;
// "NO Invocational Hymn ..." says outright that there is no invocational.
const NO_INVOCATIONAL = /^no\b.*\binvocational\b/i;

// ---- dates ------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, '0');

function validIso(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

// The date a file name carries, if any: "... 26 September 2026.pdf",
// "... 06-04-2024.pdf", "... 26:7.pdf", "..._12_apr_25.pdf". Without a year,
// the year nearest the email's date. null when there is none.
export function fileNameDate(fileName, emailDate) {
  const name = String(fileName ?? '').replace(/\.pdf$/i, '');
  const ref = emailDate ? new Date(emailDate) : new Date();
  const full = /(?<!\d)(\d{1,2})[-_.](\d{1,2})[-_.](\d{4}|\d{2})(?!\d)/.exec(name);
  if (full) {
    let y = Number(full[3]);
    if (y < 100) y += 2000;
    return validIso(y, Number(full[2]), Number(full[1]));
  }
  const named = /(?<!\d)(\d{1,2})(?:st|nd|rd|th)?[\s_-]+([a-z]{3,9})\.?[\s_-]+(\d{4}|\d{2})(?!\d)/i.exec(name);
  if (named) {
    const month = parseLooseDate(`1 ${named[2]} 2000`, ref)?.month;
    let y = Number(named[3]);
    if (y < 100) y += 2000;
    if (month) return validIso(y, month, Number(named[1]));
  }
  const short = /(?<!\d)(\d{1,2})[:_.](\d{1,2})(?![\d:_.])/.exec(name);
  if (short) {
    // Day and month only: the year nearest the email, as for a header.
    const year = ref.getUTCFullYear();
    const candidates = [year - 1, year, year + 1]
      .map((y) => validIso(y, Number(short[2]), Number(short[1])))
      .filter(Boolean)
      .sort((x, y) => Math.abs(Date.parse(x) - ref) - Math.abs(Date.parse(y) - ref));
    if (candidates.length) return candidates[0];
  }
  const loose = parseLooseDate(name.replace(/[_]+/g, ' '), ref);
  return loose ? loose.iso : null;
}

// The service date from the sheet's header line, year nearest the email date
// unless the header names one.
export function headerDate(line, emailDate) {
  const text = tidy(line).replace(HEADER, '');
  const found = parseLooseDate(text, emailDate ? new Date(emailDate) : new Date());
  return found ? found.iso : null;
}

// ---- the sheet --------------------------------------------------------------

export function parseService(lines, { fileName = '', emailDate = null, matcher = null } = {}) {
  const problems = [];
  const raw = [];
  let date = null;
  let section = 'top'; // top | pw | classes | service
  let afterSermon = false;
  let pendingKids = false;
  let invocationalLabelled = false; // an "Invocational" line, with or without a song
  let prayerSeen = false; // a prayer or offering line before the sermon

  const problem = (kind, line, extra = {}) => problems.push({ kind, line, ...extra });

  // Hymn-labelled spots in order (with or without a song), for slot order.
  const hymnSpots = [];

  const take = (slot, text, line, { quiet = false } = {}) => {
    const r = readSongText(text);
    if (r.skip) {
      if (r.skip === 'item') problem('item', line);
      else if (r.skip === 'note' || r.skip === 'unreadable') {
        if (!quiet) problem('unreadable', line);
      }
      return null;
    }
    // A single unknown word with no number could be a wrapped name: never keep it.
    // So could a title-only line starting in lower case (the end of a wrapped line).
    const knownTitle = matcher?.matchTitle?.(r.title)?.kind === 'exact';
    if (r.number == null && !knownTitle && (!/\s/.test(r.title) || /^[a-z]/.test(r.title))) {
      if (!quiet) problem('unreadable', line);
      return null;
    }
    const song = { slot, number: null, title: r.title };
    if (r.recording) problem('recording', line);
    if (r.number != null) {
      const hymn = isHymnNumber(r.number) ? matcher?.byNumber?.(r.number) : null;
      if (hymn) {
        // Owner's rule: only correctly numbered hymns are kept. A number that names a
        // different hymn from the title is a typo on the sheet; leave the song out.
        if (r.title && !titleAgrees(r.title, hymn, matcher)) {
          problem('disagree', line, { number: r.number, given: r.title, hymnal: hymn.title });
          return null;
        }
        song.number = hymn.number;
        song.title = hymn.title;
      } else if (isHymnNumber(r.number) && !matcher) {
        song.number = r.number;
      } else {
        problem('out-of-hymnal', line, { number: r.number, title: r.title });
        if (!r.title) return null;
      }
    }
    raw.push(song);
    return song;
  };

  for (const original of lines) {
    const line = tidy(original);
    if (!line) continue;
    const shown = String(original).replace(/\s+/g, ' ').trim(); // as printed, for the report

    if (date == null && HEADER.test(line)) {
      date = headerDate(line, emailDate);
      continue;
    }
    if (PW_START.test(line)) {
      section = 'pw';
      pendingKids = false;
      continue;
    }
    if (SERVICE_START.test(line)) {
      section = 'service';
      pendingKids = false;
      prayerSeen = false; // the running order starts here
      continue;
    }

    // Labelled songs count wherever they are.
    let m;
    if ((m = KIDS_LABEL.exec(line))) {
      const rest = line.slice(m[0].length);
      if (!rest.trim()) pendingKids = section === 'pw';
      else take('kids', rest, shown);
      continue;
    }
    if (KIDS_MARK.test(line)) {
      take('kids', line.replace(KIDS_MARK, ''), shown);
      continue;
    }
    if ((m = INVOCATIONAL.exec(line))) {
      section = 'service';
      invocationalLabelled = true;
      const rest = line.slice(m[0].length);
      if (rest.trim()) take('invocational', rest, shown);
      continue;
    }
    if (NO_INVOCATIONAL.test(line)) invocationalLabelled = true;
    if (/^no\b/i.test(line)) continue; // "NO Children's Story", "NO FINAL HYMN"
    if (!afterSermon && PRAYER_OR_OFFERING.test(line)) prayerSeen = true;
    if ((m = HYMN.exec(line))) {
      if (section !== 'top') section = 'service';
      const spot = { afterSermon, beforePrayer: !prayerSeen, song: null };
      hymnSpots.push(spot);
      spot.song = take('hymn', line.slice(m[0].length), shown);
      continue;
    }
    if ((m = COMMUNION.exec(line)) || (m = OFFERING_SONG.exec(line))) {
      if (section !== 'top') section = 'service';
      const song = take('other', line.slice(m[0].length), shown);
      if (song) song.spot = { afterSermon, hymnsBefore: hymnSpots.length };
      continue;
    }
    if (SERMON.test(line)) {
      afterSermon = true;
      if (section === 'pw') section = 'service';
      continue;
    }
    if (CLASSES.test(line)) {
      section = section === 'service' ? 'service' : 'classes';
      pendingKids = false;
      continue;
    }
    if (STRUCTURE.test(line)) {
      if (section === 'pw') section = 'service';
      pendingKids = false;
      continue;
    }

    if (section === 'pw') {
      if (/^-+$/.test(line)) continue;
      const slot = pendingKids ? 'kids' : 'pw';
      pendingKids = false;
      take(slot, line, shown);
    } else if (section === 'service' && /^\d{1,4}\b/.test(line)) {
      // A bare numbered song among the hymns (carols after the sermon).
      const song = take('other', line, shown, { quiet: true });
      if (song) song.spot = { afterSermon, hymnsBefore: hymnSpots.length };
    }
    // Anything else (people, classes, notices) is never read.
  }

  // A sheet with no "Invocational" label but a prayer or offering line before
  // the sermon: the first hymn spot ahead of that line is the invocational.
  // It is set aside and the rest are placed as below.
  let spots = hymnSpots;
  if (!invocationalLabelled && prayerSeen) {
    const first = hymnSpots[0];
    if (first && first.beforePrayer && !first.afterSermon) {
      if (first.song) first.song.slot = 'invocational';
      spots = hymnSpots.slice(1);
      for (const song of raw) if (song.spot) song.spot.hymnsBefore = Math.max(0, song.spot.hymnsBefore - 1);
    }
  }

  // Slots for the hymns: with a Sermon line, the first hymn before it is the
  // one after the offering prayer, later ones before the sermon, and every
  // hymn after it closing. Without one, the order alone decides.
  const hasSermon = afterSermon;
  const ORDER = ['postOffering', 'beforeSermon', 'closing'];
  let beforeCount = 0;
  spots.forEach((spot, i) => {
    let slot;
    if (hasSermon) {
      if (spot.afterSermon) slot = 'closing';
      else slot = beforeCount++ === 0 ? 'postOffering' : 'beforeSermon';
    } else {
      slot = ORDER[Math.min(i, ORDER.length - 1)];
    }
    if (spot.song) spot.song.slot = slot;
  });
  for (const song of raw) {
    if (song.slot !== 'other') continue;
    const { afterSermon: after, hymnsBefore } = song.spot;
    if (hasSermon) song.slot = after ? 'closing' : hymnsBefore === 0 ? 'postOffering' : 'beforeSermon';
    else song.slot = ORDER[Math.min(hymnsBefore, ORDER.length - 1)];
  }

  // Service order: Praise & Worship and the Kids Song as printed, then the
  // Invocational, then the hymns as printed.
  const group = (slot) => (slot === 'pw' || slot === 'kids' ? 0 : slot === 'invocational' ? 1 : 2);
  const ordered = raw
    .map((s, i) => ({ s, i }))
    .sort((a, b) => group(a.s.slot) - group(b.s.slot) || a.i - b.i)
    .map(({ s }) => ({ slot: s.slot, number: s.number, title: s.title }));

  if (ordered.length > MAX_SONGS) problem('too-many', null, { count: ordered.length });
  const songs = ordered.slice(0, MAX_SONGS);

  const fileDate = fileNameDate(fileName, emailDate);
  if (date == null) problem('no-date', null);
  else if (fileDate && fileDate !== date) problem('file-date', null, { fileDate, headerDate: date });

  return { date, fileDate, songs, problems };
}
