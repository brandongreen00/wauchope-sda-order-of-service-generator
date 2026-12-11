import { MONTHS } from '../data/keys.js';

const SYDNEY = 'Australia/Sydney';
const MS_PER_DAY = 86400000;

const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: SYDNEY,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
});

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// The calendar date in Sydney at the instant `now`, never the device's zone.
// Returns { year, month (1-12), day, weekday (0 = Sunday ... 6 = Saturday) }.
export function sydneyDateParts(now = new Date()) {
  const out = {};
  for (const p of partsFormat.formatToParts(now)) out[p.type] = p.value;
  return {
    year: Number(out.year),
    month: Number(out.month),
    day: Number(out.day),
    weekday: WEEKDAYS.indexOf(out.weekday),
  };
}

// Pure calendar arithmetic: whole days since the epoch for a y/m/d date.
function dayNumber(year, month, day) {
  return Math.round(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

function fromDayNumber(n) {
  const d = new Date(n * MS_PER_DAY);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

const pad = (n) => String(n).padStart(2, '0');

// The Sabbath (Saturday) in Sydney: today if it is Saturday there, else the next one.
export function comingSabbath(now = new Date()) {
  const today = sydneyDateParts(now);
  const ahead = (6 - today.weekday + 7) % 7;
  const s = fromDayNumber(dayNumber(today.year, today.month, today.day) + ahead);
  return {
    iso: `${s.year}-${pad(s.month)}-${pad(s.day)}`,
    day: String(s.day),
    month: MONTHS[s.month - 1],
    year: s.year,
  };
}

// The year that puts a form's day + month nearest to today in Sydney, so a
// January date typed in December is next year and a December date in January
// is last year. Falls back to the current Sydney year if the fields don't parse.
export function yearForDayMonth(day, month, now = new Date()) {
  const today = sydneyDateParts(now);
  const monthIndex = MONTHS.findIndex((m) => m.toLowerCase() === String(month ?? '').trim().toLowerCase());
  const dayNum = Number(String(day ?? '').trim());
  if (monthIndex < 0 || !Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) return today.year;
  const todayN = dayNumber(today.year, today.month, today.day);
  let best = today.year;
  let bestDiff = Infinity;
  for (const y of [today.year - 1, today.year, today.year + 1]) {
    const diff = Math.abs(dayNumber(y, monthIndex + 1, dayNum) - todayN);
    if (diff < bestDiff) {
      best = y;
      bestDiff = diff;
    }
  }
  return best;
}

const MONTH_WORDS = [
  ['jan', 'january'], ['feb', 'february'], ['mar', 'march'], ['apr', 'april'], ['may', 'may'], ['jun', 'june'],
  ['jul', 'july'], ['aug', 'august'], ['sep', 'september', 'sept'], ['oct', 'october'], ['nov', 'november'], ['dec', 'december'],
];
const MONTH_ALT = MONTH_WORDS.flat().sort((a, b) => b.length - a.length).join('|');
const MONTH_RE = new RegExp(String.raw`(?<![a-z])(${MONTH_ALT})\.?(?![a-z])`, 'i');
const ORDINAL = '(?:st|nd|rd|th)?';

function monthNumber(word) {
  const w = word.toLowerCase();
  return MONTH_WORDS.findIndex((names) => names.includes(w)) + 1;
}

function validDate(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

// Reads a date out of loose text: "December 12th", "12 December", "DEC 05",
// "26th September 2026", "Sabbath 12 December", "12/12/2026" (d/m/yyyy).
// Without a year, the year that puts the date nearest `referenceDate` is used
// (a January date seen in December is next year). Returns { iso, year, month, day }
// (month 1-12) or null.
export function parseLooseDate(text, referenceDate = new Date()) {
  const s = String(text ?? '');
  const ref = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
  let day;
  let month;
  let year = null;

  const numeric = s.match(/(?<!\d)(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?!\d)/);
  if (numeric) {
    day = Number(numeric[1]);
    month = Number(numeric[2]);
    year = Number(numeric[3]);
    if (year < 100) year += 2000;
  } else {
    const m = MONTH_RE.exec(s);
    if (!m) return null;
    month = monthNumber(m[1]);
    const before = s.slice(0, m.index);
    const after = s.slice(m.index + m[0].length);
    const dayAfter = after.match(new RegExp(String.raw`^[\s,.-]*(\d{1,2})${ORDINAL}(?!\d)`, 'i'));
    const dayBefore = before.match(new RegExp(String.raw`(?<!\d)(\d{1,2})${ORDINAL}(?:\s+of)?[\s,.-]*$`, 'i'));
    const picked = dayAfter ?? dayBefore;
    if (!picked) return null;
    day = Number(picked[1]);
    const yearMatch = (dayAfter ? after.slice(dayAfter[0].length) : after).match(/(?<!\d)(20\d{2})(?!\d)/);
    if (yearMatch) year = Number(yearMatch[1]);
  }

  if (!(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) return null;
  if (year == null) year = yearForDayMonth(day, MONTHS[month - 1], ref);
  if (!validDate(year, month, day)) return null;
  return { iso: `${year}-${pad(month)}-${pad(day)}`, year, month, day };
}
