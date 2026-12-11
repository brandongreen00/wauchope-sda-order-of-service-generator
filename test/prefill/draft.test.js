// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { usePrefillDraft } from '../../src/prefill/draft.js';
import { emptyState } from '../../src/data/emptyState.js';

const NOW = new Date('2026-12-11T01:00:00Z');
const DAY = 86400000;
const KEY = 'oos-draft:cf:2026-12-12';
const incoming = {
  sabbath: { iso: '2026-12-12' },
  values: { 'people.av': 'Ann', 'hymns.closing.number': 305, 'hymns.closing.title': 'Trust and Obey' },
  flags: { 'people.av': [{ kind: 'placeholder', text: 'SOURCE LINE: Audio TBA' }] },
};
const mount = (over = {}) =>
  renderHook(() => usePrefillDraft({ build: 'cf', sabbathIso: '2026-12-12', initialState: emptyState(NOW), now: () => Date.now(), ...over }));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('usePrefillDraft', () => {
  it('applies prefill and removes a flag when its field is edited', () => {
    const { result } = mount();
    act(() => result.current.applyPrefill(incoming));
    expect(result.current.form.people.av).toBe('Ann');
    expect(result.current.flags['people.av']).toHaveLength(1);
    act(() => result.current.setForm((f) => ({ ...f, people: { ...f.people, av: 'Bob' } })));
    expect(result.current.flags['people.av']).toBeUndefined();
  });

  it('dismissFlag hides the flag and survives reload', () => {
    const a = mount();
    act(() => a.result.current.applyPrefill(incoming));
    act(() => a.result.current.dismissFlag('people.av'));
    expect(a.result.current.flags['people.av']).toBeUndefined();
    act(() => vi.advanceTimersByTime(600));
    a.unmount();
    const b = mount();
    act(() => b.result.current.applyPrefill(incoming));
    expect(b.result.current.flags['people.av']).toBeUndefined();
  });

  it('reload after a pastor correction keeps the hymn and offers Apply, which keeps a typed key', () => {
    const a = mount();
    act(() => a.result.current.applyPrefill(incoming));
    act(() => a.result.current.setForm((f) => ({ ...f, hymns: { ...f.hymns, closing: { ...f.hymns.closing, key: 'Eb' } } })));
    act(() => vi.advanceTimersByTime(600));
    a.unmount();
    const b = mount();
    expect(b.result.current.restoredAt).toBeGreaterThanOrEqual(NOW.getTime());
    act(() => b.result.current.applyPrefill({ ...incoming, values: { 'hymns.closing.number': 400, 'hymns.closing.title': 'Other' }, flags: {} }));
    expect(b.result.current.form.hymns.closing).toMatchObject({ number: 305, key: 'Eb' });
    expect(b.result.current.suggestions).toHaveLength(1);
    act(() => b.result.current.applySuggestion('hymns.closing'));
    expect(b.result.current.form.hymns.closing).toMatchObject({ number: 400, title: 'Other', key: 'Eb' });
    expect(b.result.current.suggestions).toHaveLength(0);
  });

  it('keeps a field cleared after prefill empty on reload', () => {
    const a = mount();
    act(() => a.result.current.applyPrefill(incoming));
    act(() => a.result.current.setForm((f) => ({ ...f, people: { ...f.people, av: '' } })));
    act(() => vi.advanceTimersByTime(600));
    a.unmount();
    const b = mount();
    act(() => b.result.current.applyPrefill(incoming));
    expect(b.result.current.form.people.av).toBe('');
  });

  it('saves on pagehide within 500 ms of a change', () => {
    const { result } = mount();
    act(() => result.current.setForm((f) => ({ ...f, people: { ...f.people, av: 'Quick' } })));
    expect(localStorage.getItem(KEY)).toBeNull();
    act(() => window.dispatchEvent(new Event('pagehide')));
    expect(JSON.parse(localStorage.getItem(KEY)).form.people.av).toBe('Quick');
  });

  it('does not save an untouched form', () => {
    mount();
    act(() => vi.advanceTimersByTime(1000));
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('deletes drafts for past Sabbaths and older than 14 days, keeps a draft for 12 Dec', () => {
    const fresh = (savedAt) => JSON.stringify({ savedAt, form: emptyState(NOW) });
    localStorage.setItem('oos-draft:cf:2026-12-05', fresh(NOW.getTime()));
    localStorage.setItem('oos-draft:cf:2026-12-19', fresh(NOW.getTime() - 15 * DAY));
    localStorage.setItem(KEY, fresh(NOW.getTime() - DAY));
    localStorage.setItem('oos-draft:pages:2026-12-05', fresh(NOW.getTime()));
    const { result } = mount();
    expect(localStorage.getItem('oos-draft:cf:2026-12-05')).toBeNull();
    expect(localStorage.getItem('oos-draft:cf:2026-12-19')).toBeNull();
    expect(localStorage.getItem('oos-draft:pages:2026-12-05')).not.toBeNull();
    expect(result.current.restoredAt).toBe(NOW.getTime() - DAY);
  });

  it('ignores corrupt JSON', () => {
    localStorage.setItem(KEY, '{nope');
    const { result } = mount();
    expect(result.current.restoredAt).toBeNull();
    expect(result.current.form).toEqual(emptyState(NOW));
  });

  it('never stores source lines or flag text', () => {
    const { result } = mount();
    act(() => result.current.applyPrefill({ ...incoming, sources: { worship: { sourceLines: ['SECRET RAW LINE'] } } }));
    act(() => vi.advanceTimersByTime(600));
    const saved = localStorage.getItem(KEY);
    expect(saved).not.toContain('SECRET RAW LINE');
    expect(saved).not.toContain('SOURCE LINE');
    expect(JSON.parse(saved).flags['people.av'].kinds).toEqual(['placeholder']);
  });

  it('clearDraft removes the saved draft and resets the form', () => {
    const { result } = mount();
    act(() => result.current.applyPrefill(incoming));
    act(() => vi.advanceTimersByTime(600));
    act(() => result.current.clearDraft());
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(result.current.form.people.av).toBe('');
    act(() => window.dispatchEvent(new Event('pagehide')));
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
