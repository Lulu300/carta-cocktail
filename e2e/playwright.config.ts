import { defineConfig, devices } from '@playwright/test';
import { join } from 'node:path';
import { stack } from './support/stack';

/** Pages a guest sees: they also run on a phone, where the public menu is mostly used. */
const PUBLIC_SPECS = /\.public\.spec\.ts$/;

/**
 * Pages of a menu and of its items. They have a desktop stack of their own (C-76): with them,
 * chromium-main went over 500 of the 600 requests. The recipe conflict runs there too (C-102):
 * chromium-main has no room left for its two editors. Any other file runs in chromium-main.
 */
const MENU_SPECS = [
  'admin-phone-width',
  'availability-warnings',
  'menu-conflict',
  'personal-bottle-menu',
  'public-layout',
  'publish-menu',
  'recipe-conflict',
].map((name) => `**/${name}.spec.ts`);

/** Journeys of the browser matrix alone. */
const MATRIX_ONLY = /@matrix-only/;

const ENGINES = {
  chromium: devices['Desktop Chrome'],
  firefox: devices['Desktop Firefox'],
  webkit: devices['Desktop Safari'],
};

const setup = { name: 'setup', testMatch: /auth\.setup\.ts$/ };

const profiles = [
  {
    name: 'chromium-main',
    testMatch: /\.spec\.ts$/,
    testIgnore: [PUBLIC_SPECS, ...MENU_SPECS],
    grepInvert: MATRIX_ONLY,
    use: { ...devices['Desktop Chrome'] },
    dependencies: ['setup'],
  },
  {
    name: 'chromium-menus',
    testMatch: MENU_SPECS,
    grepInvert: MATRIX_ONLY,
    use: { ...devices['Desktop Chrome'] },
    dependencies: ['setup'],
  },
  {
    name: 'chromium-public',
    testMatch: PUBLIC_SPECS,
    grepInvert: MATRIX_ONLY,
    use: { ...devices['Desktop Chrome'] },
    dependencies: ['setup'],
  },
  {
    name: 'mobile',
    testMatch: PUBLIC_SPECS,
    grepInvert: MATRIX_ONLY,
    // Pixel 7 runs on Chromium: a single browser keeps the job short
    use: { ...devices['Pixel 7'] },
    dependencies: ['setup'],
  },
];

const PROFILE_GROUPS: Record<string, string[]> = {
  chromium: ['chromium-main', 'chromium-menus', 'chromium-public'],
};

/**
 * `E2E_PROFILE` picks one profile of the main suite, or `chromium` for the desktop ones (which
 * the launcher expands onto three sequential stacks). Each profile runs on its own stack so
 * every launch stays well below the 600 req/min API limit (D-68, D-83).
 */
function mainSuite(profile?: string) {
  const wanted = profile
    ? Object.hasOwn(PROFILE_GROUPS, profile)
      ? PROFILE_GROUPS[profile]
      : [profile]
    : undefined;
  const picked = profiles.filter(({ name }) => !wanted || wanted.includes(name));
  if (!picked.length) {
    const allowed = [...Object.keys(PROFILE_GROUPS), ...profiles.map(({ name }) => name)];
    throw new Error(`E2E_PROFILE must be one of ${allowed.join(', ')}`);
  }
  return [setup, ...picked];
}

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

const { E2E_BROWSER: browser, E2E_PROFILE: profile } = process.env;
if (browser && profile) throw new Error('Set E2E_BROWSER or E2E_PROFILE, not both');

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
  projects: browser ? matrixSuite(browser) : mainSuite(profile),
});
