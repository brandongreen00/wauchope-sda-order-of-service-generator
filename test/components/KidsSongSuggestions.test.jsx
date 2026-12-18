// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { HistoryForm, formWith, historyDoc, song, rowFor, settle, fetchCatalogue } from './history-harness.jsx';

beforeEach(() => vi.stubGlobal('fetch', fetchCatalogue));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Made-up history for the 19 Dec 2026 form. "Jump for Joy Today" was sung as a Kids Song and in
// Praise & Worship; "Shine Like Stars Tonight" only in Praise & Worship.
const HISTORY = historyDoc({
  '2026-05-02': [['pw', null, 'Shine Like Stars Tonight'], ['pw', 520, '']],
  '2026-06-06': [['kids', null, 'Jump for Joy Today']],
  '2026-07-04': [['kids', null, 'Running Over Song']],
  '2026-08-15': [['kids', null, 'Running Over Song']],
  '2026-09-26': [['pw', null, 'Jump for Joy Today']],
  '2026-10-10': [['kids', null, 'Little Feet Be Careful']],
  '2026-12-12': [['kids', null, 'My God Is So Big']],
});

// Longest since last sung (in any slot) first; times sung counts services in any slot.
const KIDS = [
  'Running Over Song · 18 weeks ago · sung 2 times',
  'Jump for Joy Today · 12 weeks ago · sung 2 times',
  'Little Feet Be Careful · 10 weeks ago · sung once',
];

const list = () => document.querySelector('.suggestions');
const lines = () => Array.from(list()?.children ?? []).map((el) => el.getAttribute('aria-label') ?? `# ${el.textContent}`);
const kidsTitle = () => within(rowFor('Kids Song')).getByLabelText('Title');
const stateOf = () => JSON.parse(screen.getByTestId('state').textContent);
// happy-dom's focus() does not reach React's onFocus, so the focus event is fired as well.
function focusOn(el) {
  el.focus();
  fireEvent.focus(el);
}

async function renderForm(props) {
  render(
    <>
      <HistoryForm doc={HISTORY} {...props} />
      <button type="button">Elsewhere</button>
    </>,
  );
  await settle();
}

describe('Kids Song suggestions', () => {
  it('lists only past Kids Songs, longest ago first, with no "Never sung here" group (R18)', async () => {
    await renderForm();
    focusOn(kidsTitle());
    expect(lines()).toEqual(KIDS);
    expect(list().querySelector('.suggestions__heading')).toBeNull();
    expect(list().querySelector('.num')).toBeNull(); // the box holds a title only
    expect(list().textContent).not.toMatch(/Shine Like Stars|He Hideth|My God Is So Big/);
  });

  it('picking one fills the title only and shows its note', async () => {
    await renderForm();
    focusOn(kidsTitle());
    fireEvent.click(screen.getByRole('button', { name: KIDS[2] }));
    expect(stateOf().kidsSong).toMatchObject({ number: null, title: 'Little Feet Be Careful', key: '' });
    expect(kidsTitle().value).toBe('Little Feet Be Careful');
    expect(list()).toBeNull();
    expect(rowFor('Kids Song').querySelector('.song-note')).toHaveTextContent('Last sung 10 weeks ago');
  });

  it('a Kids Song already on the form is not offered', async () => {
    await renderForm({ initial: formWith({ pw: [song(null, 'Running Over Song')] }) });
    focusOn(kidsTitle());
    expect(lines()).toEqual([KIDS[1], KIDS[2]]);
  });

  it('typing closes the list; a filled box shows nothing on focus or tap', async () => {
    await renderForm();
    const title = kidsTitle();
    focusOn(title);
    expect(list()).not.toBeNull();
    fireEvent.change(title, { target: { value: 'Rejoice' } });
    expect(list()).toBeNull();
    fireEvent.click(title);
    expect(list()).toBeNull();
    fireEvent.change(title, { target: { value: '' } });
    expect(list()).toBeNull();
    fireEvent.click(title); // a tap on the empty, focused box reopens it
    expect(list()).not.toBeNull();
  });

  it('keyboard: Down into the list, Up/Down between songs, Escape back to the title', async () => {
    await renderForm();
    const title = kidsTitle();
    focusOn(title);
    const label = () => document.activeElement.getAttribute('aria-label');
    fireEvent.keyDown(title, { key: 'ArrowDown' });
    expect(label()).toBe(lines()[0]);
    fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' });
    fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' });
    fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' }); // stays on the last
    expect(label()).toBe(lines()[2]);
    fireEvent.keyDown(document.activeElement, { key: 'ArrowUp' });
    fireEvent.keyDown(document.activeElement, { key: 'ArrowUp' });
    fireEvent.keyDown(document.activeElement, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(title);
    fireEvent.keyDown(title, { key: 'ArrowDown' });
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(document.activeElement).toBe(title);
    expect(list()).toBeNull();
  });

  it('closes on a tap outside and on tabbing away, not on a blur with no new focus', async () => {
    await renderForm();
    const title = kidsTitle();
    focusOn(title);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(list()).toBeNull();
    fireEvent.click(title);
    fireEvent.blur(title, { relatedTarget: null });
    expect(list()).not.toBeNull();
    fireEvent.blur(title, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
    expect(list()).toBeNull();
  });

  it('with no history, the Kids Song box is a plain title box (R19)', async () => {
    await renderForm({ doc: null });
    const title = kidsTitle();
    focusOn(title);
    fireEvent.click(title);
    expect(list()).toBeNull();
    fireEvent.change(title, { target: { value: 'Little Feet Be Careful' } });
    expect(stateOf().kidsSong.title).toBe('Little Feet Be Careful');
    expect(rowFor('Kids Song').querySelector('.song-note')).toBeNull();
    expect(title).not.toHaveAttribute('aria-describedby');
  });
});
