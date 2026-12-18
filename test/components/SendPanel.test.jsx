// @vitest-environment happy-dom
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act, within } from '@testing-library/react';
import SendPanel from '../../src/components/SendPanel.jsx';
import SendSettings from '../../src/components/SendSettings.jsx';
import SettingsMenu from '../../src/components/SettingsMenu.jsx';
import { sendMenuItem } from '../../src/send/menuItem.js';
import { STORAGE_KEY } from '../../src/send/settings.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const DEFAULTS = ['x@example.org', 'y@example.org'];

function memoryStorage(initial) {
  const m = new Map(initial ? [[STORAGE_KEY, JSON.stringify(initial)]] : []);
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), saved: () => JSON.parse(m.get(STORAGE_KEY) ?? 'null') };
}

function server({ enabled = true, sendResult = () => json({ ok: true, id: 'i', sent: 2 }) } = {}) {
  return vi.fn(async (url, init) => {
    if (url.endsWith('api/me')) return json({ email: 'me@example.org', send: { enabled, defaultRecipients: enabled ? DEFAULTS : [] } });
    if (url.endsWith('api/send')) return sendResult(JSON.parse(init.body));
    return json({ error: 'not_found' }, 404);
  });
}
const sends = (fetchImpl) => fetchImpl.mock.calls.filter(([u]) => u.endsWith('api/send'));
const navShare = (share = vi.fn(async () => {})) => ({ canShare: vi.fn(() => true), share });
const buildPdf = vi.fn(async () => ({ blob: new Blob(['%PDF-1.4 x'], { type: 'application/pdf' }), fileName: 'Order of Service - 19 December 2026.pdf', date: '2026-12-19' }));

async function setup({ saved, nav = navShare(), fetchImpl = server(), onOpenSettings } = {}) {
  const storage = memoryStorage(saved);
  render(<SendPanel base="/" buildPdf={buildPdf} storage={storage} nav={nav} fetchImpl={fetchImpl} onOpenSettings={onOpenSettings} />);
  await waitFor(() => expect(fetchImpl).toHaveBeenCalledWith('/api/me', expect.anything()));
  await act(async () => {});
  return { storage, nav, fetchImpl };
}
const press = async (name) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
};

beforeEach(() => buildPdf.mockClear());
afterEach(() => cleanup());

describe('Send, mode Both (the default)', () => {
  it('confirms, sends to the default recipients, then offers Share instead', async () => {
    const { fetchImpl, nav } = await setup();
    await press(/^Send$/);
    expect(screen.getByText('Send to 2 people?')).toBeInTheDocument();
    expect(screen.getByText(DEFAULTS.join(', '))).toBeInTheDocument();
    expect(sends(fetchImpl)).toHaveLength(0);
    const confirm = screen.getByRole('group', { name: 'Confirm sending' });
    await act(async () => fireEvent.click(within(confirm).getByRole('button', { name: 'Send' })));
    await screen.findByText('Sent to 2 people.');
    const [[, init]] = sends(fetchImpl);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ to: DEFAULTS, replyTo: 'me@example.org', date: '2026-12-19', name: '' });
    expect(body.idempotencyKey).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(nav.share).not.toHaveBeenCalled();
    await press(/Share instead/);
    expect(nav.share).toHaveBeenCalledTimes(1);
    expect(buildPdf).toHaveBeenCalledTimes(1); // the same PDF
  });

  it('tells the user a copy goes to them, and not when they are a recipient', async () => {
    await setup();
    await press(/^Send$/);
    expect(screen.getByText('A copy will be sent to you (me@example.org).')).toBeInTheDocument();
    cleanup();
    await setup({ saved: { recipients: ['me@example.org'], replyTo: 'me@example.org' } });
    await press(/^Send$/);
    expect(screen.getByText('Send to 1 person?')).toBeInTheDocument();
    expect(screen.queryByText(/A copy will be sent/)).toBeNull();
  });

  it('Cancel sends nothing', async () => {
    const { fetchImpl } = await setup();
    await press(/^Send$/);
    await press('Cancel');
    expect(screen.queryByText(/Send to/)).toBeNull();
    expect(sends(fetchImpl)).toHaveLength(0);
  });

  it('falls back to Share by itself when the server send fails, and says why', async () => {
    const fetchImpl = server({ sendResult: () => json({ error: 'send_failed' }, 502) });
    const { nav } = await setup({ fetchImpl });
    await press(/^Send$/);
    await act(async () => fireEvent.click(within(screen.getByRole('group', { name: 'Confirm sending' })).getByRole('button', { name: 'Send' })));
    await waitFor(() => expect(nav.share).toHaveBeenCalledTimes(1));
    expect(nav.share.mock.calls[0][0].files[0].name).toBe('Order of Service - 19 December 2026.pdf');
    expect(screen.getByText(/couldn’t be sent.*Shared\./)).toBeInTheDocument();
  });

  it('asks for a tap when the browser refuses a share started too long after the press', async () => {
    const share = vi.fn(async () => {
      throw Object.assign(new Error('x'), { name: 'NotAllowedError' });
    });
    const fetchImpl = server({ sendResult: () => json({ error: 'daily_limit' }, 429) });
    const { nav } = await setup({ fetchImpl, nav: navShare(share) });
    await press(/^Send$/);
    await act(async () => fireEvent.click(within(screen.getByRole('group', { name: 'Confirm sending' })).getByRole('button', { name: 'Send' })));
    expect(await screen.findByRole('alert')).toHaveTextContent(/sending limit.*tap Share PDF/);
    share.mockResolvedValueOnce(undefined);
    await press(/Share PDF/);
    expect(nav.share).toHaveBeenCalledTimes(2);
  });

  it('can share instead of sending from the confirm step', async () => {
    const { fetchImpl, nav } = await setup();
    await press(/^Send$/);
    await press(/Share instead/);
    expect(nav.share).toHaveBeenCalledTimes(1);
    expect(sends(fetchImpl)).toHaveLength(0);
  });
});

describe('Send, other modes', () => {
  it('From the app: a failure offers Try again with the same idempotency key', async () => {
    let n = 0;
    const fetchImpl = server({ sendResult: () => (++n === 1 ? json({ error: 'provider_busy' }, 502) : json({ ok: true, sent: 1 })) });
    const { nav } = await setup({ fetchImpl, saved: { mode: 'app', name: 'Sam', replyTo: 'r@example.org', recipients: ['a@example.org'] } });
    await press(/^Send$/);
    expect(screen.getByText('Send to 1 person?')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Share instead/ })).toBeNull();
    await act(async () => fireEvent.click(within(screen.getByRole('group', { name: 'Confirm sending' })).getByRole('button', { name: 'Send' })));
    expect(await screen.findByRole('alert')).toHaveTextContent('busy');
    expect(nav.share).not.toHaveBeenCalled();
    await press('Try again');
    await screen.findByText('Sent to 1 person.');
    const [first, second] = sends(fetchImpl).map(([, init]) => JSON.parse(init.body));
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(first).toMatchObject({ to: ['a@example.org'], replyTo: 'r@example.org', name: 'Sam' });
  });

  it('Share from phone: opens the share sheet straight away, no confirm and no server send', async () => {
    const { fetchImpl, nav } = await setup({ saved: { mode: 'share', name: '', replyTo: null, recipients: null } });
    await press(/^Share$/);
    expect(nav.share).toHaveBeenCalledTimes(1);
    expect(sends(fetchImpl)).toHaveLength(0);
    expect(screen.getByText('Shared.')).toBeInTheDocument();
  });

  it('Share from phone without the Web Share API downloads the PDF', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    await setup({ nav: {}, saved: { mode: 'share', name: '', replyTo: null, recipients: null } });
    await press(/^Share$/);
    expect(createObjectURL).toHaveBeenCalled();
    expect(screen.getByText(/downloaded instead/)).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('shares whatever the mode while sending is not set up on the server', async () => {
    const fetchImpl = server({ enabled: false });
    const { nav } = await setup({ fetchImpl });
    await press(/^Share$/);
    expect(nav.share).toHaveBeenCalledTimes(1);
    expect(sends(fetchImpl)).toHaveLength(0);
  });

  it('with nobody to send to, says so and asks for the settings', async () => {
    const onOpenSettings = vi.fn();
    await setup({ saved: { mode: 'both', name: '', replyTo: null, recipients: [] }, onOpenSettings });
    await press(/^Send$/);
    expect(screen.getByRole('alert')).toHaveTextContent('Add someone to send to in ⋮ > Sending.');
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('has no settings button of its own: the ⋮ menu is the way in', async () => {
    await setup();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Send']);
    expect(screen.queryByRole('button', { name: /settings/i })).toBeNull();
  });
});

describe('Sending settings in the ⋮ menu', () => {
  // The app as App builds it: the menu's Sending item beside the Send button, both on one device.
  function App({ storage, fetchImpl, nav }) {
    const [request, setRequest] = useState(null);
    const item = sendMenuItem({ base: '/', fetchImpl });
    item.props.storage = storage;
    return (
      <>
        <SettingsMenu items={[item]} openRequest={request} />
        <SendPanel base="/" buildPdf={buildPdf} storage={storage} nav={nav} fetchImpl={fetchImpl} onOpenSettings={() => setRequest({ id: 'sending' })} />
      </>
    );
  }
  async function setupApp({ saved } = {}) {
    const storage = memoryStorage(saved);
    const fetchImpl = server();
    render(<App storage={storage} fetchImpl={fetchImpl} nav={navShare()} />);
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledWith('/api/me', expect.anything()));
    await act(async () => {});
    return { storage, fetchImpl };
  }
  const openSending = async () => {
    await press('Settings');
    await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: 'Sending' })));
    return screen.findByRole('dialog', { name: 'Sending' });
  };

  it('saves changes on the device, and Send follows them', async () => {
    const { storage, fetchImpl } = await setupApp();
    const dialog = await openSending();
    await waitFor(() => expect(within(dialog).getByLabelText('Reply address')).toHaveValue('me@example.org'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove x@example.org' }));
    fireEvent.change(within(dialog).getByLabelText('Email address to add'), { target: { value: 'New@Example.ORG' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /Add/ }));
    fireEvent.click(within(dialog).getByLabelText(/From the app/));
    expect(storage.saved()).toEqual({ mode: 'app', name: '', replyTo: 'me@example.org', recipients: ['y@example.org', 'New@example.org'] });
    await press('Close');
    expect(screen.queryByRole('dialog')).toBeNull();
    await press(/^Send$/);
    await act(async () => fireEvent.click(within(screen.getByRole('group', { name: 'Confirm sending' })).getByRole('button', { name: 'Send' })));
    await screen.findByText(/Sent to/);
    expect(JSON.parse(sends(fetchImpl)[0][1].body).to).toEqual(['y@example.org', 'New@example.org']);
  });

  it('a Send with nobody to send to opens the Sending panel', async () => {
    await setupApp({ saved: { mode: 'both', name: '', replyTo: null, recipients: [] } });
    await press(/^Send$/);
    expect(await screen.findByRole('dialog', { name: 'Sending' })).toBeInTheDocument();
  });

  it('a saved list wins over the server defaults on the next visit', async () => {
    await setup({ saved: { mode: 'both', name: '', replyTo: 'r@example.org', recipients: ['k@example.org'] } });
    await press(/^Send$/);
    expect(screen.getByText('Send to 1 person?')).toBeInTheDocument();
    expect(screen.getByText('k@example.org')).toBeInTheDocument();
  });
});

describe('SendSettings on its own', () => {
  const value = { mode: 'both', name: '', replyTo: 'me@example.org', recipients: ['a@example.org'] };

  it('refuses a bad or repeated address and flags a bad reply address', () => {
    const onChange = vi.fn();
    const { rerender } = render(<SendSettings value={value} onChange={onChange} />);
    const add = screen.getByLabelText('Email address to add');
    fireEvent.change(add, { target: { value: 'not-an-address' } });
    fireEvent.keyDown(add, { key: 'Enter' });
    expect(screen.getByRole('alert')).toHaveTextContent('doesn’t look like');
    fireEvent.change(add, { target: { value: 'A@example.org' } });
    fireEvent.click(screen.getByRole('button', { name: /Add/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('already');
    expect(onChange).not.toHaveBeenCalled();

    rerender(<SendSettings value={{ ...value, replyTo: 'me@' }} onChange={onChange} />);
    expect(screen.getByLabelText('Reply address')).toHaveAttribute('aria-invalid', 'true');
  });

  it('stops adding at 10', () => {
    const full = { ...value, recipients: Array.from({ length: 10 }, (_, i) => `p${i}@example.org`) };
    render(<SendSettings value={full} onChange={() => {}} />);
    expect(screen.getByLabelText('Email address to add')).toBeDisabled();
    expect(screen.getByText('(10 of 10)')).toBeInTheDocument();
  });

  it('says when sending from the app is not set up', () => {
    render(<SendSettings value={value} onChange={() => {}} appSendAvailable={false} />);
    expect(screen.getByRole('note')).toHaveTextContent('isn’t set up yet');
  });
});

describe('a press before the config has come', () => {
  it('waits for it, so the default recipients count', async () => {
    let release;
    const gate = new Promise((r) => (release = r));
    const inner = server();
    const fetchImpl = vi.fn(async (url, init) => {
      if (url.endsWith('api/me')) await gate;
      return inner(url, init);
    });
    render(<SendPanel base="/" buildPdf={buildPdf} storage={memoryStorage()} nav={navShare()} fetchImpl={fetchImpl} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
    });
    await act(async () => release());
    await screen.findByText('Send to 2 people?');
  });
});
