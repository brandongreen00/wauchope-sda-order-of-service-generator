import { parseLooseDate } from './sabbath.js';

// Reads the roster blocks ("THIS WEEK - <date>", "NEXT WEEK - <date>") out of a
// parsed bulletin email (see mime.js) and returns the seven form fields for each.

const MAX_VALUE_CHARS = 80;

const BLOCK_HEADING = /^(this|next)\s+week\s*[-–—:]\s*(.*)$/i;
const BLOCK_END = /^at a glance\b/i;

// Label (lower-case, apostrophes removed, spaces collapsed) -> form path.
const LABELS = new Map([
  ['audio/visual', 'people.av'],
  ['studio/visual', 'people.av'],
  ['a/v', 'people.av'],
  ['av', 'people.av'],
  ['pianist', 'people.pianist'],
  ['music team', 'people.songTeam'],
  ['song team', 'people.songTeam'],
  ['front adult class leader', 'classes.frontOfChurch'],
  ['back adult class leader', 'classes.backOfChurch'],
  ['seekers study leader', 'classes.seekersHall'],
  ['3am study leader', 'classes.threeAngels'],
  ['3 angels study leader', 'classes.threeAngels'],
]);

export const BULLETIN_FIELDS = [...new Set(LABELS.values())];

const PLACEHOLDERS = new Set(['tba', 'tbc', 'musicians', '-', '?', 'n/a', '']);

function normaliseLabel(label) {
  return label
    .toLowerCase()
    .replace(/['‘’`]/g, '')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
}

function placeholderText(value) {
  const v = value.trim();
  if (v.toLowerCase() === 'musicians') return 'Bulletin says "Musicians" — no named pianist';
  if (v === '') return 'Bulletin has no name here — check';
  return `Bulletin says "${v}" — check`;
}

function readBlock(lines, reference) {
  const fields = Object.fromEntries(BULLETIN_FIELDS.map((p) => [p, '']));
  const flags = {};
  const seen = new Set();
  for (const line of lines.slice(1)) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const path = LABELS.get(normaliseLabel(line.slice(0, colon)));
    if (!path || seen.has(path)) continue;
    seen.add(path);
    let value = line.slice(colon + 1).trim();
    const list = [];
    if (value.length > MAX_VALUE_CHARS) {
      value = value.slice(0, MAX_VALUE_CHARS).trim();
      list.push({ kind: 'truncated', text: `Cut to ${MAX_VALUE_CHARS} characters — check` });
    }
    if (PLACEHOLDERS.has(value.toLowerCase())) list.push({ kind: 'placeholder', text: placeholderText(value) });
    fields[path] = value;
    if (list.length) flags[path] = list;
  }
  for (const path of BULLETIN_FIELDS) {
    if (!seen.has(path)) flags[path] = [{ kind: 'placeholder', text: 'Not in the bulletin' }];
  }
  const heading = BLOCK_HEADING.exec(lines[0]);
  return { date: parseLooseDate(heading[2], reference), fields, flags };
}

// parsedEmail: the object from parseEmail. Returns { thisWeek, nextWeek } where
// thisWeek is null when the email has no THIS WEEK block (so nothing is invented).
export function readBulletin(parsedEmail) {
  const lines = parsedEmail?.text ?? [];
  const reference = parsedEmail?.date ? new Date(parsedEmail.date) : new Date();
  const blocks = { this: null, next: null };
  let current = null;
  for (const line of lines) {
    const heading = BLOCK_HEADING.exec(line);
    if (heading) {
      const which = heading[1].toLowerCase();
      current = blocks[which] ? null : (blocks[which] = [line]);
      continue;
    }
    if (BLOCK_END.test(line)) {
      current = null;
      continue;
    }
    if (current) current.push(line);
  }
  return {
    thisWeek: blocks.this ? readBlock(blocks.this, reference) : null,
    nextWeek: blocks.next ? readBlock(blocks.next, reference) : null,
  };
}
