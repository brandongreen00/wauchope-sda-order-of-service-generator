import { describe, it, expect, vi, afterEach } from 'vitest';
import { blobToBase64, fetchSendConfig, sendFromApp, sharePdf, shareOrDownload, errorText } from '../../src/send/client.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const pdfBlob = () => new Blob(['%PDF-1.4 hello'], { type: 'application/pdf' });

afterEach(() => vi.restoreAllMocks());

describe('fetchSendConfig', () => {
  it('reads /api/me same-origin, without following redirects', async () => {
    const fetchImpl = vi.fn(async () => json({ email: 'me@example.org', send: { enabled: true, defaultRecipients: ['a@example.org', 3] } }));
    expect(await fetchSendConfig({ base: '/', fetchImpl })).toEqual({ email: 'me@example.org', enabled: true, defaultRecipients: ['a@example.org'] });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/api/me');
    expect(init).toMatchObject({ redirect: 'manual', credentials: 'same-origin' });
  });
  it('treats any failure as sending off', async () => {
    const off = { email: '', enabled: false, defaultRecipients: [] };
    expect(await fetchSendConfig({ fetchImpl: async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } }) })).toEqual(off);
    expect(await fetchSendConfig({ fetchImpl: async () => json({ error: 'x' }, 401) })).toEqual(off);
    expect(await fetchSendConfig({ fetchImpl: async () => { throw new TypeError('offline'); } })).toEqual(off);
  });
});

describe('sendFromApp', () => {
  const args = (fetchImpl) => ({ base: '/', blob: pdfBlob(), to: ['a@example.org'], replyTo: 'me@example.org', name: 'Sam', date: '2026-12-19', idempotencyKey: 'key-12345678', fetchImpl });

  it('posts the PDF as base64 JSON and reports the count', async () => {
    const fetchImpl = vi.fn(async () => json({ ok: true, id: 'x', sent: 1 }));
    expect(await sendFromApp(args(fetchImpl))).toEqual({ ok: true, sent: 1 });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/api/send');
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } });
    const body = JSON.parse(init.body);
    expect(body).toEqual({ to: ['a@example.org'], replyTo: 'me@example.org', name: 'Sam', date: '2026-12-19', pdf: btoa('%PDF-1.4 hello'), idempotencyKey: 'key-12345678' });
  });

  it('passes the server’s error code on, and names sign-out and network failures', async () => {
    expect(await sendFromApp(args(async () => json({ error: 'daily_limit' }, 429)))).toEqual({ ok: false, error: 'daily_limit' });
    expect(await sendFromApp(args(async () => json({ error: 'signed_out' }, 401)))).toEqual({ ok: false, error: 'signed_out' });
    expect(await sendFromApp(args(async () => ({ type: 'opaqueredirect', status: 0, ok: false, headers: new Headers() })))).toEqual({ ok: false, error: 'signed_out' });
    expect(await sendFromApp(args(async () => new Response('<html>login</html>', { status: 200, headers: { 'Content-Type': 'text/html' } })))).toEqual({ ok: false, error: 'signed_out' });
    expect(await sendFromApp(args(async () => { throw new TypeError('offline'); }))).toEqual({ ok: false, error: 'network' });
    expect(await sendFromApp(args(async () => new Response('bad gateway', { status: 502 })))).toEqual({ ok: false, error: 'send_failed' });
  });

  it('has words for every error, and a fallback', () => {
    expect(errorText('daily_limit')).toMatch(/limit/);
    expect(errorText('something_new')).toBe(errorText('send_failed'));
  });
});

describe('blobToBase64', () => {
  it('round-trips bytes, including a large file', async () => {
    const bytes = new Uint8Array(100000).map((_, i) => (i * 7) % 256);
    const b64 = await blobToBase64(new Blob([bytes]));
    expect(Buffer.from(b64, 'base64').equals(Buffer.from(bytes))).toBe(true);
  });
});

describe('sharing', () => {
  const nav = (over = {}) => ({ canShare: vi.fn(() => true), share: vi.fn(async () => {}), ...over });
  const err = (name) => Object.assign(new Error(name), { name });

  it('checks canShare with the PDF file, then shares it', async () => {
    const n = nav();
    expect(await sharePdf({ blob: pdfBlob(), fileName: 'Order.pdf', title: 'Order of Service', nav: n })).toBe('shared');
    const file = n.canShare.mock.calls[0][0].files[0];
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe('Order.pdf');
    expect(file.type).toBe('application/pdf');
    expect(n.share).toHaveBeenCalledWith({ files: [file], title: 'Order of Service' });
  });

  it('says why it did not share', async () => {
    const go = (n) => sharePdf({ blob: pdfBlob(), fileName: 'a.pdf', nav: n });
    expect(await go({})).toBe('unsupported');
    expect(await go(nav({ canShare: () => false }))).toBe('unsupported');
    expect(await go(nav({ share: async () => { throw err('AbortError'); } }))).toBe('cancelled');
    expect(await go(nav({ share: async () => { throw err('NotAllowedError'); } }))).toBe('needs-tap');
    expect(await go(nav({ share: async () => { throw err('DataError'); } }))).toBe('failed');
  });

  it('downloads when sharing is not possible', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const a = { click: vi.fn() };
    const doc = { createElement: vi.fn(() => a), body: { appendChild: vi.fn(), removeChild: vi.fn() } };
    expect(await shareOrDownload({ blob: pdfBlob(), fileName: 'a.pdf', nav: {}, doc })).toBe('downloaded');
    expect(a.download).toBe('a.pdf');
    expect(a.click).toHaveBeenCalled();
    const n = nav();
    expect(await shareOrDownload({ blob: pdfBlob(), fileName: 'a.pdf', nav: n, doc })).toBe('shared');
    expect(a.click).toHaveBeenCalledTimes(1);
  });
});
