import { defineConfig, devices } from '@playwright/test';
import { join } from 'node:path';
import { stack } from './support/stack';

/** Pages a guest sees: they also run on a phone, where the public menu is mostly used. */
const PUBLIC_SPECS = /\.public\.spec\.ts$/;

/** Journeys of the browser matrix alone: they would eat into the API quota of the main suite. */
const MATRIX_ONLY = /@matrix-only/;

/** Journeys added to the main suite by `E2E_EXTRA=1`, to compare both on the same code (D-68). */
const EXTRA = /@extra/;
const extra = process.env.E2E_EXTRA;
if (extra && (extra !== '1' || process.env.E2E_BROWSER)) {
  throw new Error('E2E_EXTRA must be 1, without E2E_BROWSER');
}

const ENGINES = {
  chromium: devices['Desktop Chrome'],
  firefox: devices['Desktop Firefox'],
  webkit: devices['Desktop Safari'],
};

const setup = { name: 'setup', testMatch: /auth\.setup\.ts$/ };

const mainSuite = [
  setup,
  {
    name: 'chromium',
    testMatch: /\.spec\.ts$/,
    grepInvert: extra ? MATRIX_ONLY : [MATRIX_ONLY, EXTRA],
    use: { ...devices['Desktop Chrome'] },
    dependencies: ['setup'],
  },
  {
    name: 'mobile',
    testMatch: PUBLIC_SPECS,
    grepInvert: extra ? undefined : EXTRA,
    // Pixel 7 runs on Chromium: a single browser keeps the job short
    use: { ...devices['Pixel 7'] },
    dependencies: ['setup'],
  },
];

/**
 * `E2E_BROWSER` picks one engine of the browser matrix: the journeys tagged @matrix, in French
 * on a 375 px screen. One engine per launch, so that each gets its own stack, session and quota.
 * The same desktop profile everywhere: Firefox has no phone emulation.
 */
function matrixSuite(browser: string) {
  if (!Object.hasOwn(ENGINES, browser)) {
    throw new Error(`E2E_BROWSER must be one of ${Object.keys(ENGINES).join(', ')}`);
  }
  return [
    setup,
    {
      name: `${browser}-fr-375`,
      testMatch: /\.spec\.ts$/,
      grep: /@matrix/,
      use: {
        ...ENGINES[browser as keyof typeof ENGINES],
        viewport: { width: 375, height: 812 },
        locale: 'fr-FR',
      },
      dependencies: ['setup'],
    },
  ];
}

const browser = process.env.E2E_BROWSER;

export default defineConfig({
  testDir: './tests',
  outputDir: join('test-results', stack.project),
  // One backend and one SQLite file behind every test: the journeys create their own data
  // with a unique suffix and run one after the other, which keeps them free of races.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  // No retry: a test that passes on the second try is a flaky test, and must show as one
  retries: 0,
  reporter: [
    ['list'],
    ['./support/journeys.ts'],
    ...(process.env.CI
      ? [
          [
            'html',
            { open: 'never', outputFolder: join('playwright-report', stack.project) },
          ] as const,
        ]
      : []),
    ...(browser ? [['./support/summary.ts'] as const] : []),
  ],
  use: {
    baseURL: stack.baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // The interface and the assertions are in English whatever the browser language
    locale: 'en-US',
  },
  projects: browser ? matrixSuite(browser) : mainSuite,
});
