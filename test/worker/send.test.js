import { describe, it, expect, vi, afterEach } from 'vitest';
import { createFetchHandler } from '../../worker/index.js';
import { MAX_BODY_BYTES, MAX_PDF_BYTES, DAILY_LIMIT, RESEND_URL, cleanName, composeEmail, countKey, sabbathLabel } from '../../worker/send.js';

const ORIGIN = 'https://worship.brandongreen.app';
const USER = 'o@example.org';
const PDF = btoa('%PDF-1.4 test');
const own = { Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' };

function makeKv(entries = {}) {
  const store = new Map(Object.entries(entries));
  return {
    store,
    get: vi.fn(async (k) => (store.has(k) ? store.get(k) : null)),
    put: vi.fn(async (k, v) => {
      store.set(k, v);
    }),
    list: vi.fn(),
  };
}
const makeEnv = (over = {}) => ({
  ASSETS: { fetch: vi.fn() },
  MAIL: makeKv(),
  RESEND_API_KEY: 're_test_key',
  SEND_FROM_LOCAL: 'worship',
  SEND_FROM_DOMAIN: 'send.example.org',
  ...over,
});
const resendOk = () => vi.fn(async () => new Response(JSON.stringify({ id: 'abc-123' }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
const body = (over = {}) => ({
  to: ['a@example.org', 'b@example.com'],
  replyTo: 'me@example.net',
  name: 'Sam',
  date: '2026-12-19',
  pdf: PDF,
  idempotencyKey: '0f8fad5b-d9cb-469f-a165-70867728950e',
  ...over,
});

async function call(path, { method = 'GET', headers = {}, payload, raw, env = makeEnv(), ok = true, fetchImpl = resendOk(), now } = {}) {
  const verify = vi.fn(async () => (ok ? { ok: true, email: USER } : { ok: false, reason: 'x' }));
  const handler = createFetchHandler({ verify, send: { fetchImpl, ...(now ? { now } : {}) } });
  const init = { method, headers };
  if (raw !== undefined) init.body = raw;
  else if (payload !== undefined) init.body = JSON.stringify(payload);
  const res = await handler(new Request(`${ORIGIN}${path}`, init), env, {});
  return { res, env, fetchImpl, verify };
}
const send = (payload = body(), opts = {}) => call('/api/send', { method: 'POST', headers: own, payload, ...opts });

afterEach(() => vi.restoreAllMocks());

describe('GET /api/me', () => {
  it('returns the signed-in email, that sending is on, and the default recipients (valid ones, at most 10)', async () => {
    const list = ['x@example.org', 'not an address', ' Y@Example.COM ', 'x@example.org', ...Array.from({ length: 12 }, (_, i) => `p${i}@example.net`)];
    const { res } = await call('/api/me', { env: makeEnv({ DEFAULT_RECIPIENTS: list.join(',') }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const got = await res.json();
    expect(got.email).toBe(USER);
    expect(got.send.enabled).toBe(true);
    expect(got.send.defaultRecipients).toHaveLength(10);
    expect(got.send.defaultRecipients.slice(0, 3)).toEqual(['x@example.org', 'Y@example.com', 'p0@example.net']);
  });

  it('says sending is off, with no defaults, when the API key or the From vars are missing', async () => {
    for (const over of [{ RESEND_API_KEY: undefined }, { RESEND_API_KEY: ' ' }, { SEND_FROM_DOMAIN: undefined }, { SEND_FROM_LOCAL: 'bad local' }]) {
      const { res } = await call('/api/me', { env: makeEnv({ DEFAULT_RECIPIENTS: 'x@example.org', ...over }) });
      expect(await res.json()).toEqual({ email: USER, send: { enabled: false, defaultRecipients: [] } });
    }
  });

  it('gives no defaults when DEFAULT_RECIPIENTS is unset', async () => {
    const { res } = await call('/api/me');
    expect((await res.json()).send.defaultRecipients).toEqual([]);
  });

  it('requires sign-in and GET', async () => {
    expect((await call('/api/me', { ok: false })).res.status).toBe(401);
    const { res } = await call('/api/me', { method: 'POST', headers: own, payload: {} });
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('GET');
  });
});

describe('POST /api/send', () => {
  it('sends one email through Resend with the PDF attached, and counts it', async () => {
    const { res, fetchImpl, env } = await send();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, id: 'abc-123', sent: 2 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(RESEND_URL);
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      Authorization: 'Bearer re_test_key',
      'Content-Type': 'application/json',
      'Idempotency-Key': 'oos-send/0f8fad5b-d9cb-469f-a165-70867728950e',
    });
    const sent = JSON.parse(init.body);
    expect(Object.keys(sent).sort()).toEqual(['attachments', 'cc', 'from', 'html', 'reply_to', 'subject', 'text', 'to']);
    expect(sent.from).toBe('"Sam via Order of Service" <worship@send.example.org>');
    expect(sent.to).toEqual(['a@example.org', 'b@example.com']);
    expect(sent.reply_to).toBe('me@example.net');
    expect(sent.subject).toBe('Order of Service — Sabbath 19 December 2026');
    expect(sent.attachments).toEqual([{ filename: 'Order of Service - 19 December 2026.pdf', content: PDF }]);
    expect(sent.text).toContain('Sabbath 19 December 2026');
    expect(sent.text).toContain('Sent by Sam');
    expect(sent.html).toContain('<p>');

    expect(env.MAIL.put).toHaveBeenCalledTimes(1);
    const [key, value, opts] = env.MAIL.put.mock.calls[0];
    expect(key).toMatch(/^send-count:\d{4}-\d{2}-\d{2}:[0-9a-f]{32}$/);
    expect(key).not.toContain('@');
    expect(value).toBe('1');
    expect(opts).toEqual({ expirationTtl: 172800 });
  });

  describe('the sender\'s copy (cc)', () => {
    const sentBody = (r) => JSON.parse(r.fetchImpl.mock.calls[0][1].body);

    it('adds the signed-in address as a cc array', async () => {
      const r = await send();
      const sent = sentBody(r);
      expect(sent.cc).toEqual([USER]);
      expect(sent.to).toEqual(['a@example.org', 'b@example.com']);
      expect(sent.reply_to).toBe('me@example.net');
    });

    it('uses the Access address, not the reply address, when both exist', async () => {
      const sent = sentBody(await send(body({ replyTo: 'other@example.net' })));
      expect(sent.cc).toEqual([USER]);
    });

    it('falls back to the reply address when Access gives no usable address', async () => {
      const verify = vi.fn(async () => ({ ok: true, email: '' }));
      const fetchImpl = resendOk();
      const handler = createFetchHandler({ verify, send: { fetchImpl } });
      const res = await handler(new Request(`${ORIGIN}/api/send`, { method: 'POST', headers: own, body: JSON.stringify(body()) }), makeEnv(), {});
      expect(res.status).toBe(200);
      expect(JSON.parse(fetchImpl.mock.calls[0][1].body).cc).toEqual(['me@example.net']);
    });

    it('ignores a cc field sent by the browser', async () => {
      const sent = sentBody(await send(body({ cc: ['evil@example.com'], bcc: ['evil@example.com'] })));
      expect(sent.cc).toEqual([USER]);
      expect(sent.bcc).toBeUndefined();
    });

    it('adds no cc when the sender is already a recipient (any case)', async () => {
      const sent = sentBody(await send(body({ to: ['a@example.org', 'O@Example.org'] })));
      expect('cc' in sent).toBe(false);
    });

    it('does not count toward the recipient limit or the daily count', async () => {
      const to = Array.from({ length: 10 }, (_, i) => `p${i}@example.net`);
      const r = await send(body({ to }));
      expect(r.res.status).toBe(200);
      expect(await r.res.json()).toMatchObject({ sent: 10 });
      expect(sentBody(r).cc).toEqual([USER]);
      expect(r.env.MAIL.put.mock.calls[0][1]).toBe('1');
    });
  });

  it('shows the sign-in email when no name is given, and sends without an Idempotency-Key when none is given', async () => {
    const { fetchImpl } = await send(body({ name: '   ', idempotencyKey: undefined }));
    const [, init] = fetchImpl.mock.calls[0];
    expect(JSON.parse(init.body).from).toBe(`"${USER} via Order of Service" <worship@send.example.org>`);
    expect(init.headers['Idempotency-Key']).toBeUndefined();
  });

  it('keeps a hostile name out of the From header', async () => {
    const { fetchImpl } = await send(body({ name: 'Eve" <x@example.org>\r\nBcc: y@example.org' }));
    const from = JSON.parse(fetchImpl.mock.calls[0][1].body).from;
    expect(from).not.toMatch(/[\r\n]/);
    expect(from.match(/"/g)).toHaveLength(2);
    expect(from.match(/</g)).toHaveLength(1);
    expect(from.endsWith('<worship@send.example.org>')).toBe(true);
  });

  it('sends without a date (plain subject) and drops repeated recipients', async () => {
    const { res, fetchImpl } = await send(body({ date: null, to: ['a@example.org', 'A@EXAMPLE.ORG'] }));
    expect((await res.json()).sent).toBe(1);
    const sent = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(sent.subject).toBe('Order of Service');
    expect(sent.to).toEqual(['a@example.org']);
    expect(sent.attachments[0].filename).toBe('Order of Service.pdf');
  });

  it('is off (503, nothing sent) without the API key or the From vars', async () => {
    for (const over of [{ RESEND_API_KEY: undefined }, { SEND_FROM_LOCAL: undefined }]) {
      const { res, fetchImpl, env } = await send(body(), { env: makeEnv(over) });
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'send_disabled' });
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(env.MAIL.get).not.toHaveBeenCalled();
    }
  });

  it('requires sign-in', async () => {
    const { res, fetchImpl } = await send(body(), { ok: false });
    expect(res.status).toBe(401);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ['cross-site', { ...own, 'Sec-Fetch-Site': 'cross-site' }],
    ['same-site', { ...own, 'Sec-Fetch-Site': 'same-site' }],
    ['no Origin', { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }],
    ['another Origin', { ...own, Origin: 'https://evil.example.org' }],
  ])('refuses a request not from the app page (%s)', async (_n, headers) => {
    const { res, fetchImpl } = await call('/api/send', { method: 'POST', headers, payload: body() });
    expect(res.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('wants POST and JSON', async () => {
    const get = await call('/api/send');
    expect(get.res.status).toBe(405);
    expect(get.res.headers.get('Allow')).toBe('POST');
    const form = await call('/api/send', { method: 'POST', headers: { ...own, 'Content-Type': 'text/plain' }, payload: body() });
    expect(form.res.status).toBe(415);
    const broken = await call('/api/send', { method: 'POST', headers: own, raw: '{not json' });
    expect(broken.res.status).toBe(400);
  });

  const many = Array.from({ length: 11 }, (_, i) => `p${i}@example.org`);
  it.each([
    ['no recipients', { to: [] }, 'no_recipients'],
    ['recipients not a list', { to: 'a@example.org' }, 'no_recipients'],
    ['11 recipients', { to: many }, 'too_many_recipients'],
    ['a bad address', { to: ['a@example.org', 'nope'] }, 'invalid_recipient'],
    ['a display name', { to: ['A <a@example.org>'] }, 'invalid_recipient'],
    ['a header break', { to: ['a@example.org\r\nBcc: b@example.org'] }, 'invalid_recipient'],
    ['a non-string', { to: [42] }, 'invalid_recipient'],
    ['no reply address', { replyTo: undefined }, 'invalid_reply_to'],
    ['two reply addresses', { replyTo: 'a@example.org, b@example.org' }, 'invalid_reply_to'],
    ['a bad date', { date: '2026-02-30' }, 'invalid_date'],
    ['a bad idempotency key', { idempotencyKey: 'x y' }, 'bad_request'],
    ['no PDF', { pdf: undefined }, 'invalid_pdf'],
    ['a PDF that is not base64', { pdf: 'JVBERi0x!!!' }, 'invalid_pdf'],
    ['a file that is not a PDF', { pdf: btoa('<html></html>') }, 'invalid_pdf'],
  ])('refuses %s with 400', async (_n, over, error) => {
    const { res, fetchImpl, env } = await send(body(over));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(env.MAIL.put).not.toHaveBeenCalled();
  });

  it('refuses a PDF over 2 MB (413), and a body declared larger than the cap without reading it', async () => {
    const big = `JVBERi0x${'A'.repeat(Math.ceil((MAX_PDF_BYTES + 3) / 3) * 4 - 8)}`;
    const { res, fetchImpl } = await send(body({ pdf: big }));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'pdf_too_large' });
    expect(fetchImpl).not.toHaveBeenCalled();

    const declared = await call('/api/send', {
      method: 'POST',
      headers: { ...own, 'Content-Length': String(MAX_BODY_BYTES + 1) },
      payload: body(),
    });
    expect(declared.res.status).toBe(413);
  });

  it(`stops at ${DAILY_LIMIT} sends a day per user (429), without calling Resend or writing KV`, async () => {
    const day = new Date('2026-12-18T10:00:00Z');
    const key = await countKey(USER, day);
    const env = makeEnv({ MAIL: makeKv({ [key]: String(DAILY_LIMIT) }) });
    const { res, fetchImpl } = await send(body(), { env, now: () => day });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'daily_limit', limit: DAILY_LIMIT });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(env.MAIL.put).not.toHaveBeenCalled();

    const below = makeEnv({ MAIL: makeKv({ [key]: String(DAILY_LIMIT - 1) }) });
    const ok = await send(body(), { env: below, now: () => day });
    expect(ok.res.status).toBe(200);
    expect(below.MAIL.put).toHaveBeenCalledWith(key, String(DAILY_LIMIT), { expirationTtl: 172800 });
  });

  it('counts per user and per day', async () => {
    const day = new Date('2026-12-18T10:00:00Z');
    expect(await countKey(USER, day)).not.toBe(await countKey('other@example.org', day));
    expect(await countKey(USER, day)).not.toBe(await countKey(USER, new Date('2026-12-19T10:00:00Z')));
    expect(await countKey('O@Example.org', day)).toBe(await countKey(USER, day));
  });

  it('reports a Resend failure as 502, logs only the status and error name, and counts nothing', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const failing = (status, name) =>
      vi.fn(async () => new Response(JSON.stringify({ statusCode: status, name, message: 'bad a@example.org' }), { status, headers: { 'Content-Type': 'application/json' } }));
    const r1 = await send(body(), { fetchImpl: failing(422, 'validation_error') });
    expect(r1.res.status).toBe(502);
    expect(await r1.res.json()).toEqual({ error: 'send_failed' });
    expect(r1.env.MAIL.put).not.toHaveBeenCalled();
    const r2 = await send(body(), { fetchImpl: failing(429, 'rate_limit_exceeded') });
    expect(await r2.res.json()).toEqual({ error: 'provider_busy' });
    const r3 = await send(body(), { fetchImpl: vi.fn(async () => { throw new TypeError('network'); }) });
    expect(r3.res.status).toBe(502);

    const logged = log.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(JSON.parse(log.mock.calls[0][0])).toEqual({ kind: 'send-error', status: 422, name: 'validation_error' });
    expect(logged).not.toContain('@');
    expect(logged).not.toContain(PDF);
    expect(logged).not.toContain('Sam');
  });

  it('logs nothing on success', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await send();
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('send helpers', () => {
  it('formats the Sabbath label and refuses impossible dates', () => {
    expect(sabbathLabel('2026-12-19')).toBe('19 December 2026');
    expect(sabbathLabel('2027-01-02')).toBe('2 January 2027');
    for (const bad of ['2026-13-01', '2026-02-29', '19/12/2026', '', null]) expect(sabbathLabel(bad)).toBeNull();
  });

  it('escapes the sender in the HTML body', () => {
    expect(composeEmail({ date: null, sender: '<b>x</b>' }).html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });

  it('cleans a display name', () => {
    expect(cleanName('  Ann  "the" \\ <Lee>\n')).toBe('Ann the Lee');
    expect(cleanName('x'.repeat(100))).toHaveLength(60);
    expect(cleanName(undefined)).toBe('');
  });
});
