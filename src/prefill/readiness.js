import { readBulletin } from './bulletin.js';
import { readWorshipEmail } from './pastor.js';
import { createMatcher } from './hymnal.js';
import { assemblePrefill } from './assemble.js';

// Has the app got what it needs for the coming Sabbath? Used by the Worker to decide on
// notifications, with the browser's own readers and its own choice of emails (assemblePrefill),
// so "ready" means exactly what the form would show:
//   bulletin: the chosen bulletin's THIS WEEK block is for the coming Sabbath (last week's
//             NEXT WEEK block, the form's fallback, does not count);
//   worship:  a worship email for the coming Sabbath is chosen and at least one hymn slot is
//             filled from it or marked "to be chosen by the music team".
//
// The Worker cannot afford to parse every saved email each time (a real bulletin is about 160 KB
// of HTML), so it keeps a small digest of each email when it arrives (digestParsed) and rebuilds
// the readers' results from the digests (itemFromDigest) for assemblePrefill.

export const SLOTS = ['postOffering', 'beforeSermon', 'closing'];
export const DIGEST_VERSION = 1;
const SUBJECT_CHARS = 120;

// "Is a slot filled" does not depend on the hymnal: a number or a title the hymnal does not know
// still fills the slot. So the Worker needs no catalogue.
const noHymnal = createMatcher([]);

const isChosenLater = (flags, slot) => (flags?.[`hymns.${slot}`] ?? []).some((f) => f.kind === 'info');

/** A small, JSON-safe summary of one parsed email (the object from parseEmail). */
export function digestParsed(parsed) {
  const b = readBulletin(parsed);
  const w = readWorshipEmail(parsed, noHymnal);
  const block = (x) => (x ? { date: x.date?.iso ?? null } : null);
  return {
    v: DIGEST_VERSION,
    subject: String(parsed?.subject ?? '').slice(0, SUBJECT_CHARS),
    bulletin: { thisWeek: block(b.thisWeek), nextWeek: block(b.nextWeek) },
    worship: w.isWorship
      ? {
          sabbath: w.sabbathDate?.iso ?? null,
          hymns: SLOTS.filter((s) => w.hymns[s]),
          chosen: SLOTS.filter((s) => isChosenLater(w.flags, s)),
        }
      : null,
  };
}

/** The digest of an email that could not be parsed: assemblePrefill counts it as unreadable. */
export const unreadableDigest = () => ({ v: DIGEST_VERSION, error: true });

/** An assemblePrefill item rebuilt from a digest: the readers' results with only what the choice uses. */
export function itemFromDigest({ id, kind, receivedAt, digest }) {
  const base = { id, kind, receivedAt };
  if (!digest || digest.error || digest.v !== DIGEST_VERSION) return { ...base, parsed: null };
  const block = (x) => (x ? { date: x.date ? { iso: x.date } : null, fields: {}, flags: {} } : null);
  const w = digest.worship;
  const worship = w
    ? {
        isWorship: true,
        sabbathDate: w.sabbath ? { iso: w.sabbath } : null,
        hymns: Object.fromEntries(SLOTS.map((s) => [s, w.hymns?.includes(s) ? { number: null, title: 'Hymn' } : null])),
        childrensStory: null,
        flags: Object.fromEntries((w.chosen ?? []).map((s) => [`hymns.${s}`, [{ kind: 'info', text: '' }]])),
        sourceLines: [],
      }
    : { isWorship: false, sabbathDate: null, hymns: {}, childrensStory: null, flags: {}, sourceLines: [] };
  return {
    ...base,
    parsed: { subject: digest.subject ?? '' },
    reads: {
      bulletin: { thisWeek: block(digest.bulletin?.thisWeek), nextWeek: block(digest.bulletin?.nextWeek) },
      worship,
    },
  };
}

/** Readiness from an assembled prefill (the object assemblePrefill returns). */
export function readinessOf(prefill) {
  const bulletin = prefill.sources.bulletin?.block === 'thisWeek';
  const settled = SLOTS.filter(
    (s) => Boolean(prefill.values[`hymns.${s}.title`]) || prefill.values[`hymns.${s}.number`] != null || isChosenLater(prefill.flags, s),
  );
  const worship = Boolean(prefill.sources.worship) && settled.length > 0;
  return { sabbath: prefill.sabbath.iso, bulletin, worship, ready: bulletin && worship };
}

/** Readiness for the coming Sabbath at `now` from assemblePrefill items (parsed or digested). */
export function sabbathReadiness(items, now = new Date(), matcher = noHymnal) {
  return readinessOf(assemblePrefill({ items, now, matcher }));
}
