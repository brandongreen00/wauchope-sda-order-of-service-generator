// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useState } from 'react';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import HymnSearchInput from '../../src/components/HymnSearchInput.jsx';
import { HistoryForm, formWith, historyDoc, song, rowFor, settle } from './history-harness.jsx';
import { suggest, indexHistory } from '../../src/history/songs.js';
import { createMatcher } from '../../src/prefill/hymnal.js';

const catalogue = JSON.parse(readFileSync(join(process.cwd(), 'public/hymns.json'), 'utf8'));

afterEach(cleanup);
beforeAll(() => {
  vi.stubGlobal('fetch', async () => ({ json: async () => catalogue }));
});

function Harness() {
  const [value, setValue] = useState({ number: null, title: '' });
  return (
    <>
      <HymnSearchInput value={value} onChange={setValue} />
      <output data-testid="state">{JSON.stringify(value)}</output>
    </>
  );
}

describe('HymnSearchInput', () => {
  it('fills the catalogue title when a known number is typed', async () => {
    render(<Harness />);
    // let the catalogue load
    await waitFor(() => expect(fetch).toBeDefined());
    const number = screen.getByPlaceholderText('No.');
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.change(number, { target: { value: '286' } });
    await waitFor(() => expect(screen.getByPlaceholderText('Hymn title').value).toBe('Wonderful Words of Life'));
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({ number: 286, title: 'Wonderful Words of Life' });
  });

  it('leaves a typed title alone when the number is unknown', async () => {
    render(<Harness />);
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.change(screen.getByPlaceholderText('Hymn title'), { target: { value: 'My own song' } });
    fireEvent.change(screen.getByPlaceholderText('No.'), { target: { value: '9999' } });
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({ number: 9999, title: 'My own song' });
  });

  it('offers catalogue suggestions while typing a title and picks one', async () => {
    render(<Harness />);
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.change(screen.getByPlaceholderText('Hymn title'), { target: { value: 'trust and obey' } });
    const option = await screen.findByText('Trust and Obey');
    fireEvent.click(option.closest('button'));
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({ number: 590, title: 'Trust and Obey' });
  });
});

describe('HymnSearchInput keyboard', () => {
  it('Down arrow moves into the suggestions, Escape closes them and returns to the title', async () => {
    render(<Harness />);
    await new Promise((r) => setTimeout(r, 20));
    const title = screen.getByPlaceholderText('Hymn title');
    title.focus();
    fireEvent.change(title, { target: { value: 'trust and obey' } });
    const option = (await screen.findByText('Trust and Obey')).closest('button');
    fireEvent.keyDown(title, { key: 'ArrowDown' });
    expect(document.activeElement.tagName).toBe('BUTTON');
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(screen.queryByText('Trust and Obey')).toBeNull();
    expect(document.activeElement).toBe(title);
    expect(option.isConnected).toBe(false);
  });

  it('moving focus to another field closes the list; a blur with no new focus leaves it open', async () => {
    render(
      <>
        <Harness />
        <button type="button">Elsewhere</button>
      </>,
    );
    await new Promise((r) => setTimeout(r, 20));
    const title = screen.getByPlaceholderText('Hymn title');
    fireEvent.change(title, { target: { value: 'trust and obey' } });
    await screen.findByText('Trust and Obey');
    fireEvent.blur(title, { relatedTarget: null });
    expect(screen.getByText('Trust and Obey')).toBeInTheDocument();
    fireEvent.blur(title, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
    expect(screen.queryByText('Trust and Obey')).toBeNull();
  });
});

// ---- hymn history suggestions (U7) -------------------------------------------------------------

// Made-up history for the 19 Dec 2026 form. 520 is sung in six services (twice in one), 108 is
// overdue, 100 and 92 are recent, and the Kids Songs are only ever sung as Kids Songs.
const HISTORY = historyDoc({
  '2025-06-07': [['pw', 1, '']],
  '2026-01-10': [['postOffering', 2, '']],
  '2026-03-14': [['pw', 3, '']],
  '2026-04-04': [['pw', 520, '']],
  '2026-04-25': [['closing', 520, '']],
  '2026-05-02': [['pw', null, 'Shine Like Stars Tonight']],
  '2026-05-16': [['pw', 520, '']],
  '2026-06-06': [['invocational', 4, '']],
  '2026-06-13': [['pw', 520, '']],
  '2026-07-04': [['pw', 5, ''], ['kids', null, 'Running Over Song']],
  '2026-08-01': [['beforeSermon', 6, '']],
  '2026-08-08': [['pw', 520, '']],
  '2026-08-22': [['pw', 108, '']],
  '2026-09-12': [['pw', 520, ''], ['closing', 520, '']],
  '2026-09-19': [['pw', 7, '']],
  '2026-09-26': [['pw', 8, '']],
  '2026-10-10': [['kids', null, 'Little Feet Be Careful']],
  '2026-12-05': [['pw', 100, '']],
  '2026-12-12': [['pw', 92, ''], ['kids', null, 'My God Is So Big']],
});

// The default form has 108 as the Closing Hymn, so 108 is left out of the other boxes' lists.
const withClosing108 = () => formWith({ hymns: { closing: song(108) } });

const PW_OVERDUE = [
  '1 Praise to the Lord · in June 2025 · sung once',
  '2 All Creatures of Our God and King · 49 weeks ago · sung once',
  '3 God Himself Is With Us · 40 weeks ago · sung once',
  'Shine Like Stars Tonight · 33 weeks ago · sung once',
  '4 Praise, My Soul, the King of Heaven · 28 weeks ago · sung once',
  '5 All My Hope on God Is Founded · 24 weeks ago · sung once',
  '6 O Worship the Lord · 20 weeks ago · sung once',
  '520 He Hideth My Soul · 14 weeks ago · sung 6 times',
];

const list = () => document.querySelector('.suggestions');
// happy-dom's focus() does not reach React's onFocus, so the focus event is fired as well.
function focusOn(el) {
  el.focus();
  fireEvent.focus(el);
}
// The list as text: option labels, and headings as "# Heading".
const listLines = () =>
  Array.from(list()?.children ?? []).map((el) =>
    el.tagName === 'BUTTON' ? el.getAttribute('aria-label') ?? el.textContent : `# ${el.textContent}`,
  );
const titleIn = (label) => within(rowFor(label)).getByLabelText('Title');
const numberIn = (label) => within(rowFor(label)).getByLabelText('Number');
const stateOf = () => JSON.parse(screen.getByTestId('state').textContent);

async function renderHistoryForm(props) {
  render(
    <>
      <HistoryForm doc={HISTORY} initial={withClosing108()} {...props} />
      <button type="button">Elsewhere</button>
    </>,
  );
  await settle();
}

// The four "Never sung here" hymns for the given form, as suggest() picks them.
function neverSungFor(form, kind = 'pw') {
  const m = createMatcher(catalogue);
  return suggest(indexHistory(HISTORY, m), { kind, form, serviceIso: '2026-12-19', hymnal: catalogue, matcher: m })
    .neverSung.map((h) => `${h.number} ${h.title}`);
}

describe('HymnSearchInput history suggestions', () => {
  it('focusing an empty Praise & Worship box lists 8 overdue songs, then "Never sung here" and 4 hymns', async () => {
    const form = withClosing108();
    await renderHistoryForm({ initial: form });
    focusOn(titleIn('Song 1'));
    const lines = listLines();
    expect(lines.slice(0, 8)).toEqual(PW_OVERDUE);
    expect(lines[8]).toBe('# Never sung here');
    expect(lines).toHaveLength(13);
    const never = neverSungFor(form);
    expect(never).toHaveLength(4);
    expect(lines.slice(9)).toEqual(never);
    // The heading is plain text, not an option; a song with no number shows none.
    expect(list().querySelector('.suggestions__heading').tagName).toBe('DIV');
    const shine = screen.getByRole('button', { name: PW_OVERDUE[3] });
    expect(shine.querySelector('.num').textContent).toBe('');
    expect(shine).toHaveTextContent('Shine Like Stars Tonight33 weeks ago · sung once');
  });

  it('picking a suggestion fills number and title, closes the list and shows the note', async () => {
    await renderHistoryForm();
    focusOn(titleIn('Song 1'));
    fireEvent.click(screen.getByRole('button', { name: PW_OVERDUE[7] }));
    expect(stateOf().praiseWorship[0]).toMatchObject({ number: 520, title: 'He Hideth My Soul' });
    expect(titleIn('Song 1').value).toBe('He Hideth My Soul');
    expect(numberIn('Song 1').value).toBe('520');
    expect(list()).toBeNull();
    expect(rowFor('Song 1').querySelector('.song-note')).toHaveTextContent('Last sung 14 weeks ago');
  });

  it('a never-sung hymn fills like a search result', async () => {
    const form = withClosing108();
    await renderHistoryForm({ initial: form });
    focusOn(titleIn('Song 1'));
    const [first] = neverSungFor(form);
    const number = Number(first.split(' ')[0]);
    fireEvent.click(list().querySelectorAll('button')[8]);
    expect(stateOf().praiseWorship[0]).toMatchObject({ number, title: first.slice(first.indexOf(' ') + 1) });
    expect(rowFor('Song 1').querySelector('.song-note')).toHaveTextContent('Never sung here');
  });

  it('a song with no number fills the title and leaves the number empty', async () => {
    await renderHistoryForm();
    focusOn(titleIn('Song 1'));
    fireEvent.click(screen.getByRole('button', { name: PW_OVERDUE[3] }));
    expect(stateOf().praiseWorship[0]).toMatchObject({ number: null, title: 'Shine Like Stars Tonight' });
    expect(numberIn('Song 1').value).toBe('');
  });

  it('typing a title switches to the normal search; cleared, the suggestions come back on the next focus', async () => {
    await renderHistoryForm();
    const title = titleIn('Song 1');
    focusOn(title);
    expect(listLines()).toContain('# Never sung here');
    fireEvent.change(title, { target: { value: 'Ama' } });
    expect(list()).toBeNull(); // the suggestions go at once
    await screen.findByText('Amazing Grace');
    expect(list().querySelector('.suggestions__heading')).toBeNull();
    fireEvent.change(title, { target: { value: '' } });
    expect(list()).toBeNull();
    await new Promise((r) => setTimeout(r, 200)); // the search's debounce
    expect(list()).toBeNull();
    fireEvent.blur(title, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
    title.blur();
    focusOn(title);
    expect(listLines().slice(0, 8)).toEqual(PW_OVERDUE);
  });

  it('typing a number closes the suggestions', async () => {
    await renderHistoryForm();
    focusOn(titleIn('Song 1'));
    expect(list()).not.toBeNull();
    fireEvent.change(numberIn('Song 1'), { target: { value: '286' } });
    expect(list()).toBeNull();
    expect(stateOf().praiseWorship[0]).toMatchObject({ number: 286, title: 'Wonderful Words of Life' });
  });

  it('leaves out songs sung in the last two weeks and songs already on the form (R16)', async () => {
    const doc = historyDoc({
      '2026-09-12': [['pw', 520, '']],
      '2026-10-24': [['pw', 108, '']],
      '2026-12-05': [['pw', 100, '']],
      '2026-12-12': [['pw', 92, '']],
    });
    render(<HistoryForm doc={doc} initial={formWith({ hymns: { closing: song(108) } })} />);
    await settle();
    focusOn(titleIn('Song 1'));
    const buttons = Array.from(list().querySelectorAll('button')).map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(buttons[0]).toBe('520 He Hideth My Soul · 14 weeks ago · sung once');
    expect(listLines()[1]).toBe('# Never sung here');
    for (const gone of ['Amazing Grace', 'Great Is Thy Faithfulness', 'Father’s World']) {
      expect(buttons.some((b) => b.includes(gone))).toBe(false);
    }
  });

  it('hymn boxes suggest hymnal hymns only', async () => {
    await renderHistoryForm({ initial: formWith() });
    focusOn(titleIn('Closing Hymn'));
    const lines = listLines();
    expect(lines.slice(0, 8)).toEqual([
      PW_OVERDUE[0], PW_OVERDUE[1], PW_OVERDUE[2], PW_OVERDUE[4], PW_OVERDUE[5], PW_OVERDUE[6],
      '108 Amazing Grace · 17 weeks ago · sung once',
      PW_OVERDUE[7],
    ]);
    expect(lines.join('\n')).not.toMatch(/Shine Like Stars|Running Over|Little Feet|My God Is So Big/);
    expect(lines[8]).toBe('# Never sung here');
  });

  it('the Invocational box offers suggestions too', async () => {
    await renderHistoryForm();
    focusOn(titleIn('Invocational'));
    expect(listLines()[0]).toBe(PW_OVERDUE[0]);
  });

  it('a box that already has a song shows nothing new on focus or tap', async () => {
    await renderHistoryForm({ initial: formWith({ pw: [song(92)] }) });
    const title = titleIn('Song 1');
    focusOn(title);
    fireEvent.click(title);
    expect(list()).toBeNull();
  });

  it('keyboard: Down reaches the first suggestion, the arrows skip the heading, Escape returns to the title', async () => {
    await renderHistoryForm();
    const title = titleIn('Song 1');
    focusOn(title);
    const label = () => document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent;
    fireEvent.keyDown(title, { key: 'ArrowDown' });
    expect(label()).toBe(PW_OVERDUE[0]);
    for (let i = 1; i < 8; i += 1) fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' });
    expect(label()).toBe(PW_OVERDUE[7]);
    fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' });
    expect(document.activeElement.tagName).toBe('BUTTON');
    expect(document.activeElement.previousElementSibling).toHaveClass('suggestions__heading');
    fireEvent.keyDown(document.activeElement, { key: 'ArrowUp' });
    expect(label()).toBe(PW_OVERDUE[7]);
    for (let i = 0; i < 7; i += 1) fireEvent.keyDown(document.activeElement, { key: 'ArrowUp' });
    expect(label()).toBe(PW_OVERDUE[0]);
    fireEvent.keyDown(document.activeElement, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(title);
    fireEvent.keyDown(title, { key: 'ArrowDown' });
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(document.activeElement).toBe(title);
    expect(list()).toBeNull();
    // Escape from the title itself closes it too; a tap on the focused box reopens it.
    fireEvent.click(title);
    expect(list()).not.toBeNull();
    fireEvent.keyDown(title, { key: 'Escape' });
    expect(list()).toBeNull();
  });

  it('closes on a tap outside and on tabbing away; a blur with no new focus leaves it open', async () => {
    await renderHistoryForm();
    const title = titleIn('Song 1');
    focusOn(title);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(list()).toBeNull();
    fireEvent.click(title);
    expect(list()).not.toBeNull();
    fireEvent.blur(title, { relatedTarget: null });
    expect(list()).not.toBeNull();
    fireEvent.mouseDown(list().querySelector('button')); // a tap inside the list keeps it
    expect(list()).not.toBeNull();
    fireEvent.blur(title, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
    expect(list()).toBeNull();
  });

  it('with no history, focusing or tapping an empty box opens nothing (R19)', async () => {
    render(<HistoryForm doc={null} />);
    await settle();
    const title = titleIn('Song 1');
    focusOn(title);
    fireEvent.click(title);
    expect(list()).toBeNull();
    focusOn(titleIn('Closing Hymn'));
    expect(list()).toBeNull();
  });
});
