// Fails when a tracked (or not-yet-committed, non-ignored) file holds something that must stay private:
//   (a) an email address outside example.org / example.com / example.net,
//   (b) a raw .eml file outside test/fixtures/,
//   (c) a token from the denylist (real names and domains), whole-word and case-sensitive.
//
// The denylist comes from the PRIVACY_DENYLIST environment variable (comma- or
// newline-separated) or, if that is unset, from test/fixtures-private/denylist.txt.
// Denylist tokens are never printed: a match is reported as file:line only.
//
// Usage: node scripts/check-privacy.mjs   (npm run check:privacy)

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DENYLIST_FILE = 'test/fixtures-private/denylist.txt';

export const ALLOWED_DOMAINS = ['example.org', 'example.com', 'example.net'];
// Public Google system address named in the plan (Gmail forwarding confirmation).
export const ALLOWED_ADDRESSES = ['forwarding-noreply@google.com'];
export const EXCLUDED_FILES = ['package-lock.json'];
export const EML_HOME = 'test/fixtures/';

const EMAIL_RE = /[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})/g;

function isAllowedDomain(domain) {
  const d = domain.toLowerCase();
  return ALLOWED_DOMAINS.some((ok) => d === ok || d.endsWith(`.${ok}`));
}

/** Email addresses outside the example domains (one entry per occurrence). */
export function findEmailViolations(file, text) {
  const out = [];
  text.split(/\r\n|\n|\r/).forEach((line, i) => {
    for (const m of line.matchAll(EMAIL_RE)) {
      if (isAllowedDomain(m[1])) continue;
      if (ALLOWED_ADDRESSES.includes(m[0].toLowerCase())) continue;
      out.push({ file, line: i + 1, kind: 'email address outside example domains' });
    }
  });
  return out;
}

/** Any .eml outside test/fixtures/. */
export function findEmlViolations(files) {
  return files
    .filter((f) => f.toLowerCase().endsWith('.eml') && !f.startsWith(EML_HOME))
    .map((file) => ({ file, line: 1, kind: '.eml file outside test/fixtures/' }));
}

/** Split the denylist text (comma- or newline-separated) into trimmed tokens. Lines starting with # are comments. */
export function parseDenylist(raw) {
  const lines = String(raw ?? '').split(/\r?\n/).filter((l) => !l.trim().startsWith('#'));
  return [...new Set(lines.join('\n').split(/[\n,]/).map((t) => t.trim()).filter(Boolean))];
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whole-word, case-sensitive denylist matches. Never includes the token in its result. */
export function findDenylistViolations(file, text, tokens) {
  const out = [];
  if (!tokens.length) return out;
  const res = tokens.map(
    (t) => new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(t)}(?![\\p{L}\\p{N}_])`, 'u'),
  );
  text.split(/\r\n|\n|\r/).forEach((line, i) => {
    if (res.some((re) => re.test(line))) {
      out.push({ file, line: i + 1, kind: 'denylisted token' });
    }
  });
  return out;
}

/** Runs every check over { path: text } and returns the violations. */
export function checkFiles(contents, tokens = []) {
  const files = Object.keys(contents);
  const out = [...findEmlViolations(files)];
  for (const file of files) {
    out.push(...findEmailViolations(file, contents[file]));
    out.push(...findDenylistViolations(file, contents[file], tokens));
  }
  return out;
}

export function formatViolation(v) {
  return `${v.file}:${v.line}  ${v.kind}`;
}

function loadDenylist() {
  const env = process.env.PRIVACY_DENYLIST;
  if (env && env.trim()) return parseDenylist(env);
  const file = resolve(ROOT, DENYLIST_FILE);
  if (existsSync(file)) return parseDenylist(readFileSync(file, 'utf8'));
  return null;
}

function trackedFiles() {
  const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
  return out
    .toString('utf8')
    .split('\0')
    .filter((f) => f && !EXCLUDED_FILES.includes(f) && existsSync(resolve(ROOT, f)));
}

function main() {
  const tokens = loadDenylist();
  if (tokens === null) {
    console.log('denylist not available (fork PR?) — generic checks only');
  }
  const contents = {};
  for (const f of trackedFiles()) {
    const buf = readFileSync(resolve(ROOT, f));
    if (buf.includes(0)) continue; // binary file
    contents[f] = buf.toString('utf8');
  }
  const violations = checkFiles(contents, tokens ?? []);
  if (violations.length) {
    console.error('Privacy check failed:');
    for (const v of violations) console.error(`  ${formatViolation(v)}`);
    process.exit(1);
  }
  console.log(`Privacy check passed (${Object.keys(contents).length} files).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
