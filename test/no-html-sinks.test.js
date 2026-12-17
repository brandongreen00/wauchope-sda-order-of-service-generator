import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Email-derived text must only ever reach the page as React text nodes.
const SRC = resolve(fileURLToPath(import.meta.url), '..', '..', 'src');
const SINKS = [
  ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML/],
  ['innerHTML', /\.innerHTML|\binnerHTML\b/],
  ['outerHTML', /\bouterHTML\b/],
  ['insertAdjacentHTML', /insertAdjacentHTML/],
  ['document.write', /document\.write\s*\(/],
  ['eval', /\beval\s*\(/],
  ['new Function', /new\s+Function\s*\(/],
];

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(js|jsx|mjs)$/.test(name) ? [p] : [];
  });
}

describe('no HTML sinks in src/', () => {
  const all = files(SRC);
  it('scans the source tree', () => {
    expect(all.length).toBeGreaterThan(10);
  });
  for (const [name, re] of SINKS) {
    it(`never uses ${name}`, () => {
      const hits = all.filter((f) => re.test(readFileSync(f, 'utf8'))).map((f) => f.slice(SRC.length + 1));
      expect(hits).toEqual([]);
    });
  }
});
