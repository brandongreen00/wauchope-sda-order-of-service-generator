// Reads the text lines of an Order of Service PDF with pdfjs-dist (legacy
// build, so it runs in Node). Used only by the one-off first load
// (scripts/hymn-history/build.mjs); never part of the app the browser loads.
//
// The printed sheet holds two identical copies side by side so it can be cut
// down the middle. Only the left copy is read: text that starts in the left
// half of the page. The whole page is read too (with exact repeat lines
// removed) so the builder can fall back to it when the left half holds no
// songs, for a sheet that is not laid out side by side.

// pdfjs-dist needs Promise.withResolvers (Node 22+); CI runs Node 20. Add it before
// pdfjs loads, so the import below is dynamic.
if (typeof Promise.withResolvers !== 'function') {
  Promise.withResolvers = function withResolvers() {
    let resolve;
    let reject;
    const promise = new this((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
}
let pdfjs = null;
const loadPdfjs = async () => (pdfjs ??= await import('pdfjs-dist/legacy/build/pdf.mjs'));

// Two text items whose baselines are this close (in points, scaled by the
// font size) are on the same printed line.
const SAME_LINE = 0.35;
// A horizontal gap wider than this share of the font size between two items
// on one line stands for a space (or a tab) that pdfjs did not emit.
const WORD_GAP = 0.15;

const fontSize = (item) => Math.abs(item.height || item.transform[3] || item.transform[0] || 10);

// Group positioned text items into printed lines, top of the page first.
// items: [{ str, x, y, width, size }]. Returns an array of strings.
export function itemsToLines(items) {
  const usable = items.filter((it) => it.str !== '');
  const sorted = usable.slice().sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - it.y) <= Math.max(1, SAME_LINE * Math.max(row.size, it.size))) {
      row.items.push(it);
      row.size = Math.max(row.size, it.size);
    } else {
      rows.push({ y: it.y, size: it.size, items: [it] });
    }
  }
  const lines = [];
  for (const row of rows) {
    const parts = row.items.slice().sort((a, b) => a.x - b.x);
    let text = '';
    let end = null;
    for (const it of parts) {
      const gap = end == null ? 0 : it.x - end;
      const size = it.size || row.size || 10;
      if (text && gap > WORD_GAP * size && !/\s$/.test(text) && !/^\s/.test(it.str)) text += ' ';
      text += it.str;
      end = Math.max(end ?? -Infinity, it.x + (it.width || 0));
    }
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean) lines.push(clean);
  }
  return lines;
}

// Lines in order with exact repeats removed (the second copy of a sheet).
export function dropRepeats(lines) {
  const seen = new Set();
  const out = [];
  for (const line of lines) {
    if (seen.has(line)) continue;
    seen.add(line);
    out.push(line);
  }
  return out;
}

// Reads one PDF (bytes) into { left, whole, pages, hasText }:
//   left  - the lines of the left copy, every page in order;
//   whole - every line of every page, exact repeats removed (the fallback);
//   hasText - false when the PDF holds no text at all (a scanned image).
export async function extractPdf(data) {
  const bytes = data instanceof Uint8Array && !Buffer.isBuffer(data) ? data : new Uint8Array(data);
  const { getDocument } = await loadPdfjs();
  const task = getDocument({ data: bytes, verbosity: 0, isEvalSupported: false, useSystemFonts: false });
  const doc = await task.promise;
  const pages = doc.numPages;
  const left = [];
  const whole = [];
  try {
    for (let p = 1; p <= pages; p += 1) {
      const page = await doc.getPage(p);
      const [x0, , x1] = page.view;
      const middle = x0 + (x1 - x0) / 2;
      const content = await page.getTextContent();
      const items = content.items
        .filter((it) => typeof it.str === 'string')
        .map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5], width: it.width, size: fontSize(it) }));
      left.push(...itemsToLines(items.filter((it) => it.x < middle)));
      whole.push(...itemsToLines(items));
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return { left, whole: dropRepeats(whole), pages, hasText: whole.length > 0 };
}
