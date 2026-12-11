// Pure header parsing helpers (no Workers APIs) so Node tests can import them.

/** The header section: everything before the first blank line (CRLF or LF). */
export function splitHeaderBlock(rawText) {
  const m = /\r?\n\r?\n/.exec(rawText);
  return m ? rawText.slice(0, m.index) : rawText;
}

/** Ordered [{ name, lname, value }]; folded continuation lines are joined with one space. */
export function parseHeaders(headerText) {
  const headers = [];
  for (const line of headerText.split(/\r?\n/)) {
    if (line === '') continue;
    if (/^[ \t]/.test(line)) {
      const last = headers[headers.length - 1];
      if (last) last.value = `${last.value} ${line.trim()}`.trim();
      continue;
    }
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const name = line.slice(0, i).trim();
    headers.push({ name, lname: name.toLowerCase(), value: line.slice(i + 1).trim() });
  }
  return headers;
}

/** Headers of a raw message: only the first 64 KiB is decoded (as latin1), then split and parsed. */
export function parseRawHeaders(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return parseHeaders(splitHeaderBlock(new TextDecoder('latin1').decode(view.subarray(0, 65536))));
}

/** Remove RFC 5322 comments (nested parens, quoted strings respected). */
function stripComments(s) {
  let out = '';
  let depth = 0;
  let inQuote = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (depth === 0 && inQuote) {
      out += c;
      if (c === '\\' && i + 1 < s.length) out += s[++i];
      else if (c === '"') inQuote = false;
      continue;
    }
    if (c === '\\' && i + 1 < s.length) {
      if (depth === 0) out += c + s[i + 1];
      i++;
    } else if (c === '(') depth++;
    else if (c === ')' && depth > 0) depth--;
    else if (depth === 0) {
      if (c === '"') inQuote = true;
      out += c;
    }
  }
  return out;
}

function propValue(text, key) {
  const m = new RegExp(`(?:^|[\\s;])${key}\\s*=\\s*("[^"]*"|[^\\s;]+)`, 'i').exec(text);
  return m ? m[1].replace(/^"|"$/g, '') : null;
}

/** Parsed view of the FIRST Authentication-Results header only, or null. */
export function firstAuthResults(headers) {
  const h = headers.find((x) => x.lname === 'authentication-results');
  if (!h) return null;
  const clean = stripComments(h.value);
  const parts = clean.split(';').map((p) => p.trim());
  const authservId = (parts[0] || '').split(/\s+/)[0] || '';
  const ar = { authservId, dkim: [], spf: null, dmarc: null, raw: h.value };
  for (const part of parts.slice(1)) {
    const m = /^([A-Za-z0-9-]+)\s*=\s*([A-Za-z0-9-]+)/.exec(part);
    if (!m) continue;
    const method = m[1].toLowerCase();
    const result = m[2].toLowerCase();
    if (method === 'dkim') {
      ar.dkim.push({ result, headerD: propValue(part, 'header\\.d'), headerS: propValue(part, 'header\\.s') });
    } else if (method === 'spf' && !ar.spf) {
      ar.spf = { result };
    } else if (method === 'dmarc' && !ar.dmarc) {
      ar.dmarc = { result, headerFrom: propValue(part, 'header\\.from') };
    }
  }
  return ar;
}

/** True only for the exact authserv-id mx.cloudflare.net. */
export function isCloudflareAuthserv(ar) {
  return !!ar && ar.authservId === 'mx.cloudflare.net';
}

/** Split on commas that are outside quotes and angle brackets. */
function splitAddressList(s) {
  const out = [];
  let cur = '';
  let inQuote = false;
  let angle = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuote) {
      cur += c;
      if (c === '\\' && i + 1 < s.length) cur += s[++i];
      else if (c === '"') inQuote = false;
      continue;
    }
    if (c === '"') inQuote = true;
    else if (c === '<') angle++;
    else if (c === '>' && angle > 0) angle--;
    if (c === ',' && angle === 0) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((p) => p.trim()).filter(Boolean);
}

/** { ok, address, reason }: exactly one From header holding exactly one address. */
export function parseFromHeader(headers) {
  const froms = headers.filter((h) => h.lname === 'from');
  if (froms.length === 0) return { ok: false, address: null, reason: 'no From header' };
  if (froms.length > 1) return { ok: false, address: null, reason: 'multiple From headers' };
  const value = stripComments(froms[0].value);
  const list = splitAddressList(value);
  if (list.length !== 1) return { ok: false, address: null, reason: list.length === 0 ? 'empty From' : 'multiple From addresses' };
  const item = list[0];
  let spec;
  // Look for an angle-addr outside any quoted display name.
  const noQuotes = item.replace(/"(?:[^"\\]|\\.)*"/g, '""');
  const am = /<([^<>]*)>/.exec(noQuotes);
  if (am) {
    if (/<[^<>]*>[\s\S]*</.test(noQuotes)) return { ok: false, address: null, reason: 'malformed From' };
    spec = am[1].trim();
  } else {
    spec = noQuotes.trim();
  }
  const at = spec.lastIndexOf('@');
  if (at <= 0 || at === spec.length - 1 || /[\s<>,;"]/.test(spec)) {
    return { ok: false, address: null, reason: 'no usable address' };
  }
  return { ok: true, address: `${spec.slice(0, at)}@${spec.slice(at + 1).toLowerCase()}`, reason: null };
}

/** Every d= value from DKIM-Signature headers, in order. */
export function dkimSignatureDomains(headers) {
  const out = [];
  for (const h of headers) {
    if (h.lname !== 'dkim-signature') continue;
    const m = /(?:^|;)\s*d\s*=\s*([^;\s]+)/i.exec(h.value);
    if (m) out.push(m[1].toLowerCase());
  }
  return out;
}
