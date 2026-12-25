import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

// Imported by the configuration and the journeys themselves. A different
// Playwright config must not bypass the launch record and live Docker checks.
const guard = join(import.meta.dirname, '../../scripts/test-stack/stack.mjs');
execFileSync(process.execPath, [guard, 'e2e'], { stdio: 'inherit' });

export const stack = {
  project: process.env.COMPOSE_PROJECT_NAME!,
  baseURL: process.env.BASE_URL!,
  directory: process.env.CARTA_TEST_DIR!,
};
