import { comingSabbath, sydneyDateParts } from './sabbath.js';
import { readBulletin, BULLETIN_FIELDS } from './bulletin.js';
import { readWorshipEmail } from './pastor.js';

// Chooses which saved emails apply to the coming Sabbath and turns them into
// values, flags, sources and notices. Pure: the same (items, now) always gives
// the same answer, and nothing here touches the clock.

const MS_PER_DAY = 86400000;
const STALE_DAYS = 9;
const SLOTS = ['postOffering', 'beforeSermon', 'closing'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2026-12-19" -> "19 Dec"
function friendly(iso) {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${SHORT_MONTHS[m - 1]}`;
}

const dayNumber = (p) => Math.round(Date.UTC(p.year, p.month - 1, p.day) / MS_PER_DAY);
const ms = (iso) => new Date(iso).getTime();
const newestFirst = (a, b) => ms(b.item.receivedAt) - ms(a.item.receivedAt);

const KIND_NAME = { bulletin: 'the bulletin', pastor: "the pastor's email", forward: 'a forwarded email' };

function addFlag(flags, path, flag) {
  (flags[path] ??= []).push(flag);
}

/**
 * How strongly an email's subject says "worship email". 0 means never use it
 * (a newsletter mentions hymns and worship in passing and is not the plan).
 * 3: "worship details", 2: "worship" anywhere else, 1: anything else (the
 * body alone decided it is about worship).
 */
export function worshipSubjectRank(subject) {
  const s = String(subject ?? '').toLowerCase();
  if (/news\s*letter/.test(s)) return 0;
  if (/worship\s+details/.test(s)) return 3;
  if (/\bworship\b/.test(s)) return 2;
  return 1;
}

// An item may carry its readers' results already (`item.reads.bulletin`, `item.reads.worship`, in the
// shapes readBulletin and readWorshipEmail return): the Worker keeps a small digest of each email so
// it never parses more than the one that just arrived (see readiness.js). Otherwise the item's
// `parsed` email is read here.
const readBulletinOf = (item) => item.reads?.bulletin ?? readBulletin(item.parsed);
const readWorshipOf = (item, matcher) => item.reads?.worship ?? readWorshipEmail(item.parsed, matcher);

export function assemblePrefill({ items = [], now = new Date(), matcher } = {}) {
  const sabbath = comingSabbath(now);
  const nowMs = now.getTime();
  const out = {
    sabbath,
    values: { 'date.day': sabbath.day, 'date.month': sabbath.month },
    flags: {},
    sources: { bulletin: null, worship: null, otherWorship: [] },
    notices: [],
  };

  if (!items.length) {
    out.notices.push({ kind: 'nothingSaved', text: 'No emails received yet. Forwarding may not be set up.' });
    return out;
  }

  const sabbathLabel = friendly(sabbath.iso);
  const unreadable = [];
  const ignored = [];
  const bulletins = []; // { item, read }
  const worships = []; // { item, read }

  for (const item of items) {
    if (!item.parsed || item.parsed.error) {
      unreadable.push(item.kind);
      continue;
    }
    if (item.kind === 'bulletin' || item.kind === 'forward') {
      const read = readBulletinOf(item);
      if (read.thisWeek || read.nextWeek) {
        bulletins.push({ item, read });
        continue;
      }
      if (item.kind === 'bulletin') {
        unreadable.push('bulletin');
        continue;
      }
    }
    if (item.kind === 'pastor' || item.kind === 'forward') {
      // A newsletter is never the worship email, whatever its body says.
      if (worshipSubjectRank(item.parsed.subject) === 0) continue;
      const read = readWorshipOf(item, matcher);
      if (read.isWorship) {
        worships.push({ item, read });
        continue;
      }
      // A pastor email with nothing worship-related in it (a prayer meeting
      // reminder, an agenda) is skipped quietly. A genuine parse failure was
      // reported above.
      if (item.kind === 'pastor') continue;
    }
    ignored.push(item);
  }

  for (const kind of unreadable) {
    out.notices.push({ kind: 'unreadable', text: `Couldn't read ${KIND_NAME[kind]}` });
  }
  if (ignored.length) {
    out.notices.push({ kind: 'ignoredForward', text: "A forwarded email wasn't a bulletin or worship email" });
  }

  // --- Bulletin ---
  const usable = (b) => ms(b.item.receivedAt) <= nowMs;
  const thisWeek = bulletins.filter((b) => usable(b) && b.read.thisWeek?.date?.iso === sabbath.iso).sort(newestFirst);
  const nextWeek = bulletins.filter((b) => usable(b) && b.read.nextWeek?.date?.iso === sabbath.iso).sort(newestFirst);
  let chosen = null;
  let fallback = false;
  if (thisWeek.length) {
    chosen = { b: thisWeek[0], block: 'thisWeek' };
  } else if (nextWeek.length) {
    chosen = { b: nextWeek[0], block: 'nextWeek' };
    fallback = true;
  }
  if (chosen) {
    const block = chosen.b.read[chosen.block];
    for (const path of BULLETIN_FIELDS) {
      if (block.fields[path]) out.values[path] = block.fields[path];
      for (const f of block.flags[path] ?? []) addFlag(out.flags, path, { ...f });
      if (fallback) addFlag(out.flags, path, { kind: 'fallback', text: "From last week's bulletin — may change" });
    }
    out.sources.bulletin = {
      id: chosen.b.item.id,
      receivedAt: chosen.b.item.receivedAt,
      block: chosen.block,
      date: block.date.iso,
    };
    if (fallback) {
      out.notices.push({ kind: 'lastWeeksBulletin', text: "Roster from last week's bulletin — may change" });
    }
  } else {
    out.notices.push({ kind: 'noBulletin', text: `No bulletin for ${sabbathLabel} yet` });
  }

  // --- Worship email ---
  const today = sydneyDateParts(now);
  const sundayN = dayNumber(today) - today.weekday;
  const applicable = worships
    .filter(({ item, read }) => {
      const t = ms(item.receivedAt);
      if (!(t <= nowMs)) return false;
      if (dayNumber(sydneyDateParts(new Date(t))) < sundayN) return false;
      return read.sabbathDate == null || read.sabbathDate.iso === sabbath.iso;
    })
    // The subject decides first: a later email only replaces an earlier one
    // when its subject looks at least as much like the worship details.
    .sort((a, b) => worshipSubjectRank(b.item.parsed.subject) - worshipSubjectRank(a.item.parsed.subject) || newestFirst(a, b));
  if (applicable.length) {
    const { item, read } = applicable[0];
    for (const slot of SLOTS) {
      const h = read.hymns[slot];
      if (h) {
        out.values[`hymns.${slot}.number`] = h.number;
        out.values[`hymns.${slot}.title`] = h.title;
      }
    }
    if (read.childrensStory === true || read.childrensStory === false) out.values.childrensStory = read.childrensStory;
    else out.values.childrensStory = true; // not mentioned: on, with the reader's flag
    for (const [path, list] of Object.entries(read.flags)) {
      for (const f of list) addFlag(out.flags, path, { ...f });
    }
    out.sources.worship = {
      id: item.id,
      receivedAt: item.receivedAt,
      subject: item.parsed.subject ?? '',
      sourceLines: [...read.sourceLines],
    };
    out.sources.otherWorship = applicable.slice(1).map(({ item: o }) => ({
      id: o.id,
      receivedAt: o.receivedAt,
      subject: o.parsed.subject ?? '',
    }));
  } else {
    out.notices.push({ kind: 'noWorship', text: `No worship email found for ${sabbathLabel}` });
  }

  // --- Stale ---
  if (bulletins.length) {
    const newest = Math.max(...bulletins.map((b) => ms(b.item.receivedAt)));
    if (nowMs - newest > STALE_DAYS * MS_PER_DAY) {
      const days = Math.floor((nowMs - newest) / MS_PER_DAY);
      out.notices.push({ kind: 'stale', text: `Latest bulletin arrived ${days} days ago. Check forwarding.` });
    }
  }

  return out;
}
