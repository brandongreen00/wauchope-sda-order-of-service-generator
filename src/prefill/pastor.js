import { normaliseLine } from './mime.js';
import { parseLooseDate } from './sabbath.js';

// Reads a pastor's worship email (already turned into plain lines by mime.js):
// the three hymns, the children's story and the Sabbath it is about. Rules only.
// `flags` has the same shape as the bulletin reader's: an object keyed by form
// path whose values are arrays of { kind, text }.

const SLOTS = ['postOffering', 'beforeSermon', 'closing'];
const SLOT_BY_NUMBER = { 1: 'postOffering', 2: 'beforeSermon', 3: 'closing' };
const HEADER_FIELD = /^(from|sent|date|to|cc|bcc|subject|reply-to)\s*:/i;
const MAX_TITLE_WORDS_IN_LIST = 8;

const MONTHS_RE = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/i;
const NOT_A_TITLE_AFTER_NUMBER = /^(am|pm|a\.m\.|p\.m\.|minutes?|mins?|people|members?|years?|weeks?|days?|hours?|o'clock)\b/i;

const info = () => ({ kind: 'info', text: 'To be chosen by the music team' });

// ---------------------------------------------------------------------------
// Cleaning

const SIGN_OFF = /^(blessings|maranatha|regards|kind regards|warm regards|best wishes|cheers|yours in christ|in christ|thanks|thank you|thank you for all you do(?: for god)?)\s*[,.!]?$/i;
const DISCLAIMER = /^this communication and any attachments/i;
const EXTERNAL_BANNER = /^caution\s*:\s*external email/i;
const RULE_LINE = /^[_\-=*~]{4,}$/;
const FORWARD_MARKER = /^-{2,}\s*forwarded message\s*-{2,}$|^begin forwarded message\s*:?$/i;
const ON_WROTE = /^on .{3,200} wrote\s*:?$/i;

function startsHeaderBlock(lines, i) {
  if (FORWARD_MARKER.test(lines[i])) return true;
  if (!/^from\s*:/i.test(lines[i])) return false;
  for (let j = i + 1; j < Math.min(lines.length, i + 5); j++) {
    if (/^(sent|date|to|subject)\s*:/i.test(lines[j])) return true;
  }
  return false;
}

// Returns { lines, forwardedSubjects }: the lines worth reading, with the
// signature, disclaimer, banner and quoted replies removed. Forwarded-header
// blocks are kept out of the text but what follows them is read.
function clean(rawLines) {
  const lines = rawLines.map((l) => String(l ?? '').trim()).filter(Boolean);
  const out = [];
  const forwardedSubjects = [];
  let inSignature = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (startsHeaderBlock(lines, i)) {
      inSignature = false;
      // Swallow the header block: consecutive header-field lines.
      if (FORWARD_MARKER.test(line)) continue;
      for (; i < lines.length && HEADER_FIELD.test(lines[i]); i++) {
        const subject = /^subject\s*:\s*(.*)$/i.exec(lines[i]);
        if (subject) forwardedSubjects.push(subject[1]);
      }
      i -= 1;
      continue;
    }
    if (ON_WROTE.test(line)) break;
    if (line.startsWith('>')) continue;
    if (inSignature) continue;
    if (RULE_LINE.test(line) || DISCLAIMER.test(line) || EXTERNAL_BANNER.test(line)) continue;
    if (SIGN_OFF.test(line)) {
      inSignature = true;
      continue;
    }
    out.push(line);
  }
  return { lines: out, forwardedSubjects };
}

// ---------------------------------------------------------------------------
// Line recognition

const BULLET = /^(?:[*•●▪\-–—]\s+)+/;

// Slot labels: "Opening:", "Before the sermon -", "Before the pastoral prayer:", "Closing hymn:", "Hymn 2 - ".
const NAMED_SLOT_LABELS = [
  [/^(?:opening|first)(?:\s+hymn)?\s*[:\-–—]\s*/i, 'postOffering'],
  [/^(?:before\s+(?:the\s+)?(?:sermon|message|pastoral\s+prayer|prayer)|middle|second)(?:\s+hymn)?\s*[:\-–—]\s*/i, 'beforeSermon'],
  [/^(?:closing|last|final)(?:\s+hymn)?\s*[:\-–—]\s*/i, 'closing'],
];
const HYMN_N_LABEL = /^hymn\s*([123])(?!\d)\s*[:.\-–—)]?\s*/i;
const SECTION_LABEL = /^(?:hymns?|music|worship music|songs?|hymn list|hymns? for (?:the )?(?:service|worship))\s*[:\-–—]?\s*$/i;
const SECTION_PREFIX = /^(?:hymns?|music|worship music)\s*:\s*(.+)$/i;
const TO_BE_CHOSEN = /\b(?:to be|will be|are to be|is to be)?\s*(?:chosen|selected|picked|decided|organised|organized|arranged)\s+by\b|\bleft to the\b.*\bteam\b|\bmusic team (?:will|to) (?:choose|select|pick)\b/i;
const HYMNS_ALL_CHOSEN = /^hymns?\b.*(?:chosen|selected|picked|decided)\s+by\b/i;

const NON_HYMN_LABEL = /^(?:sermon|sermon title|speaker|preacher|kids?\s*story|children'?s?\s*story|childrens\s*story|story|main prayer|prayer|benediction|call to worship|scripture|offering|welcome|announcements?|theme|topic|reading|notes?)\b/i;

const ALTERNATIVE = /\binstead\b|\balternative(?:ly)?\b|\bif\b.*\b(?:isn'?t|is not|not)\b.*\bfamiliar\b/i;

const STORY_LABEL = /^(?:kids?|children'?s?|childrens)\s+story\b\s*[:\-–—]?\s*(.*)$/i;
const STORY_MENTION = /\b(?:kids?|children'?s?|childrens)\s+story\b/i;
const STORY_NEGATIVE = /\b(?:no|not|without|skip|won'?t|don'?t|doesn'?t|isn'?t|none)\b/i;
const STORY_DECLINED_VALUE = /^(?:no|none|nil|not|n\/a|nope)\b/i;
const STORY_UNSURE_VALUE = /^(?:tba|tbc|tbd|to be (?:confirmed|advised|announced|decided))\b/i;

const wordCount = (s) => s.split(/\s+/).filter(Boolean).length;

function stripTrailingChatter(s) {
  return s
    .replace(/\s+(?:sung|led|played|performed|presented|sang|read)\s+by\b.*$/i, '')
    .replace(/\s*\((?:choir|congregation|solo|duet|special music|instrumental)[^)]*\)\s*$/i, '')
    .trim();
}

const cleanTitle = (s) =>
  s
    .replace(/^[\s\-–—:.,;"'(\[]+/, '')
    .replace(/[\s\-–—:.,;"')\]]+$/, '')
    .trim();

// Parses the text of one hymn into { number, title } (either may be null/'').
// `allowBareTitle` lets a line with no number through (it has a label or sits in a list).
function parseHymnText(text, { allowBareTitle }) {
  let s = stripTrailingChatter(text.replace(BULLET, '').trim());
  if (!s) return null;
  s = s.replace(/^hymn\s*(?=#?\d)/i, '');
  let number = null;
  let title = '';

  const quoted = /"([^"]{2,})"/.exec(s);
  const lead = /^#?\s*(\d{1,4})(?!\d|[:/]\d)(?:\s*[.):\-–—]\s*|\s+|$)/.exec(s);
  const trail = /(?:^|\s)#?\s*(\d{1,4})\s*[.)]?$/.exec(s);

  if (lead) {
    const rest = s.slice(lead[0].length);
    // "1. Opening prayer" is a numbered list, not a hymn, unless a label or list says otherwise.
    if (!allowBareTitle && !/^#/.test(s) && /^\d+\s*[.)]/.test(s.slice(0, lead[0].length).trim())) return null;
    if (rest && (MONTHS_RE.test(rest) || NOT_A_TITLE_AFTER_NUMBER.test(rest))) return null;
    if (!/^#/.test(s) && !allowBareTitle && lead[1].length > 3) return null;
    number = Number(lead[1]);
    title = quoted ? quoted[1] : rest;
  } else if (quoted) {
    title = quoted[1];
    const before = s.slice(0, quoted.index);
    const n = /#?\s*(\d{1,4})\s*[-–—:.]*\s*$/.exec(before);
    if (n) number = Number(n[1]);
  } else if (trail && allowBareTitle && s.slice(0, trail.index).trim()) {
    number = Number(trail[1]);
    title = s.slice(0, trail.index);
  } else if (allowBareTitle) {
    title = s;
  } else {
    return null;
  }
  title = cleanTitle(title);
  if (number == null && !title) return null;
  if (number == null && wordCount(title) > MAX_TITLE_WORDS_IN_LIST) return null;
  return { number, title };
}

// ---------------------------------------------------------------------------
// The reader

function readStory(lines, used) {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(BULLET, '');
    const labelled = STORY_LABEL.exec(line);
    if (labelled) {
      let value = labelled[1].trim();
      used.add(i);
      if (!value && i + 1 < lines.length && !/^[A-Za-z' ]{2,30}:/.test(lines[i + 1]) && !HYMN_N_LABEL.test(lines[i + 1])) {
        value = lines[i + 1].trim();
        used.add(i + 1);
      }
      if (STORY_DECLINED_VALUE.test(value)) return { value: false, gist: value };
      if (STORY_UNSURE_VALUE.test(value)) return { value: null, unsure: true };
      return { value: true };
    }
    if (STORY_MENTION.test(line)) {
      used.add(i);
      const before = line.slice(0, STORY_MENTION.exec(line).index);
      if (STORY_NEGATIVE.test(before) && !/\b(?:happy|glad|willing|able)\b/i.test(before)) return { value: false, gist: line };
      return { value: true };
    }
  }
  return null;
}

function storyFlag(story) {
  if (story == null || story.unsure) {
    return {
      value: null,
      flag: { kind: 'story', text: story?.unsure ? "Children's story is still to be confirmed — check" : "Children's story not mentioned — check" },
    };
  }
  if (story.value === false) {
    const unless = /\bunless\b.*$/i.exec(story.gist ?? '');
    const gist = unless ? ` ${unless[0].replace(/[.\s]+$/, '')}` : '';
    return { value: false, flag: { kind: 'story', text: `Email says no children's story${gist}` } };
  }
  return { value: true, flag: null };
}

// Entries are { slot|null, parsed|null, kind: 'hymn'|'info'|'all-info', index }.
function collectHymnEntries(lines, used) {
  const entries = [];
  let hasLabel = false;
  let inSection = false;
  for (let i = 0; i < lines.length; i++) {
    if (used.has(i)) {
      inSection = false;
      continue;
    }
    let line = lines[i].replace(BULLET, '').trim();
    if (!line) continue;

    if (SECTION_LABEL.test(line)) {
      hasLabel = true;
      inSection = true;
      continue;
    }
    const prefixed = SECTION_PREFIX.exec(line);
    if (prefixed && !HYMN_N_LABEL.test(line)) {
      hasLabel = true;
      inSection = true;
      line = prefixed[1].trim();
      if (HYMNS_ALL_CHOSEN.test(line) || (/^hymns?\b/i.test(line) && TO_BE_CHOSEN.test(line))) {
        entries.push({ slot: null, kind: 'all-info', index: i });
        continue;
      }
    }
    if (NON_HYMN_LABEL.test(line)) {
      inSection = false;
      continue;
    }
    if (HYMNS_ALL_CHOSEN.test(line)) {
      hasLabel = true;
      entries.push({ slot: null, kind: 'all-info', index: i });
      continue;
    }

    let slot = null;
    let body = line;
    let labelled = false;
    for (const [re, name] of NAMED_SLOT_LABELS) {
      const m = re.exec(line);
      if (m) {
        slot = name;
        body = line.slice(m[0].length);
        labelled = true;
        break;
      }
    }
    if (!labelled) {
      const m = HYMN_N_LABEL.exec(line);
      if (m) {
        slot = SLOT_BY_NUMBER[m[1]];
        body = line.slice(m[0].length);
        labelled = true;
      }
    }
    if (labelled) {
      hasLabel = true;
      inSection = true;
      if (TO_BE_CHOSEN.test(body)) {
        entries.push({ slot, kind: 'info', index: i });
        continue;
      }
      const parsed = parseHymnText(body, { allowBareTitle: true });
      if (parsed) entries.push({ slot, kind: 'hymn', parsed, index: i });
      continue;
    }

    // A generic "Label: value" line that is not a hymn label ends a hymn list.
    if (/^[A-Za-z' ]{2,30}:\s/.test(line) && !/^#?\d/.test(line)) {
      inSection = false;
      continue;
    }
    const parsed = parseHymnText(line, { allowBareTitle: inSection });
    // "If #284 isn't familiar, please use / #545 ... instead": a backup for
    // another hymn, not a hymn of its own. It is kept to flag that hymn.
    if (parsed && ALTERNATIVE.test(line)) {
      const context = `${lines[i - 1] ?? ''} ${line}`;
      const refersTo = [...context.matchAll(/#\s*(\d{1,3})\b/g)].map((m) => Number(m[1])).find((n) => n !== parsed.number) ?? null;
      entries.push({ slot: null, kind: 'alternative', parsed, refersTo, index: i });
      continue;
    }
    if (parsed && (parsed.number != null || inSection)) {
      entries.push({ slot: null, kind: 'hymn', parsed, index: i });
    } else {
      inSection = false;
    }
  }
  return { entries, hasLabel };
}

function readSabbath(parsedEmail, bodyLines, forwardedSubjects) {
  const ref = parsedEmail.date ? new Date(parsedEmail.date) : new Date();
  const reference = Number.isNaN(ref.getTime()) ? new Date() : ref;
  const candidates = [parsedEmail.subject, ...forwardedSubjects, ...bodyLines];
  for (const text of candidates) {
    if (!text) continue;
    const found = parseLooseDate(text, reference);
    if (found) return found;
  }
  return null;
}

const EMPTY = () => ({
  isWorship: false,
  sabbathDate: null,
  hymns: { postOffering: null, beforeSermon: null, closing: null },
  childrensStory: null,
  flags: {},
  sourceLines: [],
  notes: [],
});

export function readWorshipEmail(parsedEmail, matcher) {
  const result = EMPTY();
  const { lines, forwardedSubjects } = clean((parsedEmail?.text ?? []).map((l) => normaliseLine(l)));

  const used = new Set();
  const story = readStory(lines, used);
  const storyLineIdx = new Set(used);
  const { entries, hasLabel } = collectHymnEntries(lines, used);

  const hymnEntries = entries.filter((e) => e.kind === 'hymn');
  result.isWorship = hasLabel || hymnEntries.length >= 2 || story != null || entries.some((e) => e.kind === 'info' || e.kind === 'all-info');
  if (!result.isWorship) return result;

  const flags = result.flags;
  const addFlag = (path, flag) => {
    (flags[path] ??= []).push(flag);
  };
  const sourceIdx = new Set(storyLineIdx);

  // Slots. Everything "to be chosen" first, then labelled hymns, then the
  // unlabelled ones fill the free slots in order.
  const claimed = new Set();
  const slotValue = {};
  const allChosen = entries.some((e) => e.kind === 'all-info');
  if (allChosen) {
    for (const slot of SLOTS) {
      claimed.add(slot);
      addFlag(`hymns.${slot}`, info());
    }
    for (const e of entries) if (e.kind === 'all-info') sourceIdx.add(e.index);
  }
  for (const e of entries) {
    if (e.slot == null) continue;
    if (e.kind === 'info') {
      if (!claimed.has(e.slot)) addFlag(`hymns.${e.slot}`, info());
      claimed.add(e.slot);
      sourceIdx.add(e.index);
    }
  }
  const resolveInto = (slot, parsed, index) => {
    const r = matcher.resolveHymn({ number: parsed.number, title: parsed.title });
    slotValue[slot] = { number: r.number, title: r.title };
    for (const f of r.flags) addFlag(`hymns.${slot}`, f);
    sourceIdx.add(index);
  };
  let counted = 0;
  for (const e of hymnEntries) {
    if (e.slot == null) continue;
    counted += 1;
    if (slotValue[e.slot]) continue; // a repeated label: the first one wins
    // An explicit hymn replaces a blanket "music team will choose".
    if (allChosen && claimed.has(e.slot) && flags[`hymns.${e.slot}`]) delete flags[`hymns.${e.slot}`];
    claimed.add(e.slot);
    resolveInto(e.slot, e.parsed, e.index);
  }
  let free = SLOTS.filter((s) => !claimed.has(s) && !slotValue[s]);
  for (const e of hymnEntries) {
    if (e.slot != null) continue;
    counted += 1;
    const slot = free.shift();
    if (slot) {
      claimed.add(slot);
      resolveInto(slot, e.parsed, e.index);
    }
  }

  const infoSlots = SLOTS.filter((s) => claimed.has(s) && !slotValue[s]).length;
  const total = counted + infoSlots;
  if (total !== 3 && !allChosen) addFlag('hymns', { kind: 'uncertain', text: `Found ${counted} hymns — check` });
  for (const slot of SLOTS) result.hymns[slot] = slotValue[slot] ?? null;

  // A backup hymn flags the hymn it would replace, and never takes a slot.
  for (const e of entries) {
    if (e.kind !== 'alternative') continue;
    const r = matcher.resolveHymn({ number: e.parsed.number, title: e.parsed.title });
    const label = [r.number != null ? `#${r.number}` : '', r.title ?? e.parsed.title ?? ''].join(' ').trim();
    const slot = SLOTS.find((s) => e.refersTo != null && slotValue[s]?.number === e.refersTo);
    addFlag(slot ? `hymns.${slot}` : 'hymns', { kind: 'uncertain', text: `Email offers ${label} as a backup${slot ? ' for this hymn' : ''} — check` });
    sourceIdx.add(e.index);
  }

  // Children's story (R13).
  const s = storyFlag(story);
  result.childrensStory = s.value;
  if (s.flag) addFlag('childrensStory', s.flag);

  result.sabbathDate = readSabbath(parsedEmail ?? {}, lines.filter((l) => !HEADER_FIELD.test(l)), forwardedSubjects);
  result.sourceLines = [...sourceIdx].sort((a, b) => a - b).map((i) => lines[i]);
  return result;
}
