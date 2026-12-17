// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useState } from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import HymnSearchInput from '../../src/components/HymnSearchInput.jsx';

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
