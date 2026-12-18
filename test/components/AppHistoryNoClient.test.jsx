// @vitest-environment happy-dom
// The history client can't be loaded at all: a Share still builds the songs snapshot and reports
// that the history wasn't updated, instead of skipping the save silently.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';

const catalogue = JSON.parse(readFileSync(join(process.cwd(), 'public/hymns.json'), 'utf8'));
const loadPrefill = vi.fn();
vi.mock('../../src/prefill/client.js', () => ({ loadPrefill: (...a) => loadPrefill(...a) }));
vi.mock('../../src/history/client.js', () => {
  throw new Error('chunk failed to load');
});
vi.mock('@react-pdf/renderer', () => ({ pdf: () => ({ toBlob: async () => new Blob(['%PDF-1.4 x'], { type: 'application/pdf' }) }) }));
vi.mock('../../src/pdf/OrderOfServicePDF.jsx', () => ({ default: () => null }));
vi.mock('../../src/components/OrderForm.jsx', () => ({ default: ({ send }) => <div>{send}</div> }));

const App = (await import('../../src/App.jsx')).default;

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
  loadPrefill.mockReset().mockResolvedValue({
    status: 'ok',
    prefill: { values: { 'hymns.closing.number': 73, 'hymns.closing.title': 'Holy, Holy, Holy' }, flags: {}, sources: null, notices: [] },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('App when the history client will not load', () => {
  it('a Share reports that the hymn history was not updated', async () => {
    render(<App />);
    await screen.findByRole('button', { name: /^Share$/ });
    await act(async () => {});
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /^Share$/ })));
    expect(await screen.findByText(/The hymn history wasn’t updated\./)).toBeInTheDocument();
  });
});
