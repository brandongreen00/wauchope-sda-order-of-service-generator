// The ⋮ menu's items (Cloudflare copy only; App reaches this through a dynamic import, so the
// GitHub Pages build has none of it). Each item is { id, label, icon, Panel, props }: the menu
// shows the label and opens Panel with props. An item whose server side is not set up is left
// out, and with no items the menu is not shown. A new feature adds its entry here.
import NotificationsPanel from '../components/NotificationsPanel.jsx';
import { createNotifyClient } from '../notify/client.js';

export async function loadMenuItems({ base = '/', fetchImpl } = {}) {
  const items = [];

  const notify = createNotifyClient({ base, fetchImpl });
  try {
    const config = await notify.config();
    if (config?.available) {
      items.push({ id: 'notifications', label: 'Notifications', icon: 'bell', Panel: NotificationsPanel, props: { client: notify, initialConfig: config } });
    }
  } catch {
    // Signed out or offline: no Notifications item this time.
  }

  return items;
}
