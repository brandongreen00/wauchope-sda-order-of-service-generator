import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import worker from '../../worker/index.js';
import { classifyMessage, messageKey } from '../../worker/intake.js';
import { splitHeaderBlock, parseHeaders } from '../../worker/headers.js';

const INBOUND = 'secret-abc123@example.org';
const OWNER = 'owner@example.org';
const baseEnv = () => ({
  INTAKE_MODE: 'verified', INBOUND_ADDRESS: INBOUND, OWNER_ADDRESS: OWNER,
  BULLETIN_FROM: 'bulletin@send.example.com', PASTOR_FROM: 'pastor@church.example.org',
  BULLETIN_DKIM_DOMAINS: 'send.example.com', PASTOR_DKIM_DOMAINS: 'church.example.org', OWNER_DKIM_DOMAINS: 'example.org',
});
function makeMessage(bytes, { to = INBOUND, rawSize } = {}) {
  const buf = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  return {
    to, from: 'bounce@gmail.example.com', rawSize: rawSize ?? buf.length,
    raw: new ReadableStream({ start(c) { c.enqueue(buf); c.close(); } }),
    setReject: vi.fn(), forward: vi.fn(async () => {}),
  };
}
function makeKv({ failPut = false } = {}) {
  const store = new Map();
  return {
    store,
    get: vi.fn(async (k) => store.get(k)?.value ?? null),
    put: vi.fn(async (k, v, o) => { if (failPut) throw new Error('kv down'); store.set(k, { value: v, options: o }); }),
  };
}
const fixture = (p) => readFileSync(new URL(`../fixtures/${p}`, import.meta.url));
const mail = (ar, from, subject = 'Hello', extra = '') =>
  `Authentication-Results: mx.cloudflare.net; ${ar}\r\nFrom: ${from}\r\nSubject: ${subject}\r\nDate: Thu, 10 Dec 2026 22:56:41 +0000\r\n${extra}\r\nbody\r\n`;
const headersOf = (s) => parseHeaders(splitHeaderBlock(String(s)));

let log;
afterEach(() => vi.restoreAllMocks());
const run = async (bytes, env = baseEnv(), opts) => {
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  env.MAIL ??= makeKv();
  const msg = makeMessage(bytes, opts);
  await worker.email(msg, env, {});
  return { env, msg };
};
const expectRejected = (env, msg, reason) => {
  expect(env.MAIL.put).not.toHaveBeenCalled();
  expect(msg.forward).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledTimes(1);
  const rec = JSON.parse(log.mock.calls[0][0]);
  expect(rec).toMatchObject({ kind: 'rejected', reason });
  const line = log.mock.calls[0][0];
  for (const s of [INBOUND, 'pastor@', 'attacker@', 'bulletin@', 'secret-abc123']) expect(line).not.toContain(s);
  return rec;
};

describe('verified intake: storage', () => {
  it.each([
    ['bulletins/2026-12-12.eml', 'bulletin'],
    ['pastor/1-2026-12-12-opening-before-closing.eml', 'pastor'],
    ['forwarded/owner-inline-forward-of-pastor.eml', 'forward'],
  ])('stores %s as %s with the 8-week TTL', async (file, kind) => {
    const bytes = fixture(file);
    const { env, msg } = await run(bytes);
    expect(env.MAIL.store.size).toBe(1);
    const [key, { value, options }] = [...env.MAIL.store.entries()][0];
    expect(key).toMatch(/^mail:[0-9a-f]{64}$/);
    expect(options.expirationTtl).toBe(4838400);
    expect(options.metadata.kind).toBe(kind);
    expect(new Date(options.metadata.receivedAt).toISOString()).toBe(options.metadata.receivedAt);
    expect(options.metadata.subject.length).toBeLessThanOrEqual(120);
    expect(options.metadata.date.length).toBeLessThanOrEqual(64);
    expect(JSON.stringify(options.metadata).length).toBeLessThan(1024);
    expect(Buffer.from(value).equals(bytes)).toBe(true);
    expect(msg.forward).not.toHaveBeenCalled();
    expect(msg.setReject).not.toHaveBeenCalled();
  });

  it('keys on the Message-ID: the same one twice gives one key', async () => {
    const env = baseEnv();
    env.MAIL = makeKv();
    await run(fixture('bulletins/2026-12-12.eml'), env);
    await run(fixture('bulletins/2026-12-12.eml'), env);
    expect(env.MAIL.store.size).toBe(1);
    expect(env.MAIL.put).toHaveBeenCalledTimes(2);
  });

  it('keys on the raw bytes when there is no Message-ID', async () => {
    const raw = new TextEncoder().encode('X: y\r\n\r\nbody');
    const k = await messageKey([], raw);
    expect(k).toMatch(/^mail:[0-9a-f]{64}$/);
    expect(await messageKey([], raw)).toBe(k);
    expect(await messageKey([], new TextEncoder().encode('X: z\r\n\r\nbody'))).not.toBe(k);
  });

  it('throws when the KV put fails', async () => {
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const env = { ...baseEnv(), MAIL: makeKv({ failPut: true }) };
    await expect(worker.email(makeMessage(fixture('bulletins/2026-12-12.eml')), env, {})).rejects.toThrow('kv down');
  });

  it('throws when the raw stream fails', async () => {
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const msg = makeMessage('x');
    msg.raw = new ReadableStream({ start(c) { c.error(new Error('read failed')); } });
    await expect(worker.email(msg, { ...baseEnv(), MAIL: makeKv() }, {})).rejects.toThrow('read failed');
  });
});

describe('verified intake: Google confirmation', () => {
  const g = (subject, ar = 'dkim=pass header.d=google.com header.s=x') =>
    mail(ar, 'Gmail Team <forwarding-noreply@google.com>', subject);

  it('forwards a matching confirmation and does not store it', async () => {
    const { env, msg } = await run(g('(#123) Gmail Forwarding Confirmation - Receive Mail from owner@example.org'));
    expect(msg.forward).toHaveBeenCalledWith(OWNER);
    expect(env.MAIL.put).toHaveBeenCalledTimes(1);
    expect(env.MAIL.put.mock.calls[0][0]).toMatch(/^confirm-count:\d{4}-\d\d-\d\d$/);
    expect(env.MAIL.put.mock.calls[0][2]).toEqual({ expirationTtl: 172800 });
    expect([...env.MAIL.store.keys()].some((k) => k.startsWith('mail:'))).toBe(false);
  });

  it('does not forward a fourth in a day', async () => {
    const env = baseEnv();
    env.MAIL = makeKv();
    const msgs = [];
    for (let i = 0; i < 4; i++) msgs.push((await run(g('Gmail Forwarding Confirmation'), env)).msg);
    expect(msgs.map((m) => m.forward.mock.calls.length)).toEqual([1, 1, 1, 0]);
    expect(JSON.parse(log.mock.calls[0][0]).reason).toBe('confirm_cap');
  });

  it('does not forward a non-matching subject', async () => {
    const { env, msg } = await run(g('Your account statement'));
    expectRejected(env, msg, 'confirm_subject');
  });

  it('does not forward when the signature is not google.com', async () => {
    const { env, msg } = await run(g('Gmail Forwarding Confirmation', 'dkim=pass header.d=evil.example.net'));
    expectRejected(env, msg, 'dkim');
  });
});

describe('verified intake: rejections', () => {
  it.each([
    ['rejected/dkim-fail.eml', 'dkim'],
    ['rejected/forged-lower-authentication-results.eml', 'dkim'],
    ['rejected/two-from-headers.eml', 'bad_from'],
    ['rejected/display-name-spoof.eml', 'unknown_sender'],
  ])('%s is rejected (%s), logged once, nothing stored', async (file, reason) => {
    const { env, msg } = await run(fixture(file));
    expectRejected(env, msg, reason);
  });

  it('rejects a pastor From with dkim=pass but a domain off the allow-list', async () => {
    const { env, msg } = await run(mail('dkim=pass header.d=evil.example.net', 'Dan <pastor@church.example.org>'));
    const rec = expectRejected(env, msg, 'dkim');
    expect(rec.dkim).toEqual([{ result: 'pass', headerD: 'evil.example.net' }]);
    expect(rec.fromDomain).toBe('church.example.org');
  });

  it.each(['neutral', 'temperror', 'bestguesspass', 'none', 'permerror'])('rejects dkim=%s', async (r) => {
    const { env, msg } = await run(mail(`dkim=${r} header.d=church.example.org`, 'Dan <pastor@church.example.org>'));
    expectRejected(env, msg, 'dkim');
  });

  it('rejects when there is no Authentication-Results, or it is not from Cloudflare', async () => {
    let r = await run('From: Dan <pastor@church.example.org>\r\nSubject: x\r\n\r\nb');
    expectRejected(r.env, r.msg, 'no_cloudflare_auth');
    r = await run('Authentication-Results: mx.google.com; dkim=pass header.d=church.example.org\r\nFrom: Dan <pastor@church.example.org>\r\n\r\nb');
    expectRejected(r.env, r.msg, 'no_cloudflare_auth');
  });

  it('accepts a subdomain of an allow-listed domain and does not require DMARC', async () => {
    const { env } = await run(mail('dkim=fail header.d=x.example.net; dkim=pass header.d=mail.church.example.org; dmarc=fail header.from=church.example.org', 'Dan <pastor@church.example.org>', 'x', 'Message-ID: <a@b>\r\n'));
    expect(env.MAIL.store.size).toBe(1);
  });

  it('does not treat a lookalike domain as a subdomain', async () => {
    const { env, msg } = await run(mail('dkim=pass header.d=evilchurch.example.org', 'Dan <pastor@church.example.org>'));
    expectRejected(env, msg, 'dkim');
  });

  it('rejects mail over 5 MB', async () => {
    const head = Buffer.from(fixture('bulletins/2026-12-12.eml'));
    const big = Buffer.concat([head, Buffer.alloc(5_000_001)]);
    const { env, msg } = await run(big);
    expect(msg.setReject).toHaveBeenCalled();
    expectRejected(env, msg, 'too_large');
  });

  it('rejects an oversized declared rawSize without reading it', async () => {
    const { env, msg } = await run('x', baseEnv(), { rawSize: 6_000_000 });
    expectRejected(env, msg, 'too_large');
  });

  it('wrong recipient: setReject, nothing stored, nothing logged', async () => {
    const { env, msg } = await run(fixture('rejected/wrong-recipient.eml'), baseEnv(), { to: 'someone-else@example.org' });
    expect(msg.setReject).toHaveBeenCalledWith('Unknown address');
    expect(env.MAIL.put).not.toHaveBeenCalled();
    expect(env.MAIL.get).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('no log line contains the recipient or any local part, across all rejections', async () => {
    const all = [];
    for (const f of ['dkim-fail', 'forged-lower-authentication-results', 'two-from-headers', 'display-name-spoof']) {
      const { env } = await run(fixture(`rejected/${f}.eml`));
      all.push(...log.mock.calls.map((c) => c[0]));
      expect(env.MAIL.put).not.toHaveBeenCalled();
    }
    const text = all.join('\n');
    for (const s of ['secret-abc123', 'intake@', 'pastor@', 'attacker@', 'owner@', 'bulletin@', 'rej-a', 'Dan Whitlock']) expect(text).not.toContain(s);
  });
});

describe('classifyMessage (pure)', () => {
  const env = baseEnv();
  it('classifies each fixture class', () => {
    const k = (f) => classifyMessage({ headers: headersOf(fixture(f)), env });
    expect(k('bulletins/2026-12-12.eml')).toMatchObject({ decision: 'accept', kind: 'bulletin' });
    expect(k('pastor/3-2026-10-17-hymns-list.eml')).toMatchObject({ decision: 'accept', kind: 'pastor' });
    expect(k('forwarded/owner-attachment-forward-of-bulletin.eml')).toMatchObject({ decision: 'accept', kind: 'forward' });
  });
  it('records DMARC for logging but does not require it', () => {
    const r = classifyMessage({ headers: headersOf(fixture('bulletins/2026-12-12.eml')), env });
    expect(r.decision).toBe('accept');
    expect(r.ar.dmarc.result).toBe('fail');
  });
  it('does not match a class whose env var is unset', () => {
    const r = classifyMessage({ headers: headersOf(fixture('pastor/3-2026-10-17-hymns-list.eml')), env: { ...env, PASTOR_FROM: undefined } });
    expect(r).toMatchObject({ decision: 'reject', reason: 'unknown_sender' });
  });
});

describe('intake mode fails safe', () => {
  it.each([[undefined], ['Verified'], ['spik'], ['']])('INTAKE_MODE %j runs the trust rule, never the spike', async (mode) => {
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const env = { ...baseEnv(), MAIL: makeKv() };
    if (mode === undefined) delete env.INTAKE_MODE;
    else env.INTAKE_MODE = mode;
    await worker.email(makeMessage(mail('dkim=pass header.d=other.example.org', 'stranger@other.example.org')), env, {});
    expect([...env.MAIL.store.keys()]).toEqual([]);
    expect(log.mock.calls.map((c) => c[0]).join('')).toContain('"kind":"rejected"');
  });
});

describe('spike mode is unchanged', () => {
  it('stores under spike: only when INTAKE_MODE is exactly spike', async () => {
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const env = { ...baseEnv(), INTAKE_MODE: 'spike', MAIL: makeKv() };
    await worker.email(makeMessage(fixture('bulletins/2026-12-12.eml')), env, {});
    expect([...env.MAIL.store.keys()][0]).toMatch(/^spike:/);
  });
});
