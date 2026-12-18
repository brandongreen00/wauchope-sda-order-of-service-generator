// The one-off first load of the hymn history: reads a folder of old Order of
// Service PDFs and writes the history document plus a report for the owner.
//
//   npm run history:build -- <folder> [--existing <history.json>]
//
// The folder (kept outside the repo) holds manifest.json, an array of
// { file, originalName, emailDate, messageId }, and the PDFs in pdfs/<file>.
// Only <folder>/history.json and <folder>/report.md are written. With
// --existing, the weeks already in that document (saved from the app) win
// over the same weeks read from a PDF, so the load can be re-run safely.

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createMatcher } from '../../src/prefill/hymnal.js';
import { extractPdf } from './extract.mjs';
import { parseService } from './parse.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86400000;
const MAX_TITLE = 100;
const SLOTS = new Set(['pw', 'kids', 'invocational', 'postOffering', 'beforeSermon', 'closing']);

const dayNumber = (iso) => {
  const m = ISO_RE.exec(iso);
  return m ? Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / MS_PER_DAY) : null;
};
const isoOf = (day) => new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
const weekday = (iso) => new Date(dayNumber(iso) * MS_PER_DAY).getUTCDay(); // 6 = Saturday
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const emailTime = (e) => {
  const t = Date.parse(e?.emailDate ?? '');
  return Number.isFinite(t) ? t : -Infinity;
};

// The songs of a service as stored: { slot, number|null, title }.
function cleanSongs(songs) {
  return songs
    .filter((s) => SLOTS.has(s.slot))
    .map((s) => ({
      slot: s.slot,
      number: Number.isInteger(s.number) && s.number >= 1 && s.number <= 695 ? s.number : null,
      title: String(s.title ?? '').trim().slice(0, MAX_TITLE).trim(),
    }))
    .filter((s) => s.number != null || s.title);
}

// Reads one PDF entry's text into a parsed service, falling back to the
// whole page (repeats removed) when the left half holds no songs.
function readEntry(entry, matcher) {
  const meta = { fileName: entry.originalName || entry.file, emailDate: entry.emailDate, matcher };
  let parsed = parseService(entry.left ?? [], meta);
  let fallback = false;
  if (parsed.songs.length === 0 && (entry.whole ?? []).length > 0) {
    const whole = parseService(entry.whole, meta);
    if (whole.songs.length > 0) {
      parsed = whole;
      fallback = true;
    }
  }
  return { parsed, fallback };
}

// Pure: PDF entries (manifest fields plus the extractor's { left, whole,
// hasText } or an `error`) and an optional existing document into
// { doc, report, summary }.
export function buildHistory({ entries, existing = null, matcher, now = new Date() }) {
  const skipped = []; // { entry, reason }
  const candidates = []; // { entry, parsed, fallback }

  entries.forEach((entry, order) => {
    if (entry.error) return skipped.push({ entry, reason: `could not be read (${entry.error})` });
    if (entry.hasText === false) return skipped.push({ entry, reason: 'has no text in it (a scanned image?)' });
    const { parsed, fallback } = readEntry(entry, matcher);
    if (!parsed.date) {
      const hint = parsed.fileDate ? `; its file name says ${parsed.fileDate}` : '';
      return skipped.push({ entry, reason: `has no readable service date in its header${hint}` });
    }
    if (parsed.songs.length === 0) return skipped.push({ entry, reason: `has no songs (service ${parsed.date})` });
    candidates.push({ entry, parsed, fallback, order });
  });

  // One service per Sabbath: the later email wins (manifest order breaks a tie).
  const byDate = new Map();
  for (const c of candidates) {
    const best = byDate.get(c.parsed.date);
    if (!best || emailTime(c.entry) > emailTime(best.entry) || (emailTime(c.entry) === emailTime(best.entry) && c.order > best.order)) {
      if (best) skipped.push({ entry: best.entry, reason: `replaced by a later email for ${c.parsed.date}` });
      byDate.set(c.parsed.date, c);
    } else {
      skipped.push({ entry: c.entry, reason: `replaced by a later email for ${c.parsed.date}` });
    }
  }

  // Weeks already saved (from the app or an earlier load) win.
  const kept = {};
  const existingServices = existing && typeof existing === 'object' && existing.services && typeof existing.services === 'object' ? existing.services : {};
  for (const [date, songs] of Object.entries(existingServices)) {
    if (dayNumber(date) != null && Array.isArray(songs)) kept[date] = songs;
  }
  const keptOver = []; // PDF dates the existing document already had
  const services = { ...kept };
  const used = [];
  for (const [date, c] of byDate) {
    if (kept[date]) {
      keptOver.push({ date, entry: c.entry });
      continue;
    }
    services[date] = cleanSongs(c.parsed.songs);
    used.push(c);
  }
  const sortedServices = {};
  for (const date of Object.keys(services).sort()) sortedServices[date] = services[date];
  const doc = { v: 1, services: sortedServices, updatedAt: now.toISOString() };

  // ---- report ---------------------------------------------------------------
  const dates = Object.keys(sortedServices);
  const pdfDates = used.map((c) => c.parsed.date).sort();
  const lineProblems = (kind) =>
    used
      .slice()
      .sort((a, b) => (a.parsed.date < b.parsed.date ? -1 : 1))
      .flatMap((c) => c.parsed.problems.filter((p) => p.kind === kind).map((p) => ({ ...p, date: c.parsed.date, entry: c.entry })));
  const unreadable = lineProblems('unreadable');
  const disagree = lineProblems('disagree');
  const outside = lineProblems('out-of-hymnal');
  const items = lineProblems('item');
  const recordings = lineProblems('recording');
  const tooMany = lineProblems('too-many');
  const fileDates = candidates
    .flatMap((c) => c.parsed.problems.filter((p) => p.kind === 'file-date').map((p) => ({ ...p, entry: c.entry })))
    .sort((a, b) => (a.headerDate < b.headerDate ? -1 : 1));
  const fallbacks = used.filter((c) => c.fallback);
  const nonSaturday = dates.filter((d) => weekday(d) !== 6);

  const missing = [];
  if (dates.length > 0) {
    const first = dayNumber(dates[0]);
    const last = dayNumber(dates[dates.length - 1]);
    const have = new Set(dates);
    let sat = first + ((6 - weekday(dates[0]) + 7) % 7);
    for (; sat <= last; sat += 7) {
      const iso = isoOf(sat);
      if (have.has(iso)) continue;
      const near = dates.filter((d) => Math.abs(dayNumber(d) - sat) <= 3 && weekday(d) !== 6);
      missing.push({ iso, near });
    }
  }

  const summary = {
    pdfs: entries.length,
    servicesFromPdfs: used.length,
    servicesKeptFromExisting: Object.keys(kept).length,
    services: dates.length,
    firstDate: dates[0] ?? null,
    lastDate: dates[dates.length - 1] ?? null,
    pdfFirstDate: pdfDates[0] ?? null,
    pdfLastDate: pdfDates[pdfDates.length - 1] ?? null,
    weeksWithNoPdf: missing.length,
    skipped: skipped.length,
    unreadable: unreadable.length,
    disagreements: disagree.length,
    outOfHymnal: outside.length,
    nonSaturday: nonSaturday.length,
    fallback: fallbacks.length,
    fileDateDiffers: fileDates.length,
    itemsWithNoSong: items.length,
    recordings: recordings.length,
  };

  const q = (line) => '`' + String(line ?? '').replace(/`/g, "'") + '`';
  const name = (e) => `${e.file}${e.originalName ? ` ("${e.originalName}")` : ''}`;
  const out = [];
  const section = (title, rows, empty = 'None.') => {
    out.push('', `## ${title}`, '');
    if (rows.length === 0) out.push(empty);
    else out.push(...rows.map((r) => `- ${r}`));
  };

  out.push('# Hymn history first load: report', '', `Built ${now.toISOString()}. This report is for the owner only; keep it outside the repo.`);
  out.push('', '## Summary', '');
  out.push(
    `- PDFs listed in the manifest: ${summary.pdfs}`,
    `- Services read from PDFs: ${summary.servicesFromPdfs}${summary.pdfFirstDate ? ` (${summary.pdfFirstDate} to ${summary.pdfLastDate})` : ''}`,
    `- Services kept from the existing history: ${summary.servicesKeptFromExisting}`,
    `- Services in history.json: ${summary.services}${summary.firstDate ? ` (${summary.firstDate} to ${summary.lastDate})` : ''}`,
    `- Saturdays in that range with no service: ${summary.weeksWithNoPdf}`,
    `- PDFs not used: ${summary.skipped}`,
    `- Unreadable lines left out: ${summary.unreadable}`,
    `- Number and title disagree (song left out): ${summary.disagreements}`,
    `- Numbers outside the hymnal (title kept): ${summary.outOfHymnal}`,
    `- Services not on a Saturday: ${summary.nonSaturday}`,
    `- PDFs read with the whole-page fallback: ${summary.fallback}`,
    `- File name date differs from the header (header used): ${summary.fileDateDiffers}`,
    `- Hymn spots holding a special item, not a song: ${summary.itemsWithNoSong}`,
    `- Songs marked as recordings (kept): ${summary.recordings}`,
  );

  section(
    'Saturdays with no service',
    missing.map((m) => `${m.iso}${m.near.length ? ` (a service is dated ${m.near.map((d) => `${d}, a ${WEEKDAYS[weekday(d)]}`).join('; ')})` : ''}`),
  );
  section(
    'PDFs not used',
    skipped
      .slice()
      .sort((a, b) => (a.entry.file < b.entry.file ? -1 : 1))
      .map((s) => `${name(s.entry)}, email ${s.entry.emailDate ?? 'unknown'}: ${s.reason}`),
  );
  section(
    'Weeks kept from the existing history (the PDF was not used)',
    keptOver.sort((a, b) => (a.date < b.date ? -1 : 1)).map((k) => `${k.date}: ${name(k.entry)}`),
  );
  section('Unreadable lines (left out)', unreadable.map((p) => `${p.date}: ${q(p.line)}`));
  section(
    'Number and title disagree (song left out; only correctly numbered hymns are kept)',
    disagree.map((p) => `${p.date}: ${q(p.line)}: #${p.number} is "${p.hymnal}" in the hymnal`),
  );
  section(
    'Numbers outside the hymnal (stored by title only)',
    outside.map((p) => `${p.date}: ${p.number} "${p.title || '(no title)'}"${p.title ? '' : ' (left out: no title)'}`),
  );
  section(
    'Services not on a Saturday (kept)',
    nonSaturday.map((d) => `${d} is a ${WEEKDAYS[weekday(d)]}`),
  );
  section('PDFs read with the whole-page fallback', fallbacks.map((c) => `${c.parsed.date}: ${name(c.entry)}`));
  section(
    'File name date differs from the header (the header date was used)',
    fileDates.map((p) => `${name(p.entry)}: header ${p.headerDate}, file name ${p.fileDate}`),
  );
  section('Hymn spots holding a special item (no song stored)', items.map((p) => `${p.date}: ${q(p.line)}`));
  section('Songs marked as recordings (kept as sung)', recordings.map((p) => `${p.date}: ${q(p.line)}`));
  if (tooMany.length) section('Services cut to 20 songs', tooMany.map((p) => `${p.date}: ${p.count} songs found`));
  out.push('');

  return { doc, report: out.join('\n'), summary };
}

// Reads the folder, extracts every PDF and writes history.json and report.md.
export async function runBuild(folder, { existingPath = null, hymnal = null, now = new Date() } = {}) {
  const dir = resolve(folder);
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
  if (!Array.isArray(manifest)) throw new Error('manifest.json must be an array');
  const catalogue = hymnal ?? JSON.parse(await readFile(join(ROOT, 'public', 'hymns.json'), 'utf8'));
  const matcher = createMatcher(catalogue);
  const existing = existingPath ? JSON.parse(await readFile(resolve(existingPath), 'utf8')) : null;

  const entries = [];
  for (const item of manifest) {
    const entry = { file: item.file, originalName: item.originalName, emailDate: item.emailDate, messageId: item.messageId };
    try {
      if (typeof item.file !== 'string' || !item.file || /[\\/]|\.\./.test(item.file)) throw new Error('bad file name');
      const text = await extractPdf(await readFile(join(dir, 'pdfs', item.file)));
      Object.assign(entry, text);
    } catch (err) {
      entry.error = err?.code === 'ENOENT' ? 'file not found' : String(err?.message ?? err).slice(0, 120);
    }
    entries.push(entry);
  }

  const result = buildHistory({ entries, existing, matcher, now });
  await writeFile(join(dir, 'history.json'), `${JSON.stringify(result.doc, null, 2)}\n`, 'utf8');
  await writeFile(join(dir, 'report.md'), result.report, 'utf8');
  return result;
}

function parseArgs(argv) {
  const args = { folder: null, existingPath: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--existing') args.existingPath = argv[++i] ?? null;
    else if (!args.folder) args.folder = argv[i];
  }
  return args;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const { folder, existingPath } = parseArgs(process.argv.slice(2));
  if (!folder) {
    console.error('Usage: npm run history:build -- <folder> [--existing <history.json>]');
    process.exit(2);
  }
  runBuild(folder, { existingPath })
    .then(({ summary }) => {
      console.log(`Wrote ${join(resolve(folder), 'history.json')} and report.md`);
      for (const [k, v] of Object.entries(summary)) console.log(`  ${k}: ${v}`);
    })
    .catch((err) => {
      console.error(err?.message ?? err);
      process.exit(1);
    });
}
