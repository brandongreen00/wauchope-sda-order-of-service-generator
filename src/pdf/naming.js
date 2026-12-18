import { MONTHS } from '../data/keys.js';
import { yearForDayMonth } from '../prefill/sabbath.js';

/** The PDF's file name, as the download has always used. */
export function pdfFileName(date, now = new Date()) {
  const year = yearForDayMonth(date.day, date.month, now);
  return `Order of Service - ${date.day} ${date.month} ${year}.pdf`;
}

/** The service date as YYYY-MM-DD, or null when the day and month don't make a date. */
export function serviceDateIso(date, now = new Date()) {
  const m = MONTHS.findIndex((x) => x.toLowerCase() === String(date?.month ?? '').trim().toLowerCase());
  const d = Number(String(date?.day ?? '').trim());
  if (m < 0 || !Number.isInteger(d) || d < 1 || d > 31) return null;
  const y = yearForDayMonth(date.day, date.month, now);
  const check = new Date(Date.UTC(y, m, d));
  if (check.getUTCMonth() !== m) return null;
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
