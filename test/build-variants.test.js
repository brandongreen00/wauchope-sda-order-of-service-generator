// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { build } from 'vite';
import { mkdtempSync, rmSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '..', '..');
let tmp;
let pagesDir;
let cfDir;

async function buildInto(outDir, mode) {
  await build({
    root,
    configFile: join(root, 'vite.config.js'),
    mode,
    logLevel: 'silent',
    build: { outDir, emptyOutDir: true },
  });
}

function jsFiles(dir) {
  return readdirSync(join(dir, 'assets'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(join(dir, 'assets', f), 'utf8'));
}

describe('build variants', () => {
  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'osg-build-'));
    pagesDir = join(tmp, 'pages');
    cfDir = join(tmp, 'cf');
    await buildInto(pagesDir, 'production');
    await buildInto(cfDir, 'cf');
  }, 240000);

  afterAll(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  it('cf build references assets at the root', () => {
    const html = readFileSync(join(cfDir, 'index.html'), 'utf8');
    expect(html).toContain('"/assets/');
    expect(html).not.toContain('order-of-service-generator');
  });

  it('Pages build references assets under the Pages base', () => {
    const html = readFileSync(join(pagesDir, 'index.html'), 'utf8');
    expect(html).toContain('/wauchope-sda-order-of-service-generator/assets/');
  });

  it('Pages bundle has no /api/ string and no postal-mime', () => {
    for (const js of jsFiles(pagesDir)) {
      expect(js).not.toContain('/api/');
      expect(js).not.toContain('postal-mime');
    }
  });

  it('only the Cloudflare build has Send and its settings', () => {
    const MARKS = ['Share from phone', 'api/send', 'api/me', 'oos-send-settings', 'canShare'];
    for (const js of jsFiles(pagesDir)) for (const m of MARKS) expect(js).not.toContain(m);
    for (const m of MARKS) expect(jsFiles(cfDir).some((js) => js.includes(m))).toBe(true);
  });

  it('only the Cloudflare build has the Refresh button', () => {
    const REFRESH = 'Reading emails';
    for (const js of jsFiles(pagesDir)) expect(js).not.toContain(REFRESH);
    expect(jsFiles(cfDir).some((js) => js.includes(REFRESH))).toBe(true);
  });

  it('only the Cloudflare build is a Home Screen app (manifest, service worker, icons)', () => {
    const cfHtml = readFileSync(join(cfDir, 'index.html'), 'utf8');
    expect(cfHtml).toContain('<link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials">');
    expect(cfHtml).toContain('rel="apple-touch-icon"');
    for (const f of ['sw.js', 'manifest.webmanifest', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png']) {
      expect(existsSync(join(cfDir, f)), f).toBe(true);
    }
    const manifest = JSON.parse(readFileSync(join(cfDir, 'manifest.webmanifest'), 'utf8'));
    expect(manifest.display).toBe('standalone');

    const pagesHtml = readFileSync(join(pagesDir, 'index.html'), 'utf8');
    expect(pagesHtml).not.toContain('manifest');
    expect(pagesHtml).not.toContain('apple-touch-icon');
    for (const f of ['sw.js', 'manifest.webmanifest', 'icons']) expect(existsSync(join(pagesDir, f)), f).toBe(false);
  });

  it('only the Cloudflare build has the settings menu and notifications', () => {
    for (const js of jsFiles(pagesDir)) {
      for (const word of ['app-menu', 'api/notify', 'pushManager', 'Send test notification']) expect(js).not.toContain(word);
    }
    const cf = jsFiles(cfDir);
    expect(cf.some((js) => js.includes('app-menu'))).toBe(true);
    expect(cf.some((js) => js.includes('pushManager'))).toBe(true);
  });

  it('only the Cloudflare build has the hymn history client', () => {
    const MARK = 'api/history';
    for (const js of jsFiles(pagesDir)) expect(js).not.toContain(MARK);
    expect(jsFiles(cfDir).some((js) => js.includes(MARK))).toBe(true);
  });
});
