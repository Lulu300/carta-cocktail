import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import { readIndexStylesheet } from './test/cssBlock';

const FRONTEND_ROOT = resolve(import.meta.dirname, '..');
const INDEX_CSS_PATH = resolve(import.meta.dirname, 'index.css');
const TAILWIND_CSS_ENTRY = createRequire(import.meta.url).resolve('tailwindcss/index.css');

// Dedicated canary inside this test file so a regression of `@source not './**/*.test.*'`
// fails without forbidding ordinary Tailwind utilities in application code.
const COLOCATED_TEST_CANARY = 'z-[987654]';

function classSelector(utility: string): string {
  return `.${utility.replace(/([[\]!/])/g, '\\$1')}`;
}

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

    const fixtureRoot = mkdtempSync(join(tmpdir(), 'carta.'));
    try {
      mkdirSync(join(fixtureRoot, 'src/test/msw'), { recursive: true });
      mkdirSync(join(fixtureRoot, 'src/feature'), { recursive: true });
      writeFileSync(join(fixtureRoot, 'src/index.css'), readIndexStylesheet());
      writeFileSync(join(fixtureRoot, 'index.html'), '<div class="z-[11101]"></div>\n');
      writeFileSync(
        join(fixtureRoot, 'src/App.tsx'),
        "export const appClasses = 'z-[11102] z-[11103]';\n",
      );
      // Non-`.test.` helpers under src/test/ isolate `@source not './test'`.
      writeFileSync(
        join(fixtureRoot, 'src/test/helper.ts'),
        "export const helper = 'z-[99901] z-[11103]';\n",
      );
      writeFileSync(
        join(fixtureRoot, 'src/test/msw/nested.ts'),
        "export const nested = 'z-[99904]';\n",
      );
      // Co-located test files outside src/test/ isolate `@source not './**/*.test.*'`.
      writeFileSync(
        join(fixtureRoot, 'src/feature/Widget.test.tsx'),
        "export const nestedTest = 'z-[99902] z-[11103]';\n",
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

  it('excludes this co-located test file from the built application stylesheet', () => {
    expect(appCss).not.toContain(classSelector(COLOCATED_TEST_CANARY));
  });

  it('keeps application utilities, dynamic class maps and custom utilities', () => {
    // E-97 custom utility (its dd sizing rule is verified against index.css in CocktailPublicPage.test.tsx)
    expect(appCss).toContain('.quantity-list');
    // Dynamic color and tone maps (utils/colors.ts, components/ui/Badge.tsx)
    expect(appCss).toContain('.bg-blue-500\\/20');
    expect(appCss).toContain('.bg-accent\\/12');
    // Modal scrim (components/layout/AdminLayout.tsx) and layout constant (pages/public/publicLayout.ts)
    expect(appCss).toContain('.bg-black\\/50');
    expect(appCss).toContain('.max-w-\\[88rem\\]');
  });

  it('excludes non-test helper files inside src/test/ via @source not "./test"', () => {
    expect(fixtureCss).not.toContain(classSelector('z-[99901]'));
    expect(fixtureCss).not.toContain(classSelector('z-[99904]'));
  });

  it('excludes co-located *.test.* files at root and nested paths via @source not "./**/*.test.*"', () => {
    expect(fixtureCss).not.toContain(classSelector('z-[99902]'));
    expect(fixtureCss).not.toContain(classSelector('z-[99903]'));
  });

  it('keeps index.html, application sources and classes shared with tests', () => {
    expect(fixtureCss).toContain(classSelector('z-[11101]'));
    expect(fixtureCss).toContain(classSelector('z-[11102]'));
    expect(fixtureCss).toContain(classSelector('z-[11103]'));
  });
});
