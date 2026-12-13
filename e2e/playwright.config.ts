import { defineConfig, devices } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

// The setup signs in and a journey restores the database. Verify the live target
// even on a direct invocation of Playwright, before starting any test.
execFileSync(
  process.execPath,
  [join(import.meta.dirname, '../scripts/test-stack/stack.mjs'), 'e2e'],
  {
    stdio: 'inherit',
  },
);
const project = process.env.COMPOSE_PROJECT_NAME!;

/** Pages a guest sees: they also run on a phone, where the public menu is mostly used. */
const PUBLIC_SPECS = /\.public\.spec\.ts$/;

export default defineConfig({
  testDir: './tests',
  outputDir: join('test-results', project),
  // One backend and one SQLite file behind every test: the journeys create their own data
  // with a unique suffix and run one after the other, which keeps them free of races.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  // No retry: a test that passes on the second try is a flaky test, and must show as one
  retries: 0,
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: join('playwright-report', project) }]]
    : [['list']],
  use: {
    baseURL: process.env.BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // The interface and the assertions are in English whatever the browser language
    locale: 'en-US',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts$/ },
    {
      name: 'chromium',
      testMatch: /\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
    },
    {
      name: 'mobile',
      testMatch: PUBLIC_SPECS,
      // Pixel 7 runs on Chromium: a single browser keeps the job short
      use: { ...devices['Pixel 7'] },
      dependencies: ['setup'],
    },
  ],
});
