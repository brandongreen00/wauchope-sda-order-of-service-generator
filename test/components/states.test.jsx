// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within, act } from '@testing-library/react';

const loadPrefill = vi.fn();
vi.mock('../../src/prefill/client.js', () => ({ loadPrefill: (...a) => loadPrefill(...a) }));
vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn() }));
vi.mock('../../src/pdf/OrderOfServicePDF.jsx', () => ({ default: () => null }));

const App = (await import('../../src/App.jsx')).default;
const { DRAFT_PREFIX } = await import('../../src/prefill/draft.js');

const WED = '2026-12-09T09:42:00.000Z';
const THU = '2026-12-10T08:42:00.000Z'; // Thu 7:42 pm in Sydney (UTC+11)

function prefill(over = {}) {
  return {
    values: { 'people.av': 'Sam Lee', 'people.pianist': 'Ana Cho' },
    flags: {},
    sources: { bulletin: { id: 'b1', receivedAt: THU, block: 'thisWeek', date: '2026-12-12' }, worship: null, otherWorship: [] },
    notices: [],
    ...over,
  };
}
const ok = (p) => ({ status: 'ok', prefill: p });

const live = () => document.querySelector('.prefill-summary__live');
const toggle = () => document.querySelector('.prefill-summary__toggle');
const generate = () => screen.getByRole('button', { name: 'Generate PDF' });

async function renderApp(result) {
  loadPrefill.mockResolvedValue(result);
  const view = render(<App />);
  await waitFor(() => expect(toggle().textContent).not.toMatch(/Checking emails/));
  return view;
}

beforeEach(() => {
  vi.stubGlobal('__PREFILL__', true);
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => [] }));
  localStorage.clear();
  loadPrefill.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('app states', () => {
  it('loading: shows "Checking emails…" and the form is usable', async () => {
    loadPrefill.mockReturnValue(new Promise(() => {}));
    render(<App />);
    expect(toggle().textContent).toContain('Checking emails…');
    expect(generate()).toBeEnabled();
  });

  it('all good: line names the sources, collapsed, with the count', async () => {
    const worship = { id: 'w1', receivedAt: '2026-12-11T01:00:00.000Z', subject: 'Hymns', sourceLines: ['Closing: 12'] };
    await renderApp(ok(prefill({
      flags: { 'people.av': [{ kind: 'uncertain', text: 'Check this' }], 'people.pianist': [{ kind: 'placeholder', text: 'TBA' }] },
      sources: { bulletin: { id: 'b1', receivedAt: THU, block: 'thisWeek', date: '2026-12-12' }, worship, otherWorship: [] },
    })));
    expect(toggle().textContent).toContain("Prefilled from the 12 Dec bulletin and the pastor's email of 11 Dec · 2 to check");
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(generate()).toBeEnabled();
  });

  it('nothing saved: message with a link to the setup steps', async () => {
    await renderApp({ status: 'empty', prefill: prefill({ values: {}, sources: { bulletin: null, worship: null, otherWorship: [] }, notices: [{ kind: 'nothingSaved', text: 'No emails received yet. Forwarding may not be set up.' }] }) });
    expect(toggle().textContent).toContain('No emails received yet. Forwarding may not be set up.');
    expect(screen.getByRole('link', { name: 'Setup steps' }).getAttribute('href')).toMatch(/docs\/cloudflare-setup\.md$/);
    expect(generate()).toBeEnabled();
  });

  it('no worship email yet: on the line, roster still applied', async () => {
    await renderApp(ok(prefill({ notices: [{ kind: 'noWorship', text: 'No worship email found for 19 Dec' }] })));
    expect(toggle().textContent).toContain('No worship email found for 19 Dec');
    expect(screen.getByLabelText('AV')).toHaveValue('Sam Lee');
    expect(generate()).toBeEnabled();
  });

  it('one email unreadable', async () => {
    await renderApp({ status: 'partial', prefill: prefill({ notices: [{ kind: 'unreadable', text: "Couldn't read the pastor's email" }] }) });
    expect(toggle().textContent).toContain("Couldn't read the pastor's email");
    expect(screen.getByLabelText('AV')).toHaveValue('Sam Lee');
    expect(generate()).toBeEnabled();
  });

  it('forwarded email ignored', async () => {
    await renderApp(ok(prefill({ notices: [{ kind: 'ignoredForward', text: "A forwarded email wasn't a bulletin or worship email" }] })));
    expect(toggle().textContent).toContain("A forwarded email wasn't a bulletin or worship email");
    expect(generate()).toBeEnabled();
  });

  it('signed out: banner and line, with a top-level link back to the app', async () => {
    await renderApp({ status: 'signedOut' });
    expect(toggle().textContent).toContain('Signed out. Sign in again to load prefill.');
    const banner = document.querySelector('.banner');
    expect(banner.textContent).toBe('Signed out. Sign in again to load prefill. Your typing is saved on this device.');
    const link = within(banner).getByRole('link', { name: 'Sign in again' });
    expect(link).toHaveAttribute('target', '_top');
    expect(generate()).toBeEnabled();
  });

  it('network error: message and Retry; a successful Retry replaces the error with the result', async () => {
    await renderApp({ status: 'network' });
    expect(toggle().textContent).toContain("Couldn't reach the server");
    loadPrefill.mockResolvedValue(ok(prefill()));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(toggle().textContent).toContain('Prefilled from the 12 Dec bulletin'));
    expect(screen.queryByText("Couldn't reach the server")).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(loadPrefill).toHaveBeenCalledTimes(2);
    expect(generate()).toBeEnabled();
  });

  it('stale: banner above the form', async () => {
    await renderApp(ok(prefill({ notices: [{ kind: 'stale', text: 'Latest bulletin arrived 10 days ago. Check forwarding.' }] })));
    expect(document.querySelector('.banner').textContent).toBe('Latest bulletin arrived 10 days ago. Check forwarding.');
    expect(generate()).toBeEnabled();
  });

  it('Tuesday: last week\'s bulletin on the line, the no-worship note inside', async () => {
    await renderApp(ok(prefill({
      notices: [
        { kind: 'lastWeeksBulletin', text: "Roster from last week's bulletin — may change" },
        { kind: 'noWorship', text: 'No worship email found for 19 Dec' },
      ],
    })));
    expect(toggle().textContent).toMatch(/Last week's bulletin/);
    expect(screen.queryByText('No worship email found for 19 Dec')).toBeNull();
    fireEvent.click(toggle());
    expect(screen.getByText('No worship email found for 19 Dec')).toBeInTheDocument();
  });

  it('stale plus signed out: both banners, signed out on the line', async () => {
    await renderApp({ status: 'signedOut', prefill: prefill({ notices: [{ kind: 'stale', text: 'Latest bulletin arrived 10 days ago. Check forwarding.' }] }) });
    expect(document.querySelectorAll('.banner')).toHaveLength(2);
    expect(toggle().textContent).toContain('Signed out');
    fireEvent.click(toggle());
    expect(within(document.querySelector('.prefill-summary__panel')).getByText(/Latest bulletin arrived 10 days ago/)).toBeInTheDocument();
  });

  it('announces the result in a status region when loading finishes', async () => {
    await renderApp(ok(prefill()));
    expect(live()).toHaveAttribute('role', 'status');
    expect(live().textContent).toContain('Prefill result: Prefilled from the 12 Dec bulletin');
  });

  it('restored draft: shows when it was saved', async () => {
    const key = `${DRAFT_PREFIX}cf:`;
    const { emptyState } = await import('../../src/data/emptyState.js');
    const { comingSabbath } = await import('../../src/prefill/sabbath.js');
    const form = emptyState();
    form.people.av = 'Typed Tom';
    localStorage.setItem(key + comingSabbath().iso, JSON.stringify({ v: 1, savedAt: Date.now() - 1000, form, prefilled: {}, dismissed: {}, flags: {} }));
    await renderApp(ok(prefill({ values: {} })));
    expect(live().textContent).toMatch(/Restored your saved form from \w{3} \d{1,2}:\d{2} (am|pm)/);
    expect(screen.getByLabelText('AV')).toHaveValue('Typed Tom');
  });
});

describe('flags in the app', () => {
  const flagged = () => ok(prefill({
    flags: {
      'people.av': [{ kind: 'uncertain', text: 'Check this name' }],
      'people.pianist': [{ kind: 'info', text: 'Chosen by the music team' }],
    },
  }));

  it('count drops on edit and on "Looks right"; info flags are never counted', async () => {
    await renderApp(flagged());
    expect(toggle().textContent).toContain('· 1 to check');
    fireEvent.change(screen.getByLabelText('AV'), { target: { value: 'Someone else' } });
    expect(toggle().textContent).not.toContain('to check');
    expect(screen.queryByText(/Check this name/)).toBeNull();
    expect(screen.getByText(/Chosen by the music team/)).toBeInTheDocument();
  });

  it('"Looks right" dismisses, and the dismissal survives a remount', async () => {
    const view = await renderApp(flagged());
    fireEvent.click(screen.getByRole('button', { name: 'Looks right: AV' }));
    expect(toggle().textContent).not.toContain('to check');
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    view.unmount();
    await renderApp(flagged());
    expect(toggle().textContent).not.toContain('to check');
    expect(screen.queryByText(/Check this name/)).toBeNull();
  });

  it('every flag is linked to its field with aria-describedby', async () => {
    await renderApp(flagged());
    for (const [label, text] of [['AV', 'Check this name'], ['Pianist', 'Chosen by the music team']]) {
      const input = screen.getByLabelText(label);
      const target = document.getElementById(input.getAttribute('aria-describedby'));
      expect(target.textContent).toContain(text);
    }
  });

  it('source lines with markup show as literal text', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    await renderApp(ok(prefill({
      sources: { bulletin: null, worship: { id: 'w', receivedAt: THU, subject: evil, sourceLines: [evil, 'Closing: 12'] }, otherWorship: [] },
    })));
    fireEvent.click(toggle());
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('.source-lines').textContent).toContain(evil);
    expect(screen.getByText(/arrived Thu 7:42 pm/)).toBeInTheDocument();
  });

  it('expanded summary shows sources, other worship emails and quoted lines', async () => {
    await renderApp(ok(prefill({
      sources: {
        bulletin: { id: 'b', receivedAt: THU, block: 'thisWeek', date: '2026-12-12' },
        worship: { id: 'w', receivedAt: THU, subject: 'Hymns for Sabbath', sourceLines: ['Closing: 12'] },
        otherWorship: [{ id: 'o', receivedAt: WED, subject: 'Older hymns' }],
      },
    })));
    expect(document.querySelector('.prefill-summary__panel')).toBeEmptyDOMElement();
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(toggle().getAttribute('aria-controls')).toBe(document.querySelector('.prefill-summary__panel').id);
    expect(screen.getByText(/Bulletin for 12 Dec — arrived Thu 7:42 pm/)).toBeInTheDocument();
    expect(screen.getByText(/Hymns for Sabbath/)).toBeInTheDocument();
    expect(screen.getByText(/Older hymns/)).toBeInTheDocument();
    expect(screen.getByText('Closing: 12')).toBeInTheDocument();
  });
});

describe('clear saved draft', () => {
  it('asks first; Cancel keeps everything', async () => {
    await renderApp(ok(prefill()));
    fireEvent.click(screen.getByRole('button', { name: 'Clear saved draft' }));
    expect(screen.getByText(/Clear everything typed for \d+ \w+\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('AV')).toHaveValue('Sam Lee');
    expect(loadPrefill).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Clear saved draft' })).toBeInTheDocument();
  });

  it('Clear empties the form, deletes the draft and re-runs the load', async () => {
    await renderApp(ok(prefill()));
    fireEvent.change(screen.getByLabelText('Pianist'), { target: { value: 'Typed' } });
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(Object.keys(localStorage).some((k) => k.startsWith(DRAFT_PREFIX))).toBe(true);
    loadPrefill.mockResolvedValue(ok(prefill({ values: {} })));
    fireEvent.click(screen.getByRole('button', { name: 'Clear saved draft' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(loadPrefill).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText('AV')).toHaveValue('');
    expect(screen.getByLabelText('Pianist')).toHaveValue('');
    expect(Object.keys(localStorage).some((k) => k.startsWith(DRAFT_PREFIX))).toBe(false);
    expect(generate()).toBeEnabled();
  });
});

describe('restored note and cancelling', () => {
  it('the "Restored your saved form" note disappears after Clear', async () => {
    const { emptyState } = await import('../../src/data/emptyState.js');
    const { comingSabbath } = await import('../../src/prefill/sabbath.js');
    const form = emptyState();
    form.people.av = 'Typed Tom';
    localStorage.setItem(`${DRAFT_PREFIX}cf:${comingSabbath().iso}`, JSON.stringify({ v: 1, savedAt: Date.now() - 1000, form, prefilled: {}, dismissed: {}, flags: {} }));
    await renderApp(ok(prefill({ values: {} })));
    expect(live().textContent).toMatch(/Restored your saved form/);
    fireEvent.click(screen.getByRole('button', { name: 'Clear saved draft' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(loadPrefill).toHaveBeenCalledTimes(2));
    expect(live().textContent).not.toMatch(/Restored your saved form/);
  });

  it('leaving aborts the load in flight and applies nothing from it', async () => {
    let resolve;
    loadPrefill.mockReturnValue(new Promise((r) => { resolve = r; }));
    const view = render(<App />);
    await waitFor(() => expect(loadPrefill).toHaveBeenCalled());
    const { signal } = loadPrefill.mock.calls[0][0];
    expect(signal.aborted).toBe(false);
    view.unmount();
    expect(signal.aborted).toBe(true);
    resolve(ok(prefill()));
    await Promise.resolve();
    expect(localStorage.length).toBe(0);
  });

  it('Retry aborts the earlier load and ignores an aborted result', async () => {
    loadPrefill.mockResolvedValueOnce({ status: 'network' });
    render(<App />);
    await waitFor(() => expect(toggle().textContent).toContain("Couldn't reach the server"));
    loadPrefill.mockResolvedValueOnce({ status: 'aborted' });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(loadPrefill).toHaveBeenCalledTimes(2));
    expect(toggle().textContent).toContain('Checking emails');
    expect(loadPrefill.mock.calls[0][0].signal.aborted).toBe(true);
  });
});
