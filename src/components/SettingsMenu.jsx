import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Icon from './Icon.jsx';

// The ⋮ menu in the masthead's top-right corner (Cloudflare copy only). It knows nothing about
// what its items do: each item is { id, label, icon, Panel, props }, and choosing one opens its
// Panel in a dialog (the Panel gets { ...props, onClose }). With no items there is no button.
// Items come from src/menu/items.js; a new feature adds its entry there.
//
// openRequest ({ id }, a new object each time) opens that item's panel from elsewhere in the app,
// as Send does for Sending when there is nobody to send to. An id with no item is ignored.

export default function SettingsMenu({ items = [], openRequest = null }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(null); // the item whose panel is showing
  const button = useRef(null);
  const menu = useRef(null);
  const dialog = useRef(null);
  const menuId = useId();
  const titleId = useId();

  const closeMenu = useCallback((focusButton = true) => {
    setOpen(false);
    if (focusButton) button.current?.focus();
  }, []);

  const closePanel = useCallback(() => {
    setActive(null);
    button.current?.focus();
  }, []);

  // The menu: focus its first item, close on Escape or a click outside.
  useEffect(() => {
    if (!open) return undefined;
    menu.current?.querySelector('[role="menuitem"]')?.focus();
    const onDown = (e) => {
      if (!menu.current?.contains(e.target) && !button.current?.contains(e.target)) closeMenu(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, closeMenu]);

  useEffect(() => {
    const item = openRequest && items.find((i) => i.id === openRequest.id);
    if (!item) return;
    setOpen(false);
    setActive(item);
  }, [openRequest]); // only a new request opens a panel, not a change of items

  // The dialog: focus it when it opens.
  useEffect(() => {
    if (active) dialog.current?.focus();
  }, [active]);

  if (!items.length) return null;

  const onMenuKey = (e) => {
    const entries = [...(menu.current?.querySelectorAll('[role="menuitem"]') ?? [])];
    const at = entries.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      entries[(at + step + entries.length) % entries.length]?.focus();
    } else if (e.key === 'Tab') {
      closeMenu(false);
    }
  };

  const choose = (item) => {
    setOpen(false);
    setActive(item);
  };

  const Panel = active?.Panel;
  return (
    <div className="app-menu">
      <button
        ref={button}
        type="button"
        className="app-menu__button"
        aria-label="Settings"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="more" />
      </button>
      {open && (
        <ul ref={menu} id={menuId} className="app-menu__list" role="menu" aria-label="Settings" onKeyDown={onMenuKey}>
          {items.map((item) => (
            <li key={item.id} role="none">
              <button type="button" role="menuitem" className="app-menu__item" onClick={() => choose(item)}>
                {item.icon && <Icon name={item.icon} />}
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {active && (
        <div className="app-panel__backdrop" onClick={(e) => e.target === e.currentTarget && closePanel()}>
          <section
            ref={dialog}
            className="app-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                closePanel();
              }
            }}
          >
            <header className="app-panel__head">
              <h2 id={titleId} className="app-panel__title">
                {active.label}
              </h2>
              <button type="button" className="app-panel__close" aria-label="Close" onClick={closePanel}>
                <Icon name="close" />
              </button>
            </header>
            <Panel {...(active.props ?? {})} onClose={closePanel} />
          </section>
        </div>
      )}
    </div>
  );
}
