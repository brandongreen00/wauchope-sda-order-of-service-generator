// The Send settings as an item of the ⋮ menu (src/menu/items.js on the menu's branch), whose items
// are { id, label, icon, Panel, props } and whose Panel gets { ...props, onClose }. When the
// branches are joined: push sendMenuItem({ base, fetchImpl }) in loadMenuItems, and take the
// settings button and dialog out of SendPanel. The item is always offered: with sending off on the
// server, the settings still choose how Share works and say that sending isn't set up.
import SendSettingsPanel from '../components/SendSettingsPanel.jsx';

export function sendMenuItem({ base = '/', fetchImpl, initialConfig } = {}) {
  return {
    id: 'sending',
    label: 'Sending',
    icon: 'sliders',
    Panel: SendSettingsPanel,
    props: { base, fetchImpl, initialConfig: initialConfig ?? null },
  };
}
