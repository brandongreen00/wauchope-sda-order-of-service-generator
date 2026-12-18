import { useEffect, useState } from 'react';
import SendSettings from './SendSettings.jsx';
import { loadSettings, saveSettings, withDefaults } from '../send/settings.js';
import { fetchSendConfig } from '../send/client.js';

// SendSettings with its storage: loads this device's settings, fills the gaps from the server's
// config (GET /api/me), and saves every change. It has the shape of a ⋮ menu item's Panel
// (props plus onClose, see src/send/menuItem.js), and is what the temporary dialog beside Send shows.
// initialConfig skips the request when the caller already has the config.

export default function SendSettingsPanel({ base = '/', fetchImpl, storage, initialConfig = null }) {
  const [config, setConfig] = useState(initialConfig);
  const [saved, setSaved] = useState(() => loadSettings(storage));

  useEffect(() => {
    if (initialConfig) return undefined;
    let alive = true;
    fetchSendConfig({ base, fetchImpl }).then((c) => alive && setConfig(c));
    return () => {
      alive = false;
    };
  }, [base, fetchImpl, initialConfig]);

  const change = (next) => {
    setSaved(next);
    saveSettings(next, storage);
  };

  return <SendSettings value={withDefaults(saved, config)} onChange={change} appSendAvailable={config?.enabled !== false} />;
}
