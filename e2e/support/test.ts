import { test as base } from '@playwright/test';
import { labelsFor, type Labels } from './labels';
import { stack } from './stack';

export { expect, type APIRequestContext, type Page } from '@playwright/test';

// The resolved fixture can differ from BASE_URL via test.use or a custom config.
export const test = base.extend<{ checkedTarget: void; labels: Labels }>({
  checkedTarget: [
    async ({ baseURL }, use, { project, testId, title }) => {
      if (baseURL !== stack.baseURL)
        throw new Error('Playwright baseURL does not match the test stack');
      // Marks the start of the journey in the quota log (scripts/test-stack/quota.mjs). nginx
      // answers it alone, so it does not count in the API quota.
      const mark = new URLSearchParams({ id: testId, project: project.name, title });
      const { status } = await fetch(`${baseURL}/e2e-journey?${mark}`);
      if (status !== 200) throw new Error(`nginx answered ${status} to the mark of the journey`);
      await use();
    },
    { auto: true },
  ],
  // The journeys tagged @matrix also run in French (E2E_BROWSER in playwright.config.ts)
  labels: async ({ locale }, use) => use(labelsFor(locale)),
});
