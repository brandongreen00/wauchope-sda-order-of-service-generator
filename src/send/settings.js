// The Send settings kept on this device (localStorage), so they are set once.
// Cloudflare build only: reached through SendPanel, which the Pages build leaves out.
//
// Stored: { mode, name, replyTo, recipients }. replyTo and recipients are null until the person
// saves their own: until then the reply address is the signed-in email and the recipients are the
// Worker's DEFAULT_RECIPIENTS (from GET /api/me), so those defaults never live in the code.
import { MAX_RECIPIENTS, isEmail, normaliseEmail, sameEmail } from './address.js';

export const STORAGE_KEY = 'oos-send-settings-v1';
export const MODES = ['app', 'share', 'both'];
export const MODE_LABELS = { app: 'From the app', share: 'Share from phone', both: 'Both' };
export const DEFAULT_MODE = 'both';
const MAX_NAME = 60;

export function emptySettings() {
  return { mode: DEFAULT_MODE, name: '', replyTo: null, recipients: null };
}

function clean(raw) {
  const s = emptySettings();
  if (!raw || typeof raw !== 'object') return s;
  if (MODES.includes(raw.mode)) s.mode = raw.mode;
  if (typeof raw.name === 'string') s.name = raw.name.slice(0, MAX_NAME);
  if (typeof raw.replyTo === 'string') s.replyTo = raw.replyTo.slice(0, 254);
  if (Array.isArray(raw.recipients)) {
    s.recipients = raw.recipients.filter((r) => typeof r === 'string' && isEmail(r)).slice(0, MAX_RECIPIENTS);
  }
  return s;
}

/** What this device saved (missing, unreadable or damaged storage gives the empty settings). */
export function loadSettings(storage = globalThis.localStorage) {
  try {
    const text = storage?.getItem(STORAGE_KEY);
    return clean(text ? JSON.parse(text) : null);
  } catch {
    return emptySettings();
  }
}

// Everyone showing the settings (the Send button, a settings panel) hears of each save, so a
// panel opened from anywhere (today the button beside Send, later the ⋮ menu) keeps them in step.
const listeners = new Set();

/** Calls fn(settings) after every save; returns the unsubscribe. */
export function subscribeSettings(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Saves; returns false when storage is unavailable (private mode, full). Listeners hear of it either way. */
export function saveSettings(value, storage = globalThis.localStorage) {
  let ok;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(clean(value)));
    ok = true;
  } catch {
    ok = false;
  }
  const cleaned = clean(value);
  for (const fn of [...listeners]) {
    try {
      fn(cleaned);
    } catch {
      // One broken listener must not stop the others.
    }
  }
  return ok;
}

/** The settings as shown and used: the saved ones, with the server's defaults where nothing is saved. */
export function withDefaults(saved, config) {
  return {
    mode: saved.mode,
    name: saved.name,
    replyTo: saved.replyTo ?? config?.email ?? '',
    recipients: saved.recipients ?? config?.defaultRecipients ?? [],
  };
}

/** Why a recipient can't be added, or null. */
export function recipientProblem(address, list) {
  const a = normaliseEmail(address);
  if (!a) return 'Type an email address.';
  if (!isEmail(a)) return 'That doesn’t look like an email address.';
  if (list.some((b) => sameEmail(a, b))) return 'That address is already on the list.';
  if (list.length >= MAX_RECIPIENTS) return `At most ${MAX_RECIPIENTS} recipients.`;
  return null;
}

/** Why sending from the app can't go ahead with these settings, or null. */
export function sendProblem(settings) {
  if (!settings.recipients.length) return 'Add someone to send to in Sending settings.';
  if (!isEmail(normaliseEmail(settings.replyTo))) return 'Set a valid reply address in Sending settings.';
  return null;
}
