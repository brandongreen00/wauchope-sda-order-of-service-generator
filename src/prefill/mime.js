import PostalMime from 'postal-mime';

// Turns a raw email into plain strings. Nothing here returns markup or DOM nodes,
// and the parsed HTML lives only in an inert DOMParser document.

const MAX_LINE_CHARS = 200;
const MAX_LINES = 5000;
const MAX_FORWARD_DEPTH = 2;
const MAX_ATTACHMENTS = 10;

// Zero-width and joiner-type characters are removed; no-break spaces become spaces.
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF\u034F]/g;
const SPACE_LIKE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
const BIDI = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/g;
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;

export function normaliseLine(s) {
  let out = String(s ?? '')
    .replace(SPACE_LIKE, ' ')
    .replace(ZERO_WIDTH, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(BIDI, '')
    .replace(CONTROLS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (out.length > MAX_LINE_CHARS) out = out.slice(0, MAX_LINE_CHARS).trim();
  return out;
}

const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'TEMPLATE', 'NOSCRIPT', 'META', 'LINK', 'OBJECT', 'EMBED', 'IFRAME', 'SVG']);
const BLOCK_TAGS = new Set([
  'P', 'DIV', 'BR', 'TR', 'LI', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'TBODY', 'THEAD', 'TFOOT',
  'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'BLOCKQUOTE', 'PRE', 'HR', 'CENTER', 'DL', 'DT', 'DD',
]);
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all|(?:^|;)\s*(?:max-height|height|font-size)\s*:\s*0(?:px|pt|em)?\s*(?:;|$)/i;

function isHidden(el) {
  if (el.hasAttribute('hidden')) return true;
  const style = el.getAttribute('style');
  if (style && HIDDEN_STYLE.test(style)) return true;
  const cls = el.getAttribute('class');
  if (cls && /preheader|preview-?text|mso-hide/i.test(cls)) return true;
  return false;
}

// Plain-text lines from an HTML string. Block elements and <br> break lines;
// table cells are joined with a space.
export function htmlToLines(html) {
  const doc = new DOMParser().parseFromString(String(html ?? ''), 'text/html');
  const parts = [];
  const walk = (node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        parts.push(child.nodeValue);
      } else if (child.nodeType === 1) {
        const tag = child.tagName.toUpperCase();
        if (DROP_TAGS.has(tag) || isHidden(child)) continue;
        const block = BLOCK_TAGS.has(tag);
        if (block) parts.push('\n');
        else if (tag === 'TD' || tag === 'TH') parts.push(' ');
        walk(child);
        if (block) parts.push('\n');
        else if (tag === 'TD' || tag === 'TH') parts.push(' ');
      }
    }
  };
  if (doc.body) walk(doc.body);
  return textToLines(parts.join(''));
}

function textToLines(text) {
  const lines = [];
  for (const raw of String(text ?? '').split(/\r\n|\r|\n|\u2028|\u2029/)) {
    const line = normaliseLine(raw);
    if (line) lines.push(line);
    if (lines.length >= MAX_LINES) break;
  }
  return lines;
}

function toIso(date) {
  if (!date) return null;
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const asBytes = (raw) => (typeof raw === 'string' ? new TextEncoder().encode(raw) : raw);

async function parseOnce(raw) {
  return PostalMime.parse(asBytes(raw), {
    forceRfc822Attachments: true,
    maxRfc822NestingDepth: 0,
    attachmentEncoding: 'arraybuffer',
  });
}

function innerMessage(parsed) {
  const candidates = (parsed.attachments ?? []).slice(0, MAX_ATTACHMENTS);
  return candidates.find((a) => String(a.mimeType ?? '').toLowerCase() === 'message/rfc822' && a.content) ?? null;
}

export async function parseEmail(raw) {
  let parsed = await parseOnce(raw);
  let isAttachmentForward = false;
  for (let depth = 0; depth < MAX_FORWARD_DEPTH; depth++) {
    const inner = innerMessage(parsed);
    if (!inner) break;
    let next;
    try {
      next = await parseOnce(inner.content);
    } catch {
      break;
    }
    parsed = next;
    isAttachmentForward = true;
  }
  let lines = parsed.html ? htmlToLines(parsed.html) : [];
  if (!lines.length && parsed.text) lines = textToLines(parsed.text);
  return {
    from: parsed.from?.address ?? '',
    fromName: parsed.from?.name ?? '',
    subject: normaliseLine(parsed.subject ?? ''),
    date: toIso(parsed.date),
    messageId: parsed.messageId ?? '',
    text: lines,
    isAttachmentForward,
  };
}
