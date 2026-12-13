import assert from 'node:assert/strict';
import test from 'node:test';
import { differences } from './exclusions.mjs';

test('compares source exclusions in both directions, including implicit skips and actual paths', () => {
  const text = `export default defineConfig({test:{
    exclude: ['not-coverage'],
    coverage: {exclude: [
      'src/test/**', 'src/**/*.test.{ts,tsx}', 'src/vite-env.d.ts', 'dist/**', '*.config.*',
      'src/ignored.ts',
    ]},
  }});`;
  const files = [
    'src/extra.d.ts',
    'src/vite-env.d.ts',
    'src/test/a.ts',
    'src/ignored.ts',
    'src/x.test.tsx',
    'src/x.tsx',
  ];
  assert.deepEqual(
    differences(
      'frontend',
      text,
      files.map((file) => 'frontend/' + file),
      ['--ignore', 'frontend/src/test/**', '--ignore', 'frontend/src/new/**'],
    ),
    [
      'Vitest only: frontend/src/ignored.ts',
      'Delta only: frontend/src/new/**',
      'Delta only: frontend/src/extra.d.ts',
    ],
  );
});

test('does not execute or silently trust a computed config', () => {
  const text = 'export default defineConfig({test:{coverage:{exclude: getPatterns()}}});';
  assert.match(differences('frontend', text, [])[0], /Cannot compare dynamic/);
});
