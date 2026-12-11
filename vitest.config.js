import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Tests run in plain Node by default. A test that needs a DOM opts in with
// `// @vitest-environment happy-dom` on its first line.
export default defineConfig({
  plugins: [react()],
  define: { __PREFILL__: false },
  test: {
    environment: 'node',
    include: ['test/**/*.test.{js,jsx}'],
    setupFiles: ['./test/setup.js'],
  },
});
