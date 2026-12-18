// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import NotificationsPanel from '../../src/components/NotificationsPanel.jsx';

afterEach(cleanup);

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const SETTINGS = { ready: true, reminder: true, zone: 'AEDT' };
const CONFIG = { available: true, settings: SETTINGS, devices: 1, publicKey: 'BAEC' };

function win({ push = true, ua = 'Mozilla/5.0 (Windows NT 10.0)', permission = 'default' } = {}) {
  const w = { navigator: { userAgent: ua, platform: 'Win32', maxTouchPoints: 0 }, matchMedia: () => ({ matches: false }) };
  if (push) {
    w.navigator.serviceWorker = {};
    w.PushManager = function PushManager() {};
    w.Notification = { permission };
  }
  return w;
}

function client({ subscribed = true, ...over } = {}) {
  return {
    currentSubscription: vi.fn(async () => (subscribed ? { endpoint: 'https://web.push.apple.com/x' } : null)),
    resync: vi.fn(async () => ({ devices: 1 })),
    turnOn: vi.fn(async () => ({ settings: SETTINGS, devices: 1 })),
    turnOff: vi.fn(async () => ({ devices: 0 })),
    saveSettings: vi.fn(async () => ({ ok: true })),
    sendTest: vi.fn(async () => ({ sent: 1, devices: 1 })),
    ...over,
  };
}

const status = () => screen.getByRole('status');

describe('NotificationsPanel', () => {
  it('tells Safari on an iPhone to add the app to the Home Screen first', () => {
    const c = client();
    render(<NotificationsPanel client={c} initialConfig={CONFIG} win={win({ push: false, ua: IPHONE })} />);
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument();
    expect(screen.getByText(/iOS 16.4 or later/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Turn on/ })).toBeNull();
    expect(c.currentSubscription).not.toHaveBeenCalled();
  });

  it('says so when the browser cannot, or notifications are blocked', () => {
    const { unmount } = render(<NotificationsPanel client={client()} initialConfig={CONFIG} win={win({ push: false })} />);
    expect(screen.getByText(/can’t receive notifications/)).toBeInTheDocument();
    unmount();
    render(<NotificationsPanel client={client()} initialConfig={CONFIG} win={win({ permission: 'denied' })} />);
    expect(screen.getByText(/blocked for this app/)).toBeInTheDocument();
  });

  it('offers Turn on when this device is not subscribed, and turns on from the tap', async () => {
    const c = client({ subscribed: false });
    render(<NotificationsPanel client={c} initialConfig={{ ...CONFIG, devices: 0 }} win={win()} />);
    const on = await screen.findByRole('button', { name: 'Turn on notifications' });
    fireEvent.click(on);
    expect(c.turnOn).toHaveBeenCalledTimes(1);
    const [{ publicKey, settings }] = c.turnOn.mock.calls[0];
    expect(publicKey).toBe('BAEC');
    expect(['AEST', 'AEDT']).toContain(settings.zone);
    await waitFor(() => expect(status()).toHaveTextContent('Notifications are on for this device.'));
    expect(screen.getByRole('checkbox', { name: /When the emails are in/ })).toBeChecked();
  });

  it('keeps the saved settings when another device is already on', async () => {
    const c = client({ subscribed: false });
    render(<NotificationsPanel client={c} initialConfig={CONFIG} win={win()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    expect(c.turnOn.mock.calls[0][0].settings).toBeUndefined();
  });

  it('explains a refusal of the permission', async () => {
    const w = win();
    const c = client({ subscribed: false, turnOn: vi.fn(async () => { w.Notification.permission = 'denied'; throw new Error('NotAllowedError'); }) });
    render(<NotificationsPanel client={c} initialConfig={CONFIG} win={w} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on notifications' }));
    await waitFor(() => expect(status()).toHaveTextContent(/Notifications are blocked/));
  });

  it('shows the two choices and the time zone when on, and saves a change', async () => {
    const c = client();
    render(<NotificationsPanel client={c} initialConfig={CONFIG} win={win()} />);
    const reminder = await screen.findByRole('checkbox', { name: /Friday reminder/ });
    expect(reminder).toBeChecked();
    fireEvent.click(reminder);
    expect(c.saveSettings).toHaveBeenCalledWith({ reminder: false });
    expect(reminder).not.toBeChecked();
    await waitFor(() => expect(status()).toHaveTextContent('Saved.'));

    const zone = screen.getByLabelText('Your time zone');
    expect(zone).toHaveValue('AEDT');
    fireEvent.change(zone, { target: { value: 'AEST' } });
    expect(c.saveSettings).toHaveBeenLastCalledWith({ zone: 'AEST' });
  });

  it('puts a setting back when the save fails', async () => {
    const c = client({ saveSettings: vi.fn(async () => { throw Object.assign(new Error('x'), { code: 'signed_out' }); }) });
    render(<NotificationsPanel client={c} initialConfig={CONFIG} win={win()} />);
    const ready = await screen.findByRole('checkbox', { name: /When the emails are in/ });
    fireEvent.click(ready);
    await waitFor(() => expect(status()).toHaveTextContent(/signed out/));
    expect(ready).toBeChecked();
  });

  it('sends a test notification', async () => {
    const c = client();
    render(<NotificationsPanel client={c} initialConfig={CONFIG} win={win()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send test notification' }));
    expect(c.sendTest).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(status()).toHaveTextContent(/Sent/));
  });

  it('says when the test could not be delivered', async () => {
    const c = client({ sendTest: vi.fn(async () => ({ sent: 0, devices: 0 })) });
    render(<NotificationsPanel client={c} initialConfig={CONFIG} win={win()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send test notification' }));
    await waitFor(() => expect(status()).toHaveTextContent(/couldn’t be delivered/));
  });

  it('turns off on this device', async () => {
    const c = client();
    render(<NotificationsPanel client={c} initialConfig={CONFIG} win={win()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off on this device' }));
    await waitFor(() => expect(status()).toHaveTextContent('Notifications are off for this device.'));
    expect(screen.getByRole('button', { name: 'Turn on notifications' })).toBeInTheDocument();
  });

  it('puts this device back on the server when the server has forgotten it', async () => {
    const c = client();
    render(<NotificationsPanel client={c} initialConfig={{ ...CONFIG, devices: 0 }} win={win()} />);
    await waitFor(() => expect(c.resync).toHaveBeenCalledTimes(1));
  });
});
