// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { loadMenuItems } from '../../src/menu/items.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ids = (items) => items.map((i) => i.id);

describe('loadMenuItems', () => {
  it('offers Notifications and Sending when notifications are set up', async () => {
    const fetchImpl = vi.fn(async () => json({ available: true, publicKey: 'k' }));
    const items = await loadMenuItems({ base: '/', fetchImpl });
    expect(ids(items)).toEqual(['notifications', 'sending']);
    expect(items.map((i) => i.label)).toEqual(['Notifications', 'Sending']);
    expect(items[1]).toMatchObject({ icon: 'sliders', props: { base: '/', fetchImpl } });
  });

  it('still offers Sending when notifications are off (no VAPID keys)', async () => {
    const fetchImpl = vi.fn(async () => json({ available: false }));
    expect(ids(await loadMenuItems({ base: '/', fetchImpl }))).toEqual(['sending']);
  });

  it('still offers Sending when the notifications check fails (signed out, offline)', async () => {
    const signedOut = vi.fn(async () => new Response('<html>login</html>', { status: 200 }));
    expect(ids(await loadMenuItems({ base: '/', fetchImpl: signedOut }))).toEqual(['sending']);
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(ids(await loadMenuItems({ base: '/', fetchImpl: offline }))).toEqual(['sending']);
  });
});
