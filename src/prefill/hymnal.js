import Fuse from 'fuse.js';

// The hymnal catalogue (public/hymns.json: [{ number, title }]) and a pure
// matcher over it. The matcher takes the catalogue as a parameter so tests and
// the Worker can pass the JSON directly.

export const HYMN_MIN = 1;
export const HYMN_MAX = 695;

// Fuse threshold for the title box (unchanged from before) and a stricter one
// for filling a slot from an email, where a wrong fill is worse than a miss.
export const SEARCH_THRESHOLD = 0.3;
export const MATCH_THRESHOLD = 0.25;

let hymnalPromise = null;
export function loadHymnal(fetchImpl = fetch, base = import.meta.env.BASE_URL) {
  if (!hymnalPromise) {
    hymnalPromise = Promise.resolve(fetchImpl(`${base}hymns.json`))
      .then((r) => r.json())
      .catch((err) => {
        hymnalPromise = null;
        throw err;
      });
  }
  return hymnalPromise;
}

// Case, punctuation, apostrophes ("I'll" and "I’ll" alike), "Oh" for "O" and a
// leading "The"/"A" do not count as differences.
export function normaliseTitle(s) {
  const words = String(s ?? '')
    .toLowerCase()
    .replace(/['\u2018\u2019`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((w) => (w === 'oh' ? 'o' : w));
  if (words.length > 1 && (words[0] === 'the' || words[0] === 'a')) words.shift();
  return words.join(' ');
}

// One title is a prefix of the other, covering at least 2 words and at least
// 60% of the longer title's words.
function coversPrefix(a, b) {
  const wa = a.split(' ');
  const wb = b.split(' ');
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  if (short.length < 2) return false;
  if (!short.every((w, i) => w === long[i])) return false;
  return short.length / long.length >= 0.6;
}

const isHymnNumber = (n) => Number.isInteger(n) && n >= HYMN_MIN && n <= HYMN_MAX;

export function createMatcher(catalogue) {
  const hymns = Array.isArray(catalogue) ? catalogue : [];
  const numberMap = new Map();
  const normMap = new Map(); // normalised title -> [hymn, ...] by number
  const indexed = [];
  for (const h of hymns) {
    numberMap.set(h.number, h);
    const norm = normaliseTitle(h.title);
    if (!normMap.has(norm)) normMap.set(norm, []);
    normMap.get(norm).push(h);
    indexed.push({ ...h, norm });
  }
  for (const list of normMap.values()) list.sort((a, b) => a.number - b.number);

  let searchFuse = null;
  let matchFuse = null;
  const searcher = () => (searchFuse ??= new Fuse(hymns, { keys: ['title'], threshold: SEARCH_THRESHOLD, ignoreLocation: true }));
  const nearFuse = () =>
    (matchFuse ??= new Fuse(indexed, { keys: ['norm'], threshold: MATCH_THRESHOLD, ignoreLocation: true, includeScore: true }));

  const byNumber = (n) => (isHymnNumber(Number(n)) ? (numberMap.get(Number(n)) ?? null) : null);

  // { kind: 'exact', hymn, all } | { kind: 'near', hymn } | null
  function matchTitle(text) {
    const norm = normaliseTitle(text);
    if (!norm) return null;
    const exact = normMap.get(norm);
    if (exact) return { kind: 'exact', hymn: exact[0], all: exact };
    const found = nearFuse().search(norm, { limit: 1 });
    if (found.length === 0) return null;
    const { number, title } = found[0].item;
    return { kind: 'near', hymn: { number, title } };
  }

  function resolveHymn({ number, title } = {}) {
    const given = typeof title === 'string' ? title.trim() : '';
    const hasNumber = number != null && number !== '' && Number.isFinite(Number(number));
    if (hasNumber) {
      const n = Number(number);
      const hymn = byNumber(n);
      if (hymn) {
        const flags = [];
        if (given) {
          const a = normaliseTitle(given);
          const b = normaliseTitle(hymn.title);
          if (a !== b && !coversPrefix(a, b)) {
            flags.push({ kind: 'uncertain', text: `Email says "${given}" but #${n} is "${hymn.title}" — check` });
          }
        }
        return { number: hymn.number, title: hymn.title, flags };
      }
      return {
        number: null,
        title: given || `Hymn ${n}`,
        flags: [{ kind: 'uncertain', text: `Hymn ${n} is not in the hymnal (${HYMN_MIN}–${HYMN_MAX}) — check` }],
      };
    }
    if (!given) return { number: null, title: '', flags: [] };
    const found = matchTitle(given);
    if (!found) {
      return { number: null, title: given, flags: [{ kind: 'uncertain', text: 'Not in the hymnal — check' }] };
    }
    if (found.kind === 'exact') {
      const flags = [];
      if (found.all.length > 1) {
        const nums = found.all.map((h) => `#${h.number}`).join(', ');
        const count = found.all.length === 2 ? 'Two' : String(found.all.length);
        flags.push({ kind: 'uncertain', text: `${count} hymns share this title (${nums}) — check` });
      }
      return { number: found.hymn.number, title: found.hymn.title, flags };
    }
    return {
      number: found.hymn.number,
      title: found.hymn.title,
      flags: [{ kind: 'uncertain', text: `Best guess for "${given}" — check` }],
    };
  }

  // The title box's search: catalogue items, best first.
  const search = (query, limit = 8) => searcher().search(query, { limit }).map((m) => m.item);

  return { byNumber, matchTitle, resolveHymn, search };
}
