import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // vite-plugin-pwa (vite.config.ts) is not loaded here: its virtual module gets a stand-in.
    alias: { 'virtual:pwa-register': '/src/test/pwaRegister.ts' },
  },
  test: {
    globals: true,
    // Vitest defaults to the `minimal` reporter under an AI agent, which hides the
    // console of passing tests. Pin it so the output is the same everywhere.
    reporters: ['default', ...(process.env.GITHUB_ACTIONS === 'true' ? ['github-actions'] : [])],
    environment: 'jsdom',
    css: false,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    testTimeout: 10000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'json'],
      // List every source file, even those no test imports, so untested code
      // counts as 0% instead of disappearing from the report.
      // Keep `exclude` in sync with the delta coverage rules in ../scripts/workflow/delta.mjs.
      include: ['src/**/*.{ts,tsx}'],
      thresholds: {
        lines: 90,
        functions: 60,
        branches: 85,
        statements: 60,
      },
      exclude: [
        'src/test/**',
        'src/main.tsx',
        'src/vite-env.d.ts',
        'src/i18n/**',
        '*.config.*',
        'src/**/*.test.{ts,tsx}',
        'src/types/**',
      ],
    },
  },
});
