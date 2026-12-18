import { useCallback, useEffect, useRef, useState } from 'react';
import { ZONE_LABELS, guessZone, pushSupport } from '../notify/client.js';

// The Notifications panel of the ⋮ menu. Settings belong to the signed-in person (every device
// they turned on gets the same notifications); turning on and off is per device.

const ERRORS = {
  signed_out: 'You have been signed out. Reload the page to sign in again.',
  no_devices: 'This device is not registered. Turn notifications off and on again.',
  not_configured: 'Notifications are not set up on the server yet.',
};
const errorText = (err, fallback) => ERRORS[err?.code] ?? fallback;

export default function NotificationsPanel({ client, initialConfig, win = window }) {
  const [support] = useState(() => pushSupport(win));
  const [config, setConfig] = useState(initialConfig); // { settings, devices, publicKey }
  const [subscribed, setSubscribed] = useState(null); // null while checking this device
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);

  // Register the service worker now, so a tap on "Turn on" can subscribe at once.
  useEffect(() => {
    if (support !== 'ok') return;
    let cancelled = false;
    client
      .currentSubscription()
      .then(async (sub) => {
        if (cancelled) return;
        setSubscribed(Boolean(sub));
        // The server forgets a device whose push service said it had gone; put it back.
        if (sub && initialConfig.devices === 0) {
          const next = await client.resync(sub);
          if (!cancelled) setConfig((c) => ({ ...c, ...next }));
        }
      })
      .catch(() => !cancelled && setSubscribed(false));
    return () => {
      cancelled = true;
    };
  }, [client, support, initialConfig.devices]);

  const turnOn = useCallback(async () => {
    setBusy(true);
    setMessage('');
    try {
      const settings = initialConfig.devices === 0 ? { zone: guessZone() } : undefined;
      const next = await client.turnOn({ publicKey: config.publicKey, settings });
      if (!alive.current) return;
      setConfig((c) => ({ ...c, ...next }));
      setSubscribed(true);
      setMessage('Notifications are on for this device.');
    } catch (err) {
      if (!alive.current) return;
      const denied = win.Notification?.permission === 'denied';
      setMessage(denied ? 'Notifications are blocked. Allow them in this device’s settings, then try again.' : errorText(err, 'Couldn’t turn on notifications. Try again.'));
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [client, config.publicKey, initialConfig.devices, win]);

  const turnOff = useCallback(async () => {
    setBusy(true);
    setMessage('');
    try {
      const next = await client.turnOff();
      if (!alive.current) return;
      if (next) setConfig((c) => ({ ...c, ...next }));
      setSubscribed(false);
      setMessage('Notifications are off for this device.');
    } catch (err) {
      if (alive.current) setMessage(errorText(err, 'Couldn’t turn off notifications. Try again.'));
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [client]);

  const change = useCallback(
    async (patch) => {
      const before = config.settings;
      setConfig((c) => ({ ...c, settings: { ...c.settings, ...patch } }));
      setMessage('');
      try {
        await client.saveSettings(patch);
        if (alive.current) setMessage('Saved.');
      } catch (err) {
        if (!alive.current) return;
        setConfig((c) => ({ ...c, settings: before }));
        setMessage(errorText(err, 'Couldn’t save that. Try again.'));
      }
    },
    [client, config.settings],
  );

  const test = useCallback(async () => {
    setBusy(true);
    setMessage('');
    try {
      const r = await client.sendTest();
      if (!alive.current) return;
      setConfig((c) => ({ ...c, devices: r.devices }));
      setMessage(r.sent > 0 ? 'Sent. It should arrive in a few seconds.' : 'The notification couldn’t be delivered. Turn notifications off and on again.');
    } catch (err) {
      if (alive.current) setMessage(errorText(err, 'Couldn’t send a test. Try again.'));
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [client]);

  const { settings } = config;
  let body;
  if (support === 'ios-add-to-home-screen') {
    body = (
      <div className="notify__note">
        <p>On iPhone and iPad, notifications work only in the app added to your Home Screen (iOS 16.4 or later):</p>
        <ol>
          <li>In Safari, tap the Share button, then Add to Home Screen.</li>
          <li>Open Order of Service from your Home Screen and sign in.</li>
          <li>Open this menu there and turn notifications on.</li>
        </ol>
      </div>
    );
  } else if (support === 'unsupported') {
    body = <p className="notify__note">This browser can’t receive notifications from the app.</p>;
  } else if (support === 'denied') {
    body = <p className="notify__note">Notifications are blocked for this app. Allow them in this device’s settings, then open this menu again.</p>;
  } else if (subscribed === null) {
    body = <p className="notify__note">Checking this device…</p>;
  } else if (!subscribed) {
    body = (
      <div className="notify__actions">
        <button type="button" className="btn btn-primary" onClick={turnOn} disabled={busy}>
          Turn on notifications
        </button>
      </div>
    );
  } else {
    body = (
      <>
        <fieldset className="notify__choices">
          <legend className="sr-only">Notify me</legend>
          <label className="toggle-row">
            <input type="checkbox" checked={settings.ready} onChange={(e) => change({ ready: e.target.checked })} />
            <span className="toggle-row__text">
              When the emails are in
              <span className="toggle-row__hint">Once the bulletin and the worship email with the hymns have both arrived for the coming Sabbath.</span>
            </span>
          </label>
          <label className="toggle-row">
            <input type="checkbox" checked={settings.reminder} onChange={(e) => change({ reminder: e.target.checked })} />
            <span className="toggle-row__text">
              Friday reminder
              <span className="toggle-row__hint">At 7:00 am on Friday if either email is still missing, so you can reach out.</span>
            </span>
          </label>
          <div className="notify__zone">
            <label htmlFor="notify-zone">Your time zone</label>
            <select id="notify-zone" value={settings.zone} onChange={(e) => change({ zone: e.target.value })}>
              {Object.entries(ZONE_LABELS).map(([zone, text]) => (
                <option key={zone} value={zone}>
                  {text}
                </option>
              ))}
            </select>
          </div>
        </fieldset>
        <div className="notify__actions">
          <button type="button" className="btn btn-accent btn-sm" onClick={test} disabled={busy}>
            Send test notification
          </button>
          <button type="button" className="btn btn-sm" onClick={turnOff} disabled={busy}>
            Turn off on this device
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="notify">
      <p className="notify__lede">
        Get a notification when the bulletin and the pastor’s worship email for the coming Sabbath are both in, and a reminder on Friday
        morning if one is missing.
      </p>
      {body}
      <p className="notify__status" role="status" aria-live="polite">
        {message}
      </p>
    </div>
  );
}
