import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Two builds from one source:
//   default  GitHub Pages copy: base below, outDir dist, no prefill code.
//   --mode cf  Cloudflare copy: base /order-of-service-generator/, outDir dist-cf, prefill on.
// __PREFILL__ is replaced with a boolean literal so the Pages build drops the prefill code.
export default defineConfig(({ mode }) => {
  const cf = mode === 'cf';
  return {
    plugins: [react()],
    base: cf ? '/order-of-service-generator/' : '/wauchope-sda-order-of-service-generator/',
    build: { outDir: cf ? 'dist-cf' : 'dist' },
    define: { __PREFILL__: JSON.stringify(cf) },
  };
});
