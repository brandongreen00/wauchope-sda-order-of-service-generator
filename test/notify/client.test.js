import { describe, it, expect, vi, afterEach } from 'vitest';
import { createNotifyClient, pushSupport, guessZone } from '../../src/notify/client.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function fakeWin({ ua = DESKTOP, push = true, permission = 'default', standalone = false, platform = 'Win32', touch = 0 } = {}) {
  const win = {
    navigator: { userAgent: ua, platform, maxTouchPoints: touch },
    matchMedia: (q) => ({ matches: standalone && q === '(display-mode: standalone)' }),
  };
  if (push) {
    win.navigator.serviceWorker = {};
    win.PushManager = function PushManager() {};
    win.Notification = { permission };
  }
  return win;
}

const json = (body, init = {}) => ({ ok: true, status: 200, type: 'basic', json: async () => body, ...init });

function fakeDevice({ existing = null } = {}) {
  const sub = {
    endpoint: 'https://web.push.apple.com/abc',
    toJSON: () => ({ endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn(async () => true),
  };
  const pushManager = {
    getSubscription: vi.fn(async () => existing),
    subscribe: vi.fn(async () => sub),
  };
  const reg = { pushManager };
  const serviceWorker = { register: vi.fn(async () => reg), ready: Promise.resolve(reg) };
  return { win: { navigator: { serviceWorker } }, sub, pushManager, serviceWorker };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('pushSupport', () => {
  it('is ok where the three APIs are present', () => {
    expect(pushSupport(fakeWin())).toBe('ok');
  });

  it('is denied once the person has blocked notifications', () => {
    expect(pushSupport(fakeWin({ permission: 'denied' }))).toBe('denied');
  });

  it('tells Safari on an iPhone to add the app to the Home Screen', () => {
    expect(pushSupport(fakeWin({ ua: IPHONE, push: false }))).toBe('ios-add-to-home-screen');
  });

  it('counts an iPad that reports itself as a Mac', () => {
    expect(pushSupport(fakeWin({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', push: false, platform: 'MacIntel', touch: 5 }))).toBe(
      'ios-add-to-home-screen',
    );
  });

  it('is unsupported in a Home Screen app without push (iOS before 16.4) and in other browsers without it', () => {
    expect(pushSupport(fakeWin({ ua: IPHONE, push: false, standalone: true }))).toBe('unsupported');
    expect(pushSupport(fakeWin({ push: false }))).toBe('unsupported');
  });
});

describe('guessZone', () => {
  it('is AEST at UTC+10 and AEDT otherwise', () => {
    expect(guessZone({ getTimezoneOffset: () => -600 })).toBe('AEST');
    expect(guessZone({ getTimezoneOffset: () => -660 })).toBe('AEDT');
    expect(guessZone({ getTimezoneOffset: () => 0 })).toBe('AEDT');
  });
});

describe('createNotifyClient', () => {
  it('reads the config from the API under the base, without following redirects', async () => {
    const fetchImpl = vi.fn(async () => json({ available: false }));
    const client = createNotifyClient({ base: '/', fetchImpl, win: {} });
    await expect(client.config()).resolves.toEqual({ available: false });
    expect(fetchImpl).toHaveBeenCalledWith('/api/notify', expect.objectContaining({ method: 'GET', redirect: 'manual' }));
  });

  it('treats a redirect, a 401 or a page that is not JSON as signed out', async () => {
    for (const res of [
      { ok: false, status: 0, type: 'opaqueredirect', json: async () => null },
      json({}, { ok: false, status: 401 }),
      { ok: true, status: 200, type: 'basic', json: async () => JSON.parse('<html>') },
    ]) {
      const client = createNotifyClient({ fetchImpl: async () => res, win: {} });
      await expect(client.config()).rejects.toMatchObject({ code: 'signed_out' });
    }
  });

  it('passes the server error code on', async () => {
    const client = createNotifyClient({ fetchImpl: async () => json({ error: 'no_devices' }, { ok: false, status: 409 }), win: {} });
    await expect(client.sendTest()).rejects.toMatchObject({ code: 'no_devices' });
  });

  it('registers the service worker at the base and reports the current subscription', async () => {
    const device = fakeDevice();
    const client = createNotifyClient({ base: '/', fetchImpl: vi.fn(), win: device.win });
    await expect(client.currentSubscription()).resolves.toBeNull();
    expect(device.serviceWorker.register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
  });

  it('turning on subscribes with the public key and sends the subscription and settings', async () => {
    const device = fakeDevice();
    const fetchImpl = vi.fn(async () => json({ settings: { ready: true }, devices: 1 }));
    const client = createNotifyClient({ base: '/', fetchImpl, win: device.win });
    await client.currentSubscription();

    const result = await client.turnOn({ publicKey: 'BAEC', settings: { zone: 'AEST' } });
    expect(result.devices).toBe(1);
    const [options] = device.pushManager.subscribe.mock.calls[0];
    expect(options.userVisibleOnly).toBe(true);
    expect([...options.applicationServerKey]).toEqual([4, 1, 2]);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/api/notify/subscription');
    expect(init.method).toBe('PUT');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({ subscription: device.sub.toJSON(), settings: { zone: 'AEST' } });
  });

  it('calls subscribe straight from the tap once the worker is known (no await before it)', () => {
    const device = fakeDevice();
    const client = createNotifyClient({ fetchImpl: vi.fn(async () => json({})), win: device.win });
    return client.currentSubscription().then(() => {
      client.turnOn({ publicKey: 'BAEC' });
      expect(device.pushManager.subscribe).toHaveBeenCalledTimes(1);
    });
  });

  it('turning off unsubscribes this device and tells the server its endpoint', async () => {
    const device = fakeDevice();
    device.pushManager.getSubscription.mockResolvedValue(device.sub);
    const fetchImpl = vi.fn(async () => json({ devices: 0 }));
    const client = createNotifyClient({ fetchImpl, win: device.win });
    await expect(client.turnOff()).resolves.toEqual({ devices: 0 });
    expect(device.sub.unsubscribe).toHaveBeenCalled();
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/api/notify/subscription');
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(init.body)).toEqual({ endpoint: device.sub.endpoint });
  });

  it('turning off with no subscription does nothing', async () => {
    const device = fakeDevice();
    const fetchImpl = vi.fn();
    const client = createNotifyClient({ fetchImpl, win: device.win });
    await expect(client.turnOff()).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('spaces settings writes at least 1.1 s apart (KV takes one write a second to a key)', async () => {
    vi.useFakeTimers();
    const at = [];
    const fetchImpl = vi.fn(async () => {
      at.push(Date.now());
      return json({ ok: true });
    });
    const client = createNotifyClient({ fetchImpl, win: {} });
    const a = client.saveSettings({ ready: false });
    const b = client.saveSettings({ reminder: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1100);
    await Promise.all([a, b]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(1100);
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body)).toEqual({ reminder: false });
  });

  it('a failed write does not block the next one', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn().mockResolvedValueOnce(json({ error: 'bad' }, { ok: false, status: 400 })).mockResolvedValue(json({ ok: true }));
    const client = createNotifyClient({ fetchImpl, win: {} });
    const a = client.saveSettings({ zone: 'X' });
    const failed = expect(a).rejects.toMatchObject({ code: 'bad' });
    const b = client.saveSettings({ zone: 'AEST' });
    await vi.advanceTimersByTimeAsync(1200);
    await failed;
    await expect(b).resolves.toEqual({ ok: true });
  });
});
