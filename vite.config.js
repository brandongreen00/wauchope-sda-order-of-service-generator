import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Two builds from one source:
//   default  GitHub Pages copy: base below, outDir dist, no prefill code.
//   --mode cf  Cloudflare copy: base /, outDir dist-cf, prefill on.
// __PREFILL__ is replaced with a boolean literal so the Pages build drops the prefill code.

// The Cloudflare copy is also a home-screen web app (for its notifications): the files in pwa/
// are added to that build only, with their <link> tags. The manifest is fetched with credentials
// (crossorigin="use-credentials") because the whole site sits behind Cloudflare Access.
const PWA_FILES = ['sw.js', 'manifest.webmanifest', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const PWA_TYPES = { '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const pwaPath = (f) => fileURLToPath(new URL(`./pwa/${f}`, import.meta.url));

function homeScreenApp() {
  return {
    name: 'home-screen-app',
    transformIndexHtml() {
      return [
        { tag: 'link', attrs: { rel: 'manifest', href: '/manifest.webmanifest', crossorigin: 'use-credentials' }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/icons/apple-touch-icon.png' }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-title', content: 'Order of Service' }, injectTo: 'head' },
      ];
    },
    generateBundle() {
      for (const fileName of PWA_FILES) this.emitFile({ type: 'asset', fileName, source: readFileSync(pwaPath(fileName)) });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = PWA_FILES.find((f) => req.url === `/${f}`);
        if (!file) return next();
        res.setHeader('Content-Type', PWA_TYPES[file.slice(file.lastIndexOf('.'))]);
        res.end(readFileSync(pwaPath(file)));
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const cf = mode === 'cf';
  return {
    plugins: [react(), ...(cf ? [homeScreenApp()] : [])],
    base: cf ? '/' : '/wauchope-sda-order-of-service-generator/',
    build: { outDir: cf ? 'dist-cf' : 'dist' },
    define: { __PREFILL__: JSON.stringify(cf) },
  };
});
