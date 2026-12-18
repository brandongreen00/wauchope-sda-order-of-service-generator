// @vitest-environment happy-dom
// The hymn history wiring in App (Cloudflare build): a Send/Share before the history GET has
// answered still saves the week, and the form's history context is null when there is nothing usable.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { useHymnHistory } from '../../src/history/context.js';

const catalogue = JSON.parse(readFileSync(join(process.cwd(), 'public/hymns.json'), 'utf8'));

const loadPrefill = vi.fn();
const fetchHistory = vi.fn();
const saveWeek = vi.fn();
vi.mock('../../src/prefill/client.js', () => ({ loadPrefill: (...a) => loadPrefill(...a) }));
vi.mock('../../src/history/client.js', () => ({
  fetchHistory: (...a) => fetchHistory(...a),
  saveWeek: (...a) => saveWeek(...a),
}));
vi.mock('@react-pdf/renderer', () => ({ pdf: () => ({ toBlob: async () => new Blob(['%PDF-1.4 x'], { type: 'application/pdf' }) }) }));
vi.mock('../../src/pdf/OrderOfServicePDF.jsx', () => ({ default: () => null }));
// Records the context value the form sees on each render.
const seen = [];
vi.mock('../../src/components/OrderForm.jsx', async () => {
  const { useHymnHistory: use } = await import('../../src/history/context.js');
  return {
    default: function OrderFormProbe({ send, onGenerate }) {
      seen.push(use());
      return (
        <div>
          <button type="button" onClick={onGenerate}>Generate PDF</button>
          {send}
        </div>
      );
    },
  };
});

const App = (await import('../../src/App.jsx')).default;

const CLOSING = { number: 73, title: 'Holy, Holy, Holy' };
const prefillWithClosing = {
  status: 'ok',
  prefill: { values: { 'hymns.closing.number': CLOSING.number, 'hymns.closing.title': CLOSING.title }, flags: {}, sources: null, notices: [] },
};
const lastContext = () => seen[seen.length - 1];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T00:00:00Z') });
  vi.stubGlobal('__PREFILL__', true);
  vi.stubGlobal('fetch', async (url) => {
    const u = String(url);
    const json = (body) => ({ ok: true, status: 200, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => body });
    if (u.endsWith('hymns.json')) return json(catalogue);
    if (u.endsWith('api/me')) return json({ email: 'me@example.org', send: { enabled: false, defaultRecipients: [] } });
    return json([]);
  });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  localStorage.clear();
  seen.length = 0;
  loadPrefill.mockReset().mockResolvedValue(prefillWithClosing);
  fetchHistory.mockReset();
  saveWeek.mockReset().mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderApp() {
  render(<App />);
  // The prefilled closing hymn is in the form once the prefill has applied; Share is the send button's name.
  await screen.findByRole('button', { name: /^Share$/ });
  await act(async () => {});
}
const share = () => act(async () => fireEvent.click(screen.getByRole('button', { name: /^Share$/ })));

describe('App and the hymn history', () => {
  it('a Share before the history GET has answered still saves the week', async () => {
    fetchHistory.mockReturnValue(new Promise(() => {})); // hangs
    await renderApp();
    await share();
    await waitFor(() => expect(saveWeek).toHaveBeenCalledTimes(1));
    const arg = saveWeek.mock.calls[0][0];
    expect(arg.date).toBe('2026-12-19');
    expect(arg.songs).toEqual([{ slot: 'closing', number: CLOSING.number, title: CLOSING.title }]);
    expect(screen.queryByText(/hymn history wasn’t updated/)).toBeNull();
  });

  it('a Share before the history GET has answered reports a failed save', async () => {
    fetchHistory.mockReturnValue(new Promise(() => {}));
    saveWeek.mockResolvedValue(false);
    await renderApp();
    await share();
    expect(await screen.findByText(/The hymn history wasn’t updated\./)).toBeInTheDocument();
  });

  it('with songs on the form but a history of services with no usable songs, the context is null', async () => {
    fetchHistory.mockResolvedValue({ v: 1, services: { '2026-12-12': [{ slot: 'closing', number: null, title: '' }], '2026-12-05': 'junk' } });
    await renderApp();
    await act(async () => {});
    expect(lastContext()).toBeNull();
  });

  it('the context is there once a history with usable songs has been read', async () => {
    fetchHistory.mockResolvedValue({ v: 1, services: { '2026-12-12': [{ slot: 'closing', number: 73, title: 'Holy, Holy, Holy' }] } });
    await renderApp();
    await waitFor(() => expect(lastContext()).not.toBeNull());
    expect(lastContext().serviceIso).toBe('2026-12-19');
    expect(lastContext().index.isEmpty).toBe(false);
  });
});
