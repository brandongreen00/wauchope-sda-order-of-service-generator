// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';

const loadPrefill = vi.fn();
vi.mock('../../src/prefill/client.js', () => ({ loadPrefill: (...a) => loadPrefill(...a) }));
vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn() }));
vi.mock('../../src/pdf/OrderOfServicePDF.jsx', () => ({ default: () => null }));

const PrefillRefresh = (await import('../../src/components/PrefillRefresh.jsx')).default;
const { DONE_MS, progressText, progressFraction, doneText } = await import('../../src/components/PrefillRefresh.jsx');
const App = (await import('../../src/App.jsx')).default;

const btn = () => screen.getByRole('button', { name: /Refresh/ });
const text = () => document.querySelector('.prefill-refresh__text')?.textContent ?? '';
const bar = () => document.querySelector('[role="progressbar"]');

// A load the test finishes by hand, so the running state can be looked at.
function pending() {
  let progress;
  let finish;
  loadPrefill.mockImplementationOnce(({ onProgress }) => {
    progress = (p) => act(() => onProgress(p));
    return new Promise((resolve) => {
      finish = (r) => resolve(r);
    });
  });
  return { progress: (p) => progress(p), finish: (r) => act(async () => finish(r)) };
}

beforeEach(() => {
  vi.stubGlobal('__PREFILL__', true);
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => [] }));
  localStorage.clear();
  loadPrefill.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('helpers', () => {
  it('words each stage and moves the bar forward', () => {
    expect(progressText({ stage: 'checking' })).toBe('Checking the connection…');
    expect(progressText({ stage: 'listing' })).toBe('Looking for emails…');
    expect(progressText({ stage: 'reading', done: 2, total: 4 })).toBe('Reading emails 2 of 4');
    expect(progressText({ stage: 'filling', done: 4, total: 4 })).toBe('Filling the form…');
    const f = [
      progressFraction({ stage: 'checking', done: 0, total: 0 }),
      progressFraction({ stage: 'listing', done: 0, total: 0 }),
      progressFraction({ stage: 'reading', done: 0, total: 4 }),
      progressFraction({ stage: 'reading', done: 2, total: 4 }),
      progressFraction({ stage: 'reading', done: 4, total: 4 }),
      progressFraction({ stage: 'filling', done: 4, total: 4 }),
    ];
    expect([...f].sort((a, b) => a - b)).toEqual(f);
    expect(f.at(-1)).toBeLessThan(1);
    expect(doneText(2)).toBe('Up to date, 2 new');
    expect(doneText(0)).toBe('Up to date, nothing new');
    expect(doneText(null)).toBe('Up to date');
  });
});

describe('Refresh button', () => {
  it('idle: an enabled button, no bar, no text', () => {
    render(<PrefillRefresh onResult={() => 0} />);
    expect(btn()).toBeEnabled();
    expect(bar()).toBeNull();
    expect(text()).toBe('');
  });

  it('running: disabled, a bar and "Reading emails 2 of 4"; a second press does nothing', async () => {
    const load = pending();
    render(<PrefillRefresh onResult={() => 0} />);
    fireEvent.click(btn());
    await waitFor(() => expect(btn()).toBeDisabled());
    expect(bar()).not.toBeNull();
    await load.progress({ stage: 'reading', done: 2, total: 4 });
    expect(text()).toBe('Reading emails 2 of 4');
    expect(bar().getAttribute('aria-valuenow')).toBe(String(Math.round(progressFraction({ stage: 'reading', done: 2, total: 4 }) * 100)));
    fireEvent.click(btn());
    fireEvent.click(btn());
    expect(loadPrefill).toHaveBeenCalledTimes(1);
    await load.finish({ status: 'ok', prefill: {}, emailIds: [] });
  });

  it('finished: "Up to date, 2 new" for a few seconds, then back to idle and pressable again', async () => {
    const load = pending();
    const onResult = vi.fn(() => 2);
    render(<PrefillRefresh onResult={onResult} />);
    fireEvent.click(btn());
    await waitFor(() => expect(btn()).toBeDisabled());
    vi.useFakeTimers();
    const result = { status: 'ok', prefill: {}, emailIds: ['a', 'b'] };
    await load.finish(result);
    expect(onResult).toHaveBeenCalledWith(result);
    expect(text()).toBe('Up to date, 2 new');
    expect(btn()).toBeEnabled();
    expect(bar()).toBeNull();
    act(() => vi.advanceTimersByTime(DONE_MS + 10));
    expect(text()).toBe('');
    vi.useRealTimers();
    loadPrefill.mockResolvedValueOnce({ status: 'ok', prefill: {}, emailIds: [] });
    fireEvent.click(btn());
    await waitFor(() => expect(loadPrefill).toHaveBeenCalledTimes(2));
  });

  it('says "nothing new" when nothing is', async () => {
    const load = pending();
    render(<PrefillRefresh onResult={() => 0} />);
    fireEvent.click(btn());
    await waitFor(() => expect(btn()).toBeDisabled());
    await load.finish({ status: 'ok', prefill: {}, emailIds: [] });
    expect(text()).toBe('Up to date, nothing new');
  });

  it.each(['signedOut', 'network'])('%s: no "Up to date", the result goes to the summary, the button comes back', async (status) => {
    const load = pending();
    const onResult = vi.fn(() => null);
    render(<PrefillRefresh onResult={onResult} />);
    fireEvent.click(btn());
    await waitFor(() => expect(btn()).toBeDisabled());
    await load.finish({ status });
    expect(onResult).toHaveBeenCalledWith({ status });
    expect(text()).toBe('');
    expect(btn()).toBeEnabled();
  });

  it('unmounting while running cancels the load and applies nothing', async () => {
    let signal;
    loadPrefill.mockImplementationOnce(({ signal: s }) => {
      signal = s;
      return new Promise(() => {});
    });
    const onResult = vi.fn();
    const view = render(<PrefillRefresh onResult={onResult} />);
    fireEvent.click(btn());
    await waitFor(() => expect(signal).toBeDefined());
    view.unmount();
    expect(signal.aborted).toBe(true);
    expect(onResult).not.toHaveBeenCalled();
  });
});

describe('in the app', () => {
  const THU = '2026-12-10T08:42:00.000Z';
  const prefill = (av) => ({
    values: { 'people.av': av },
    flags: {},
    sources: { bulletin: { id: 'b1', receivedAt: THU, block: 'thisWeek', date: '2026-12-12' }, worship: null, otherWorship: [] },
    notices: [],
  });

  it('shows Refresh in the Cloudflare build; a changed email comes back as a suggestion, never over typing', async () => {
    loadPrefill.mockResolvedValueOnce({ status: 'ok', prefill: prefill('Sam Lee'), emailIds: ['a'] });
    render(<App />);
    await waitFor(() => expect(document.querySelector('.prefill-summary__toggle').textContent).not.toMatch(/Checking emails/));
    const av = () => document.querySelector('input[value="Sam Lee"], input[value="Typed By Hand"]');
    expect(av().value).toBe('Sam Lee');
    fireEvent.change(av(), { target: { value: 'Typed By Hand' } });

    loadPrefill.mockResolvedValueOnce({ status: 'ok', prefill: prefill('Ana Cho'), emailIds: ['a', 'b'] });
    fireEvent.click(btn());
    await waitFor(() => expect(text()).toBe('Up to date, 1 new'));
    expect(av().value).toBe('Typed By Hand');
    fireEvent.click(document.querySelector('.prefill-summary__toggle'));
    expect(screen.getByRole('button', { name: /Apply suggestion/ })).toBeInTheDocument();
  });

  it('is not there while the first load runs, nor when prefill is off', async () => {
    loadPrefill.mockReturnValue(new Promise(() => {}));
    const view = render(<App />);
    expect(screen.queryByRole('button', { name: /Refresh/ })).toBeNull();
    view.unmount();
    vi.stubGlobal('__PREFILL__', false);
    render(<App />);
    expect(screen.queryByRole('button', { name: /Refresh/ })).toBeNull();
  });
});
