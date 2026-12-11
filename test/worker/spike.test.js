import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import worker from '../../worker/index.js';

const INBOUND = 'secret-abc123@example.org';
const OWNER = 'owner-dest@example.org';

function makeMessage(bytes, { to = INBOUND, from = 'bounce@send.example.com' } = {}) {
  const buf = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  return {
    to, from, rawSize: buf.length,
    raw: new ReadableStream({ start(c) { c.enqueue(buf); c.close(); } }),
    setReject: vi.fn(),
    forward: vi.fn(async () => {}),
  };
}
function makeKv(fail = false) {
  const store = new Map();
  return {
    store,
    put: vi.fn(async (key, value, options) => {
      if (fail) throw new Error('kv down');
      store.set(key, { value, options });
    }),
  };
}
const fixture = (p) => readFileSync(new URL(`../fixtures/${p}`, import.meta.url));

afterEach(() => vi.restoreAllMocks());

describe('spike email handler', () => {
  it('rejects the wrong recipient, stores nothing, logs no recipient', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const env = { INTAKE_MODE: 'spike', INBOUND_ADDRESS: INBOUND, OWNER_ADDRESS: OWNER, MAIL: makeKv() };
    const msg = makeMessage(fixture('rejected/wrong-recipient.eml'), { to: 'someone-else@example.org' });
    await worker.email(msg, env, {});
    expect(msg.setReject).toHaveBeenCalledWith('Unknown address');
    expect(env.MAIL.put).not.toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain('someone-else');
  });

  it('matches the recipient case-insensitively', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const env = { INTAKE_MODE: 'spike', INBOUND_ADDRESS: INBOUND, OWNER_ADDRESS: OWNER, MAIL: makeKv() };
    const msg = makeMessage(fixture('bulletins/2026-12-12.eml'), { to: INBOUND.toUpperCase() });
    await worker.email(msg, env, {});
    expect(msg.setReject).not.toHaveBeenCalled();
    expect(env.MAIL.store.size).toBe(1);
  });

  it('stores a bulletin under spike: with TTL and metadata, logs one line', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const env = { INTAKE_MODE: 'spike', INBOUND_ADDRESS: INBOUND, OWNER_ADDRESS: OWNER, MAIL: makeKv() };
    const bytes = fixture('bulletins/2026-12-12.eml');
    const msg = makeMessage(bytes);
    await worker.email(msg, env, {});
    expect(env.MAIL.store.size).toBe(1);
    const [key, { value, options }] = [...env.MAIL.store.entries()][0];
    expect(key).toMatch(/^spike:\d{4}-\d\d-\d\dT[\d:.]+Z-[0-9a-f]{6}$/);
    expect(options.expirationTtl).toBe(604800);
    expect(options.metadata).toMatchObject({ from: 'bulletin@send.example.com', envelopeFromDomain: 'send.example.com', rawSize: bytes.length });
    expect(JSON.stringify(options.metadata).length).toBeLessThan(1024);
    expect(Buffer.from(value).equals(bytes)).toBe(true);
    expect(msg.forward).not.toHaveBeenCalled();

    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0][0];
    expect(line).not.toContain(INBOUND);
    expect(line).not.toContain(OWNER);
    const rec = JSON.parse(line);
    expect(rec).toMatchObject({ kind: 'spike', from: 'bulletin@send.example.com', envelopeFromDomain: 'send.example.com', rawSize: bytes.length });
    expect(rec.authResults).toHaveLength(1);
    expect(rec.authResults[0]).toContain('mx.cloudflare.net');
  });

  it('never logs or stores the Gmail forwarding envelope, which encodes the secret address', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const env = { INTAKE_MODE: 'spike', INBOUND_ADDRESS: INBOUND, OWNER_ADDRESS: OWNER, MAIL: makeKv() };
    const srs = 'owner+caf_=secret-abc123=example.org@gmail.example.com';
    const raw = `Authentication-Results: mx.cloudflare.net; dkim=pass header.d=church.example.org; spf=pass smtp.mailfrom=${srs}; dmarc=pass header.from=church.example.org\r\nFrom: Pastor <pastor@church.example.org>\r\nSubject: Worship\r\n\r\nbody\r\n`;
    const msg = makeMessage(raw, { from: srs });
    await worker.email(msg, env, {});
    const [, { options }] = [...env.MAIL.store.entries()][0];
    const everything = JSON.stringify(log.mock.calls) + JSON.stringify(options.metadata);
    expect(everything).not.toContain('secret-abc123');
    expect(everything).not.toContain('caf_');
    expect(JSON.parse(log.mock.calls[0][0]).authResults[0]).toContain('smtp.mailfrom=…@gmail.example.com');
  });

  it('forwards a Google confirmation to the owner and stores nothing', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const env = { INTAKE_MODE: 'spike', INBOUND_ADDRESS: INBOUND, OWNER_ADDRESS: OWNER, MAIL: makeKv() };
    const raw = 'Authentication-Results: mx.cloudflare.net; dkim=pass header.d=google.com\r\nFrom: Gmail Team <forwarding-noreply@google.com>\r\nSubject: Confirm\r\n\r\nbody\r\n';
    const msg = makeMessage(raw, { from: 'forwarding-noreply@google.com' });
    await worker.email(msg, env, {});
    expect(msg.forward).toHaveBeenCalledWith(OWNER);
    expect(env.MAIL.put).not.toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(INBOUND);
  });

  it('throws when KV put fails so delivery is reported as failed', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const env = { INTAKE_MODE: 'spike', INBOUND_ADDRESS: INBOUND, OWNER_ADDRESS: OWNER, MAIL: makeKv(true) };
    const msg = makeMessage(fixture('bulletins/2026-12-12.eml'));
    await expect(worker.email(msg, env, {})).rejects.toThrow('kv down');
  });
});
