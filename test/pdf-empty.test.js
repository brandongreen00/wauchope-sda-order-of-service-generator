// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

describe('empty state PDF', () => {
  it('renders in Node without throwing', async () => {
    const publicDir = resolve(fileURLToPath(import.meta.url), '..', '..', 'public');
    // Must be set before the PDF module is imported (it reads it at load time).
    process.env.FONT_BASE_OVERRIDE = `${publicDir}/`;
    const { renderToBuffer } = await import('@react-pdf/renderer');
    const React = (await import('react')).default;
    const OrderOfServicePDF = (await import('../src/pdf/OrderOfServicePDF.jsx')).default;
    const { emptyState } = await import('../src/data/emptyState.js');

    const buf = await renderToBuffer(React.createElement(OrderOfServicePDF, { state: emptyState() }));
    expect(buf.length).toBeGreaterThan(0);
    expect(buf.subarray(0, 4).toString('latin1')).toBe('%PDF');
  }, 60000);
});
