import { describe, it, expect, vi } from 'vitest';
import { isEmail, parseAddressList, normaliseEmail } from '../../src/send/address.js';
import {
  STORAGE_KEY,
  emptySettings,
  loadSettings,
  saveSettings,
  subscribeSettings,
  withDefaults,
  recipientProblem,
  sendProblem,
} from '../../src/send/settings.js';
import { pdfFileName, serviceDateIso } from '../../src/pdf/naming.js';
import { sendMenuItem } from '../../src/send/menuItem.js';
import SendSettingsPanel from '../../src/components/SendSettingsPanel.jsx';

function memoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
}

describe('addresses', () => {
  it.each(['a@example.org', 'first.last+tag@mail.example.com', "o'brien@example.com"])('accepts %s', (a) => {
    expect(isEmail(a)).toBe(true);
  });
  it.each(['', 'a', 'a@b', '@example.org', 'a@example', 'a b@example.org', 'A <a@example.org>', 'a@example.org,b@example.org',
    'a..b@example.org', '.a@example.org', 'a@-x.example.org', 'a@example.org\n', `${'x'.repeat(65)}@example.org`, null, 42])(
    'refuses %j', (a) => {
      expect(isEmail(a)).toBe(false);
    },
  );
  it('lower-cases only the domain and parses a list', () => {
    expect(normaliseEmail(' Ann@Example.ORG ')).toBe('Ann@example.org');
    expect(parseAddressList('a@example.org, bad, A@example.org ,b@example.com')).toEqual(['a@example.org', 'b@example.com']);
    expect(parseAddressList(undefined)).toEqual([]);
    expect(parseAddressList(Array.from({ length: 12 }, (_, i) => `p${i}@example.org`))).toHaveLength(10);
  });
});

describe('settings on this device', () => {
  it('starts as Both, with nothing saved for the reply address or recipients', () => {
    expect(loadSettings(memoryStorage())).toEqual({ mode: 'both', name: '', replyTo: null, recipients: null });
  });

  it('saves and loads them back', () => {
    const storage = memoryStorage();
    const value = { mode: 'share', name: 'Sam', replyTo: 'me@example.org', recipients: ['a@example.org'] };
    expect(saveSettings(value, storage)).toBe(true);
    expect(JSON.parse(storage.map.get(STORAGE_KEY))).toEqual(value);
    expect(loadSettings(storage)).toEqual(value);
  });

  it('survives damaged or hostile storage', () => {
    expect(loadSettings(memoryStorage({ [STORAGE_KEY]: '{oops' }))).toEqual(emptySettings());
    const odd = { mode: 'fax', name: 7, replyTo: 3, recipients: ['ok@example.org', 'nope', 5] };
    expect(loadSettings(memoryStorage({ [STORAGE_KEY]: JSON.stringify(odd) }))).toEqual({
      mode: 'both', name: '', replyTo: null, recipients: ['ok@example.org'],
    });
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
    expect(loadSettings(broken)).toEqual(emptySettings());
    expect(saveSettings(emptySettings(), broken)).toBe(false);
  });

  it('tells subscribers of each save, until they unsubscribe', () => {
    const fn = vi.fn();
    const off = subscribeSettings(fn);
    saveSettings({ mode: 'app', name: '', replyTo: 'me@example.org', recipients: ['a@example.org', 'bad'] }, memoryStorage());
    expect(fn).toHaveBeenCalledWith({ mode: 'app', name: '', replyTo: 'me@example.org', recipients: ['a@example.org'] });
    off();
    saveSettings(emptySettings(), memoryStorage());
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('fills what is not saved from the server: the sign-in email and the default recipients', () => {
    const config = { email: 'me@example.org', enabled: true, defaultRecipients: ['x@example.org', 'y@example.org'] };
    expect(withDefaults(emptySettings(), config)).toEqual({
      mode: 'both', name: '', replyTo: 'me@example.org', recipients: ['x@example.org', 'y@example.org'],
    });
    // A saved list wins, even an empty one; so does a saved reply address.
    expect(withDefaults({ ...emptySettings(), replyTo: 'other@example.org', recipients: [] }, config)).toMatchObject({
      replyTo: 'other@example.org', recipients: [],
    });
    expect(withDefaults(emptySettings(), null)).toMatchObject({ replyTo: '', recipients: [] });
  });

  it('explains what stops an add or a send', () => {
    expect(recipientProblem('', [])).toMatch(/Type/);
    expect(recipientProblem('nope', [])).toMatch(/look like/);
    expect(recipientProblem('A@example.org', ['a@example.org'])).toMatch(/already/);
    expect(recipientProblem('k@example.org', Array.from({ length: 10 }, (_, i) => `p${i}@example.org`))).toMatch(/At most 10/);
    expect(recipientProblem('ok@example.org', [])).toBeNull();
    expect(sendProblem({ recipients: [], replyTo: 'me@example.org' })).toMatch(/Add someone/);
    expect(sendProblem({ recipients: ['a@example.org'], replyTo: 'x' })).toMatch(/reply address/);
    expect(sendProblem({ recipients: ['a@example.org'], replyTo: ' me@example.org ' })).toBeNull();
  });
});

describe('the PDF names and dates', () => {
  const now = new Date('2026-12-18T00:00:00Z');
  it('names the file as the download always has', () => {
    expect(pdfFileName({ day: '19', month: 'December' }, now)).toBe('Order of Service - 19 December 2026.pdf');
  });
  it('gives the service date, crossing the year when nearer', () => {
    expect(serviceDateIso({ day: '19', month: 'December' }, now)).toBe('2026-12-19');
    expect(serviceDateIso({ day: '2', month: 'January' }, now)).toBe('2027-01-02');
    expect(serviceDateIso({ day: '31', month: 'February' }, now)).toBeNull();
    expect(serviceDateIso({ day: '', month: 'December' }, now)).toBeNull();
  });
});

describe('the menu item', () => {
  it('has the ⋮ menu item shape', () => {
    const item = sendMenuItem({ base: '/x/' });
    expect(item).toEqual({ id: 'sending', label: 'Sending', icon: 'sliders', Panel: SendSettingsPanel, props: { base: '/x/', fetchImpl: undefined, initialConfig: null } });
  });
});
