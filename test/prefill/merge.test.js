import { describe, it, expect } from 'vitest';
import { merge } from '../../src/prefill/draft.js';
import { emptyState } from '../../src/data/emptyState.js';

const NOW = new Date('2026-12-11T01:00:00Z');
const incoming = (over = {}) => ({
  sabbath: { iso: '2026-12-12' },
  values: {
    'people.av': 'Ann',
    'people.pianist': 'Bea',
    'classes.frontOfChurch': 'Cy',
    'hymns.closing.number': 305,
    'hymns.closing.title': 'Trust and Obey',
    childrensStory: false,
    ...over.values,
  },
  flags: over.flags ?? {},
});
const start = () => ({ form: emptyState(NOW), prefilled: {}, dismissed: {} });

describe('merge', () => {
  it('fills empty fields and records the prefilled values', () => {
    const r = merge(start(), incoming({ flags: { 'people.av': [{ kind: 'placeholder', text: 'x' }] } }));
    expect(r.form.people.av).toBe('Ann');
    expect(r.form.hymns.closing).toMatchObject({ number: 305, title: 'Trust and Obey' });
    expect(r.form.childrensStory).toBe(false);
    expect(r.prefilled['people.av']).toBe('Ann');
    expect(r.prefilled['hymns.closing']).toEqual({ number: 305, title: 'Trust and Obey' });
    expect(r.prefilled.childrensStory).toBe(false);
    expect(r.flags['people.av']).toEqual([{ kind: 'placeholder', text: 'x' }]);
  });

  it('leaves AV typed before arrival untouched, with no flag', () => {
    const s = start();
    s.form = { ...s.form, people: { ...s.form.people, av: 'Typed' } };
    const r = merge(s, incoming({ flags: { 'people.av': [{ kind: 'placeholder', text: 'x' }] } }));
    expect(r.form.people.av).toBe('Typed');
    expect(r.flags['people.av']).toBeUndefined();
    expect(r.prefilled['people.av']).toBeUndefined();
  });

  it('leaves the filled hymn and adds an Apply suggestion after a correction; the suggestion carries the incoming flags', () => {
    const first = merge(start(), incoming());
    const typed = { ...first.form, hymns: { ...first.form.hymns, closing: { ...first.form.hymns.closing, key: 'Eb' } } };
    const r = merge({ form: typed, prefilled: first.prefilled, dismissed: {} }, incoming({ values: { 'hymns.closing.number': 400, 'hymns.closing.title': 'Other' } }));
    expect(r.form.hymns.closing).toMatchObject({ number: 305, title: 'Trust and Obey', key: 'Eb' });
    expect(r.suggestions).toEqual([{ path: 'hymns.closing', value: { number: 400, title: 'Other' }, flags: [] }]);
  });

  it('a suggestion carries the incoming flags for its path', () => {
    const first = merge(start(), incoming());
    const r = merge(
      { form: first.form, prefilled: first.prefilled, dismissed: {} },
      incoming({ values: { 'hymns.closing.number': 400, 'hymns.closing.title': 'Other' }, flags: { 'hymns.closing': [{ kind: 'uncertain', text: 'Check' }] } }),
    );
    expect(r.suggestions[0].flags).toEqual([{ kind: 'uncertain', text: 'Check' }]);
    expect(r.flags['hymns.closing']).toBeUndefined();
  });

  it('keeps a field the owner cleared after prefill empty', () => {
    const first = merge(start(), incoming());
    const cleared = { ...first.form, people: { ...first.form.people, av: '' } };
    const r = merge({ form: cleared, prefilled: first.prefilled, dismissed: {} }, incoming());
    expect(r.form.people.av).toBe('');
    expect(r.suggestions).toEqual([]);
  });

  it('never touches invocational, praiseWorship or kidsSong', () => {
    const s = start();
    const r = merge(s, incoming({ values: { 'hymns.invocational.number': 1, 'hymns.invocational.title': 'X', 'kidsSong.title': 'K', 'praiseWorship.0.title': 'P' } }));
    expect(r.form.hymns.invocational).toEqual(s.form.hymns.invocational);
    expect(r.form.kidsSong).toEqual(s.form.kidsSong);
    expect(r.form.praiseWorship).toEqual(s.form.praiseWorship);
  });

  it("leaves the children's story alone when the owner already changed it", () => {
    const s = start();
    s.form = { ...s.form, childrensStory: false };
    const r = merge(s, incoming({ values: { childrensStory: true } }));
    expect(r.form.childrensStory).toBe(false);
    expect(r.prefilled.childrensStory).toBeUndefined();
  });

  it('leaves the date alone when it is already set', () => {
    const r = merge(start(), incoming({ values: { 'date.day': 1, 'date.month': 'January' } }));
    expect(r.form.date).toEqual(emptyState(NOW).date);
  });
});
