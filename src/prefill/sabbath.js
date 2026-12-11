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
