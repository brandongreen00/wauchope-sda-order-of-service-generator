// The Send settings as an item of the ⋮ menu (loadMenuItems, src/menu/items.js), whose items are
// { id, label, icon, Panel, props } and whose Panel gets { ...props, onClose }. It is the only way
// to the settings. The item is always offered: with sending off on the server, the settings still
// choose how Share works and say that sending isn't set up.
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
