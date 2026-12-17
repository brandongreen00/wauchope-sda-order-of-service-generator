// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

describe('PDF with prefilled values', () => {
  it('renders a name containing an emoji without throwing', async () => {
    const publicDir = resolve(fileURLToPath(import.meta.url), '..', '..', 'public');
    process.env.FONT_BASE_OVERRIDE = `${publicDir}/`;
    const { renderToBuffer } = await import('@react-pdf/renderer');
    const React = (await import('react')).default;
    const OrderOfServicePDF = (await import('../src/pdf/OrderOfServicePDF.jsx')).default;
    const { emptyState } = await import('../src/data/emptyState.js');

    const state = emptyState();
    state.people.av = 'Sam 😀 Lee';
    state.people.pianist = 'Ana 🎹 Cho 👨‍👩‍👧';
    state.hymns.closing = { ...state.hymns.closing, number: 305, title: 'Trust and Obey 🙏' };
    const buf = await renderToBuffer(React.createElement(OrderOfServicePDF, { state }));
    expect(buf.subarray(0, 4).toString('latin1')).toBe('%PDF');
  }, 60000);
});
