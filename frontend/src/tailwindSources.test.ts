import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';

const FRONTEND_ROOT = resolve(import.meta.dirname, '..');
const INDEX_CSS_PATH = resolve(import.meta.dirname, 'index.css');
const TAILWIND_CSS_ENTRY = createRequire(import.meta.url).resolve('tailwindcss/index.css');

// Dedicated canary inside this test file so a regression of `@source not './**/*.test.*'`
// fails even if the app later starts using any class that happened to appear in other tests.
const COLOCATED_TEST_CANARY = 'z-[987654]';

async function buildStylesheet(
  root: string,
  cssEntry: string,
  aliasTailwind = false,
): Promise<string> {
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    ...(aliasTailwind ? { resolve: { alias: { tailwindcss: TAILWIND_CSS_ENTRY } } } : {}),
    plugins: [tailwindcss()],
    build: {
      write: false,
      rolldownOptions: { input: cssEntry },
    },
  });

  const outputs = Array.isArray(result) ? result : [result];
  for (const chunk of outputs) {
    if (!('output' in chunk)) continue;
    const cssAsset = chunk.output.find(
      (item) => item.type === 'asset' && item.fileName.endsWith('.css'),
    );
    if (cssAsset && cssAsset.type === 'asset') {
      return typeof cssAsset.source === 'string'
        ? cssAsset.source
        : new TextDecoder().decode(cssAsset.source);
    }
  }

  throw new Error(`No CSS asset emitted for ${cssEntry}`);
}

describe('Tailwind CSS source detection', () => {
  let appCss = '';
  let fixtureCss = '';

  beforeAll(async () => {
    appCss = await buildStylesheet(FRONTEND_ROOT, INDEX_CSS_PATH);

    const fixtureRoot = mkdtempSync(join(tmpdir(), 'carta-tailwind-sources-'));
    try {
      mkdirSync(join(fixtureRoot, 'src/test/msw'), { recursive: true });
      mkdirSync(join(fixtureRoot, 'src/feature'), { recursive: true });
      writeFileSync(join(fixtureRoot, 'src/index.css'), readFileSync(INDEX_CSS_PATH, 'utf-8'));
      writeFileSync(join(fixtureRoot, 'index.html'), '<div class="z-[11101]"></div>\n');
      writeFileSync(join(fixtureRoot, 'src/App.tsx'), "export const appClass = 'z-[11102]';\n");
      // Non-`.test.` helpers under src/test/ isolate `@source not './test'`.
      writeFileSync(
        join(fixtureRoot, 'src/test/helper.ts'),
        "export const helper = 'z-[99901]';\n",
      );
      writeFileSync(
        join(fixtureRoot, 'src/test/msw/nested.ts'),
        "export const nested = 'z-[99904]';\n",
      );
      // Co-located test files outside src/test/ isolate `@source not './**/*.test.*'`.
      writeFileSync(
        join(fixtureRoot, 'src/feature/Widget.test.tsx'),
        "export const nestedTest = 'z-[99902]';\n",
      );
      writeFileSync(
        join(fixtureRoot, 'src/root.test.ts'),
        "export const rootTest = 'z-[99903]';\n",
      );

      fixtureCss = await buildStylesheet(fixtureRoot, join(fixtureRoot, 'src/index.css'), true);
    } finally {
      rmSync(fixtureRoot, { recursive: true, force: true });
    }
  });

  it('excludes test-only rules from the built application stylesheet', () => {
    expect(COLOCATED_TEST_CANARY).toBe('z-[987654]');
    expect(appCss).not.toContain('.z-\\[987654\\]');
    // Historical witnesses from src/test/viewerConsole.test.ts (E-95).
    expect(appCss).not.toContain('.border-r-0');
    expect(appCss).not.toContain('.pt-12\\!');
  });

  it('keeps application utilities, dynamic class maps and custom utilities', () => {
    // E-97 custom utility and WebKit column-sizing rule
    expect(appCss).toContain('.quantity-list');
    expect(appCss).toContain('max-width:min-content');
    // Dynamic color and tone maps (utils/colors.ts, components/ui/Badge.tsx)
    expect(appCss).toContain('.bg-blue-500\\/20');
    expect(appCss).toContain('.bg-accent\\/12');
    // Scrim opacity utility and shared layout constant (pages/public/publicLayout.ts)
    expect(appCss).toContain('.bg-black\\/50');
    expect(appCss).toContain('.max-w-\\[88rem\\]');
  });

  it('excludes non-test helper files inside src/test/ via @source not "./test"', () => {
    expect(fixtureCss).not.toContain('.z-\\[99901\\]');
    expect(fixtureCss).not.toContain('.z-\\[99904\\]');
  });

  it('excludes co-located *.test.* files at root and nested paths via @source not "./**/*.test.*"', () => {
    expect(fixtureCss).not.toContain('.z-\\[99902\\]');
    expect(fixtureCss).not.toContain('.z-\\[99903\\]');
  });

  it('keeps automatic detection of index.html and application sources under src/', () => {
    expect(fixtureCss).toContain('.z-\\[11101\\]');
    expect(fixtureCss).toContain('.z-\\[11102\\]');
  });
});
