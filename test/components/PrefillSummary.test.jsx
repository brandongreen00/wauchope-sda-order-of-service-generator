// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import PrefillSummary, { PrefillBanners, arrivedTime, countToCheck, shortDate, summaryStates } from '../../src/components/PrefillSummary.jsx';

afterEach(cleanup);

const THU = '2026-12-10T08:42:00.000Z';
const sources = { bulletin: { id: 'b', receivedAt: THU, block: 'thisWeek', date: '2026-12-12' }, worship: null, otherWorship: [] };

describe('helpers', () => {
  it('formats Sydney times', () => {
    expect(arrivedTime(THU)).toBe('Thu 7:42 pm');
    expect(shortDate('2026-12-11T20:00:00.000Z')).toBe('12 Dec'); // already Saturday in Sydney
  });

  it('counts fields with at least one check flag, never info', () => {
    expect(countToCheck({
      a: [{ kind: 'info' }],
      b: [{ kind: 'info' }, { kind: 'placeholder' }],
      c: [{ kind: 'story' }, { kind: 'uncertain' }],
    })).toBe(2);
    expect(countToCheck({})).toBe(0);
  });

  it('orders states by priority', () => {
    const states = summaryStates({
      status: 'signedOut',
      notices: [
        { kind: 'noWorship', text: 'w' },
        { kind: 'stale', text: 's' },
        { kind: 'lastWeeksBulletin', text: 'l' },
        { kind: 'ignoredForward', text: 'i' },
        { kind: 'unreadable', text: 'u' },
        { kind: 'nothingSaved', text: 'n' },
      ],
    });
    expect(states.map((s) => s.key)).toEqual(['signedOut', 'stale', 'lastWeeks', 'unreadable', 'nothingSaved', 'noWorship', 'ignored']);
    expect(summaryStates({ status: 'network', notices: [] })[0].key).toBe('network');
  });
});

describe('PrefillSummary', () => {
  it('is hidden when prefill is off (Pages build)', () => {
    const { container } = render(<PrefillSummary prefill={{ status: 'off', notices: [], sources: null }} flags={{}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('is collapsed by default and toggles', () => {
    render(<PrefillSummary prefill={{ status: 'ok', notices: [], sources }} flags={{ 'people.av': [{ kind: 'uncertain', text: 'x' }] }} />);
    const btn = screen.getByRole('button', { name: /Prefilled from the 12 Dec bulletin · 1 to check/ });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Bulletin for 12 Dec — arrived Thu 7:42 pm/)).toBeInTheDocument();
  });

  it('omits the count at zero', () => {
    render(<PrefillSummary prefill={{ status: 'ok', notices: [], sources }} flags={{}} />);
    expect(screen.getByRole('button').textContent).not.toContain('to check');
  });

  it('lists Apply suggestions inside and calls back', () => {
    const onApplySuggestion = vi.fn();
    render(
      <PrefillSummary
        prefill={{ status: 'ok', notices: [], sources }}
        flags={{}}
        suggestions={[{ path: 'people.av', value: 'New Person' }]}
        onApplySuggestion={onApplySuggestion}
      />,
    );
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply suggestion: AV' }));
    expect(onApplySuggestion).toHaveBeenCalledWith('people.av');
  });

  it('source lines sit in a scrolling, wrapping box as plain text', () => {
    const worship = { id: 'w', receivedAt: THU, subject: 's', sourceLines: ['<b>bold</b> ' + 'x'.repeat(300)] };
    const { container } = render(<PrefillSummary prefill={{ status: 'ok', notices: [], sources: { ...sources, worship } }} flags={{}} />);
    fireEvent.click(screen.getAllByRole('button')[0]);
    const box = container.querySelector('.source-lines');
    expect(box.querySelector('b')).toBeNull();
    expect(box.textContent).toContain('<b>bold</b>');
  });

  it('Retry only on a network error', () => {
    const onRetry = vi.fn();
    render(<PrefillSummary prefill={{ status: 'network', notices: [], sources: null }} flags={{}} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('PrefillBanners', () => {
  it('shows nothing for other states', () => {
    const { container } = render(<PrefillBanners prefill={{ status: 'ok', notices: [], sources }} appPath="/app/" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('signed-out link goes to the app path', () => {
    render(<PrefillBanners prefill={{ status: 'signedOut', notices: [] }} appPath="/app/" />);
    expect(screen.getByRole('link', { name: 'Sign in again' })).toHaveAttribute('href', '/app/');
  });
});
