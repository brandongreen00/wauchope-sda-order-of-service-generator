// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import OrderForm from '../../src/components/OrderForm.jsx';
import { emptyState } from '../../src/data/emptyState.js';

beforeEach(() => vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => [] })));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// The form is rendered from `rendered`, but setState is applied to `latest`: a prefill landed in
// between and the section has not re-rendered, so its props are stale.
function setup() {
  const rendered = emptyState(new Date('2026-12-11T01:00:00Z'));
  let latest = {
    ...rendered,
    people: { ...rendered.people, av: 'Prefilled AV' },
    classes: { ...rendered.classes, frontOfChurch: 'Prefilled class' },
    hymns: { ...rendered.hymns, closing: { ...rendered.hymns.closing, number: 305, title: 'Trust and Obey' } },
  };
  const setState = vi.fn((arg) => {
    latest = typeof arg === 'function' ? arg(latest) : arg;
  });
  render(<OrderForm state={rendered} setState={setState} onGenerate={() => {}} generating={false} flags={{}} suggestions={[]} prefill={{ status: 'off' }} highlight={new Set()} />);
  return { get latest() { return latest; } };
}

describe('form updates use the latest state', () => {
  it('a people edit keeps a prefilled value in another field', () => {
    const s = setup();
    fireEvent.change(screen.getByLabelText('Pianist'), { target: { value: 'Typed' } });
    expect(s.latest.people).toMatchObject({ av: 'Prefilled AV', pianist: 'Typed' });
  });
  it('a class edit keeps other prefilled fields', () => {
    const s = setup();
    fireEvent.change(screen.getByLabelText('Back of Church'), { target: { value: 'Typed' } });
    expect(s.latest.classes).toMatchObject({ frontOfChurch: 'Prefilled class', backOfChurch: 'Typed' });
    expect(s.latest.people.av).toBe('Prefilled AV');
  });
  it('a date edit keeps the other parts of the form', () => {
    const s = setup();
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '19' } });
    expect(s.latest.date.day).toBe('19');
    expect(s.latest.people.av).toBe('Prefilled AV');
  });
  it('a hymn key change keeps the prefilled hymn in the same slot', () => {
    const s = setup();
    fireEvent.change(within(screen.getByText('Closing Hymn').closest('.song-row')).getByLabelText('Key'), { target: { value: 'Eb' } });
    expect(s.latest.hymns.closing).toMatchObject({ number: 305, title: 'Trust and Obey', key: 'Eb' });
  });
  it('the children\'s story toggle keeps prefilled values', () => {
    const s = setup();
    fireEvent.click(screen.getByRole('checkbox', { name: /children/i }));
    expect(s.latest.people.av).toBe('Prefilled AV');
  });
});
