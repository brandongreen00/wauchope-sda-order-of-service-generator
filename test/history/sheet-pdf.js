import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Renders the app's own Order of Service PDF in Node (as test/pdf-emoji.test.js
// does). `fill(state)` sets invented names and songs on a blank form.
export async function renderSheet(fill) {
  const publicDir = resolve(fileURLToPath(import.meta.url), '..', '..', '..', 'public');
  process.env.FONT_BASE_OVERRIDE = `${publicDir}/`;
  const { renderToBuffer } = await import('@react-pdf/renderer');
  const React = (await import('react')).default;
  const OrderOfServicePDF = (await import('../../src/pdf/OrderOfServicePDF.jsx')).default;
  const { emptyState } = await import('../../src/data/emptyState.js');
  const state = emptyState(new Date('2026-09-20T00:00:00Z'));
  fill(state);
  return renderToBuffer(React.createElement(OrderOfServicePDF, { state }));
}

export const song = (number, title, key = '', modulation = null) => ({ number, title, key, modulation });
