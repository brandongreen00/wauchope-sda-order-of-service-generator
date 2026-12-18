import { describe, it, expect } from 'vitest';
import { copyAddress } from '../../src/send/address.js';

describe('copyAddress', () => {
  const to = ['a@example.org'];
  it('prefers the Access address, then the reply address', () => {
    expect(copyAddress({ accessEmail: 'o@example.org', replyTo: 'r@example.net', to })).toBe('o@example.org');
    expect(copyAddress({ accessEmail: '', replyTo: ' r@Example.NET ', to })).toBe('r@example.net');
    expect(copyAddress({ accessEmail: 'not an address', replyTo: 'r@example.net', to })).toBe('r@example.net');
  });
  it('is null with no usable address, or when the address is already a recipient', () => {
    expect(copyAddress({ accessEmail: undefined, replyTo: '', to })).toBeNull();
    expect(copyAddress({ accessEmail: 'A@example.org', replyTo: 'r@example.net', to })).toBeNull();
  });
});
