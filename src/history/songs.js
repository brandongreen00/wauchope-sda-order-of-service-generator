import { MONTHS } from '../data/keys.js';
import { createMatcher, normaliseTitle } from '../prefill/hymnal.js';

// Pure hymn-history maths: which songs are "the same", how long ago a song was
// last sung, and what to suggest in an empty box. No browser-only imports, so
// Node scripts (the first-load builder) can use it too.

const HYMN_MIN = 1;
const HYMN_MAX = 695;
const MS_PER_DAY = 86400000;
const AMBER_WEEKS = 2; // a song sung this recently is flagged amber and not suggested
const MAX_WEEKS_AS_NUMBER = 52; // beyond this the note names the month instead
const OVERDUE_COUNT = 8;
const NEVER_SUNG_COUNT = 4;

export const SLOTS = ['pw', 'kids', 'invocational', 'postOffering', 'beforeSermon', 'closing'];

const isHymnNumber = (n) => Number.isInteger(n) && n >= HYMN_MIN && n <= HYMN_MAX;

// A usable hymnal number from whatever the form or history holds, else null.
function cleanNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return isHymnNumber(n) ? n : null;
}

const cleanTitle = (t) => (typeof t === 'string' ? t.trim() : '');

// ---- dates -----------------------------------------------------------------

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Whole days since the epoch for a real YYYY-MM-DD date, else null.
function isoDayNumber(iso) {
  const m = ISO_RE.exec(String(iso ?? ''));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return Math.round(date.getTime() / MS_PER_DAY);
}

// Weeks between two services: days / 7, rounded, never less than 1.
const weeksBetween = (fromDay, toDay) => Math.max(1, Math.round((toDay - fromDay) / 7));

function monthYear(iso) {
  const m = ISO_RE.exec(iso);
  return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

// ---- song identity ---------------------------------------------------------

// A stable identity for a song: `n:<hymnal number>` or `t:<normalised title>`,
// null for an empty song. A number 1-695 wins; a number outside the hymnal is
// ignored; a title with no number that exactly matches ONE hymnal title takes
// that hymn's number; a title shared by two hymns stays a title.
export function songKey(song, matcher) {
  const number = cleanNumber(song?.number);
  if (number != null) return `n:${number}`;
  const title = cleanTitle(song?.title);
  const norm = normaliseTitle(title);
  if (!norm) return null;
  const found = matcher?.matchTitle ? matcher.matchTitle(title) : null;
  if (found && found.kind === 'exact' && found.all.length === 1) return `n:${found.hymn.number}`;
  return `t:${norm}`;
}

// The form's non-empty songs as { slot, number, title }, in service order.
// Keys and modulations are left behind. A number outside the hymnal is dropped
// (the song is then known by its title); with a matcher, a missing title is
// filled in from a valid number.
export function songsFromForm(form, matcher) {
  const rows = [
    ...(form?.praiseWorship ?? []).map((s) => ['pw', s]),
    ['kids', form?.kidsSong],
    ['invocational', form?.hymns?.invocational],
    ['postOffering', form?.hymns?.postOffering],
    ['beforeSermon', form?.hymns?.beforeSermon],
    ['closing', form?.hymns?.closing],
  ];
  const out = [];
  for (const [slot, s] of rows) {
    if (!s) continue;
    const number = cleanNumber(s.number);
    let title = cleanTitle(s.title);
    if (!title && number != null && matcher?.byNumber) title = matcher.byNumber(number)?.title ?? '';
    if (number == null && !title) continue;
    out.push({ slot, number, title });
  }
  return out;
}

// ---- the history index -----------------------------------------------------

// Reads a history document ({ v: 1, services: { "YYYY-MM-DD": [{ slot, number, title }] } })
// into { songs: Map<key, { key, number, title, dates, slots }>, isEmpty }.
// `dates` are the service dates (sorted, one per service however many slots),
// `slots` the distinct slots the song was ever sung in. Bad dates and entries
// are skipped; the document is never mutated.
export function indexHistory(doc, matcher) {
  const songs = new Map();
  const services = doc && typeof doc === 'object' && doc.services && typeof doc.services === 'object' ? doc.services : {};
  for (const date of Object.keys(services).sort()) {
    if (isoDayNumber(date) == null || !Array.isArray(services[date])) continue;
    for (const entry of services[date]) {
      const key = songKey(entry, matcher);
      if (!key) continue;
      let rec = songs.get(key);
      if (!rec) {
        rec = { key, number: null, title: '', dates: [], slots: [] };
        songs.set(key, rec);
      }
      if (rec.dates[rec.dates.length - 1] !== date) rec.dates.push(date); // dates arrive sorted
      const slot = SLOTS.includes(entry.slot) ? entry.slot : null;
      if (slot && !rec.slots.includes(slot)) rec.slots.push(slot);
      // Display fields: the hymnal's own title for a numbered hymn, else the latest title seen.
      if (key.startsWith('n:')) {
        const number = Number(key.slice(2));
        rec.number = number;
        rec.title = matcher?.byNumber?.(number)?.title ?? (cleanTitle(entry.title) || rec.title);
      } else {
        rec.title = cleanTitle(entry.title) || rec.title;
      }
    }
  }
  return { songs, isEmpty: songs.size === 0 };
}

// The latest date strictly before the service, its day number, and how many
// services before it the song was sung in. null when there is none.
function priorSinging(rec, serviceDay) {
  if (!rec) return null;
  let last = null;
  let count = 0;
  for (const d of rec.dates) {
    const day = isoDayNumber(d);
    if (day != null && day < serviceDay) {
      last = { date: d, day };
      count += 1;
    }
  }
  return last ? { ...last, count } : null;
}

// ---- notes -----------------------------------------------------------------

// The note under a picked song: { tone: 'grey' | 'amber', text }. Any slot
// counts; only dates strictly before the service date do. null when the key or
// the date is unusable.
export function lastSungNote(index, key, serviceIso) {
  const serviceDay = isoDayNumber(serviceIso);
  if (!key || serviceDay == null) return null;
  const prior = priorSinging(index?.songs?.get(key), serviceDay);
  if (!prior) return { tone: 'grey', text: 'Never sung here' };
  const weeks = weeksBetween(prior.day, serviceDay);
  if (weeks === 1) return { tone: 'amber', text: 'Sung last week' };
  if (weeks === 2) return { tone: 'amber', text: 'Sung 2 weeks ago' };
  if (weeks > MAX_WEEKS_AS_NUMBER) return { tone: 'grey', text: `Last sung in ${monthYear(prior.date)}` };
  return { tone: 'grey', text: `Last sung ${weeks} weeks ago` };
}

// The keys that appear in more than one box of the form.
export function duplicatesInForm(form, matcher) {
  const seen = new Set();
  const dupes = new Set();
  for (const song of songsFromForm(form, matcher)) {
    const key = songKey(song, matcher);
    if (!key) continue;
    if (seen.has(key)) dupes.add(key);
    seen.add(key);
  }
  return dupes;
}

// ---- suggestions -----------------------------------------------------------

// Short text for a suggestion line: "last week", "14 weeks ago", "in March 2024".
function weeksText(weeks, iso) {
  if (weeks === 1) return 'last week';
  if (weeks > MAX_WEEKS_AS_NUMBER) return `in ${monthYear(iso)}`;
  return `${weeks} weeks ago`;
}

// A small seeded PRNG (FNV-1a hash of the seed text into mulberry32) so the
// "never sung" pick is the same for everyone all week and needs no storage.
function seededRandom(seedText) {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fisher-Yates over a copy, driven by the seeded generator.
function seededShuffle(list, seedText) {
  const out = list.slice();
  const random = seededRandom(seedText);
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const eligible = {
  hymn: (rec) => rec.key.startsWith('n:'), // hymnal hymns only
  pw: (rec) => rec.slots.some((s) => s !== 'kids'), // not songs only ever sung as Kids Song
  kids: (rec) => rec.slots.includes('kids'),
};

// What to offer in an empty box. kind: 'hymn' (the four hymn boxes), 'pw'
// (Praise & Worship) or 'kids'. Returns
//   { overdue: [{ key, number, title, weeksText, timesSung }],   // up to 8, longest ago first
//     neverSung: [{ number, title }] }                             // up to 4 hymnal hymns, none for 'kids'
// Overdue excludes songs on the form and songs sung in the last two weeks;
// only dates strictly before serviceIso count, in any slot, and timesSung counts
// services. Never-sung hymns have no date before serviceIso; they are picked by
// a shuffle seeded from serviceIso. A history with no songs yields nothing.
// `hymnal` is the catalogue array; pass `matcher` to reuse one.
export function suggest(index, { kind, form, serviceIso, hymnal, matcher } = {}) {
  const none = { overdue: [], neverSung: [] };
  const serviceDay = isoDayNumber(serviceIso);
  const accept = eligible[kind];
  if (!accept || serviceDay == null || !index || index.isEmpty) return none;

  const m = matcher ?? createMatcher(hymnal);
  const onForm = new Set(songsFromForm(form, m).map((s) => songKey(s, m)));

  const candidates = [];
  for (const rec of index.songs.values()) {
    if (!accept(rec) || onForm.has(rec.key)) continue;
    const prior = priorSinging(rec, serviceDay);
    if (!prior) continue;
    const weeks = weeksBetween(prior.day, serviceDay);
    if (weeks <= AMBER_WEEKS) continue;
    candidates.push({
      rec,
      day: prior.day,
      item: { key: rec.key, number: rec.number, title: rec.title, weeksText: weeksText(weeks, prior.date), timesSung: prior.count },
    });
  }
  candidates.sort((a, b) => a.day - b.day || (a.rec.key < b.rec.key ? -1 : a.rec.key > b.rec.key ? 1 : 0));
  const overdue = candidates.slice(0, OVERDUE_COUNT).map((c) => c.item);

  let neverSung = [];
  if (kind !== 'kids') {
    const pool = (Array.isArray(hymnal) ? hymnal : [])
      .filter((h) => isHymnNumber(h?.number))
      .filter((h) => !priorSinging(index.songs.get(`n:${h.number}`), serviceDay))
      .sort((a, b) => a.number - b.number);
    neverSung = seededShuffle(pool, serviceIso)
      .filter((h) => !onForm.has(`n:${h.number}`))
      .slice(0, NEVER_SUNG_COUNT)
      .map((h) => ({ number: h.number, title: h.title }));
  }
  return { overdue, neverSung };
}
