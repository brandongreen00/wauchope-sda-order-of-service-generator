// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import SettingsMenu from '../../src/components/SettingsMenu.jsx';

afterEach(cleanup);

function Panel({ word, onClose }) {
  return (
    <div>
      <p>Panel says {word}</p>
      <button type="button" onClick={onClose}>
        Done
      </button>
    </div>
  );
}

const ITEMS = [
  { id: 'one', label: 'First thing', icon: 'bell', Panel, props: { word: 'one' } },
  { id: 'two', label: 'Second thing', Panel, props: { word: 'two' } },
];

const kebab = () => screen.getByRole('button', { name: 'Settings' });

describe('SettingsMenu', () => {
  it('shows nothing when there are no items', () => {
    const { container } = render(<SettingsMenu items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('opens a menu of the items from the kebab button', () => {
    render(<SettingsMenu items={ITEMS} />);
    expect(kebab()).toHaveAttribute('aria-haspopup', 'menu');
    expect(kebab()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(kebab());
    expect(kebab()).toHaveAttribute('aria-expanded', 'true');
    const entries = screen.getAllByRole('menuitem');
    expect(entries.map((e) => e.textContent)).toEqual(['First thing', 'Second thing']);
    expect(document.activeElement).toBe(entries[0]);
  });

  it('moves with the arrow keys and closes on Escape, back to the button', () => {
    render(<SettingsMenu items={ITEMS} />);
    fireEvent.click(kebab());
    const [first, second] = screen.getAllByRole('menuitem');
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(kebab());
  });

  it('closes on a tap outside', () => {
    render(
      <div>
        <p>Outside</p>
        <SettingsMenu items={ITEMS} />
      </div>,
    );
    fireEvent.click(kebab());
    fireEvent.pointerDown(screen.getByText('Outside'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens the chosen item in a dialog with its props, and closes it', () => {
    render(<SettingsMenu items={ITEMS} />);
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Second thing' }));

    expect(screen.queryByRole('menu')).toBeNull();
    const dialog = screen.getByRole('dialog', { name: 'Second thing' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByText('Panel says two')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(kebab());
  });

  it('the panel can close itself, and Escape closes the dialog', () => {
    render(<SettingsMenu items={ITEMS} />);
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'First thing' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'First thing' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it("opens an item's panel on request from elsewhere in the app, and ignores an unknown id", () => {
    const { rerender } = render(<SettingsMenu items={ITEMS} openRequest={null} />);
    rerender(<SettingsMenu items={ITEMS} openRequest={{ id: 'nothing' }} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<SettingsMenu items={ITEMS} openRequest={{ id: 'two' }} />);
    expect(screen.getByRole('dialog', { name: 'Second thing' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<SettingsMenu items={ITEMS} openRequest={{ id: 'two' }} />);
    expect(screen.getByRole('dialog', { name: 'Second thing' })).toBeInTheDocument();
  });
});
