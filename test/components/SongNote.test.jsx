// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createElement } from 'react';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import {
  HistoryForm, formWith, historyDoc, song, rowFor, settle, fetchCatalogue, weeksBefore,
} from './history-harness.jsx';

// The PDF's primitives as plain elements, so the real PDF component renders to text here.
vi.mock('@react-pdf/renderer', async () => {
  const { createElement: h } = await import('react');
  const box = ({ children }) => h('div', null, children);
  return {
    Document: box,
    Page: box,
    View: box,
    Text: ({ children }) => h('span', null, children),
    StyleSheet: { create: (s) => s },
    Font: { register() {}, registerHyphenationCallback() {}, registerEmojiSource() {} },
  };
});

beforeEach(() => vi.stubGlobal('fetch', fetchCatalogue));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NOTE_TEXTS = /Last sung|Sung last week|Sung \d+ weeks ago|Never sung here|Already in this service/;

const notes = () => Array.from(document.querySelectorAll('.song-note'));
const noteIn = (label) => rowFor(label).querySelector('.song-note');

async function renderForm(props) {
  const latest = {};
  render(<HistoryForm latest={latest} {...props} />);
  await settle();
  return latest;
}

describe('last-sung notes', () => {
  it('a hymn sung 8 weeks before the service shows a grey note', async () => {
    await renderForm({
      doc: historyDoc({ '2026-10-24': [['closing', 92, "This is My Father's World"]] }),
      initial: formWith({ pw: [song(92)] }),
    });
    const note = noteIn('Song 1');
    expect(note).toHaveTextContent('Last sung 8 weeks ago');
    expect(note).toHaveClass('song-note--grey');
    expect(note.tagName).toBe('P');
    expect(note).not.toHaveAttribute('aria-live');
    // Read with the row: both inputs point at it.
    const row = within(rowFor('Song 1'));
    expect(row.getByLabelText('Number').getAttribute('aria-describedby')).toBe(note.id);
    expect(row.getByLabelText('Title').getAttribute('aria-describedby')).toBe(note.id);
    expect(note.closest('.song-row__note')).not.toBeNull();
  });

  it('two weeks ago and last week are amber', async () => {
    await renderForm({
      doc: historyDoc({
        '2026-12-05': [['pw', 92, '']],
        '2026-12-12': [['invocational', 478, 'Sweet Hour of Prayer']],
      }),
      initial: formWith({ pw: [song(92)], hymns: { closing: song(478) } }),
    });
    expect(noteIn('Song 1')).toHaveTextContent('Sung 2 weeks ago');
    expect(noteIn('Song 1')).toHaveClass('song-note--amber');
    expect(noteIn('Closing Hymn')).toHaveTextContent('Sung last week');
    expect(noteIn('Closing Hymn')).toHaveClass('song-note--amber');
  });

  it('a song not in the history is "Never sung here", in grey', async () => {
    await renderForm({
      doc: historyDoc({ '2026-10-24': [['pw', 92, '']] }),
      initial: formWith({ pw: [song(null, 'A Song Nobody Knows')], kids: { title: 'Little Feet Be Careful' } }),
    });
    expect(noteIn('Song 1')).toHaveTextContent('Never sung here');
    expect(noteIn('Song 1')).toHaveClass('song-note--grey');
    expect(noteIn('Kids Song')).toHaveTextContent('Never sung here');
    const kidsTitle = within(rowFor('Kids Song')).getByLabelText('Title');
    expect(kidsTitle.getAttribute('aria-describedby')).toBe(noteIn('Kids Song').id);
  });

  it('a song picked twice shows "Already in this service" on both boxes, with the last-sung text', async () => {
    await renderForm({
      doc: historyDoc({ '2026-10-24': [['pw', 92, '']] }),
      initial: formWith({ pw: [song(92), song(100), song(null, "This is my Father's world")] }),
    });
    for (const label of ['Song 1', 'Song 3']) {
      expect(noteIn(label).textContent).toBe('Already in this service · Last sung 8 weeks ago');
      expect(noteIn(label)).toHaveClass('song-note--amber');
    }
    expect(noteIn('Song 2').textContent).toBe('Never sung here');
  });

  it('changing the date moves the notes by a week', async () => {
    await renderForm({
      doc: historyDoc({ '2026-10-24': [['pw', 92, '']], '2026-12-12': [['pw', 100, '']] }),
      initial: formWith({ pw: [song(92), song(100)] }),
    });
    expect(noteIn('Song 1')).toHaveTextContent('Last sung 8 weeks ago');
    expect(noteIn('Song 2')).toHaveTextContent('Sung last week');
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '26' } });
    expect(noteIn('Song 1')).toHaveTextContent('Last sung 9 weeks ago');
    expect(noteIn('Song 2')).toHaveTextContent('Sung 2 weeks ago');
  });

  it('a note follows the song as it is picked, and empty boxes have none', async () => {
    await renderForm({ doc: historyDoc({ [weeksBefore(5)]: [['pw', 286, '']] }), initial: formWith() });
    expect(notes()).toHaveLength(0);
    expect(rowFor('Song 1').querySelector('.song-row__note')).toBeNull();
    fireEvent.change(within(rowFor('Song 1')).getByLabelText('Number'), { target: { value: '286' } });
    expect(noteIn('Song 1')).toHaveTextContent('Last sung 5 weeks ago');
    expect(notes()).toHaveLength(1);
  });

  it('sits below a prefill flag, and the inputs are described by both', async () => {
    await renderForm({
      doc: historyDoc({ '2026-10-24': [['pw', 92, '']] }),
      initial: formWith({ hymns: { closing: song(92) } }),
      flags: { 'hymns.closing': [{ kind: 'check', text: 'Two hymns were named' }] },
    });
    const box = rowFor('Closing Hymn').querySelector('.song-row__note');
    const [flag, note] = box.children;
    expect(flag).toHaveClass('field-flag');
    expect(note).toHaveClass('song-note');
    expect(note).toHaveTextContent('Last sung 8 weeks ago');
    const described = within(rowFor('Closing Hymn')).getByLabelText('Number').getAttribute('aria-describedby');
    expect(described).toBe(`${flag.id} ${note.id}`);
  });

  it('with no history there are no notes at all (R19)', async () => {
    await renderForm({
      doc: null,
      initial: formWith({ pw: [song(92), song(92)], kids: { title: 'Little Feet Be Careful' }, hymns: { closing: song(478) } }),
    });
    expect(notes()).toHaveLength(0);
    // Only the hymn boxes' (empty) prefill-flag slots, as before.
    for (const box of document.querySelectorAll('.song-row__note')) expect(box).toBeEmptyDOMElement();
    expect(document.body.textContent).not.toMatch(NOTE_TEXTS);
    for (const input of screen.getAllByLabelText('Title')) expect(input).not.toHaveAttribute('aria-describedby');
  });
});

describe('notes never reach the PDF (R13)', () => {
  it('the form state gains no fields and the rendered PDF has none of the note texts', async () => {
    const latest = await renderForm({
      doc: historyDoc({
        '2026-10-24': [['pw', 92, '']],
        '2026-12-12': [['kids', null, 'Little Feet Be Careful']],
      }),
      initial: formWith({ pw: [song(92), song(92)] }),
    });
    // Fill more boxes through the inputs, as a user would.
    fireEvent.change(within(rowFor('Closing Hymn')).getByLabelText('Number'), { target: { value: '478' } });
    fireEvent.change(within(rowFor('Kids Song')).getByLabelText('Title'), { target: { value: 'Little Feet Be Careful' } });
    const shown = notes().map((n) => n.textContent);
    expect(shown).toEqual(expect.arrayContaining([
      'Already in this service · Last sung 8 weeks ago',
      'Sung last week',
      'Never sung here',
    ]));

    const state = latest.form;
    const songKeys = ['id', 'number', 'title', 'key', 'modulation'];
    for (const s of [...state.praiseWorship, state.kidsSong]) expect(Object.keys(s).every((k) => songKeys.includes(k))).toBe(true);
    for (const s of Object.values(state.hymns)) expect(Object.keys(s).every((k) => songKeys.includes(k))).toBe(true);
    expect(Object.keys(state).sort()).toEqual(Object.keys(formWith()).sort());

    cleanup();
    const OrderOfServicePDF = (await import('../../src/pdf/OrderOfServicePDF.jsx')).default;
    const { container } = render(createElement(OrderOfServicePDF, { state }));
    const text = container.textContent;
    expect(text).toContain('Sweet Hour of Prayer');
    expect(text).toContain('Little Feet Be Careful');
    expect(text).not.toMatch(NOTE_TEXTS);
  });
});
