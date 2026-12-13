import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { composeFile, root } from '../../scripts/test-stack/stack.mjs';
import { fakeDocker } from '../../scripts/test-stack/test/fixture.mjs';

const playwright = join(root, 'e2e/node_modules/.bin/playwright');
const testDir = join(root, 'e2e/tests');

async function fakeApp(t, requests) {
  const app = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    response.writeHead(401).end();
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  return `http://127.0.0.1:${app.address().port}`;
}

for (const scenario of ['setup', 'backup', 'different baseURL']) {
  test(`an alternate Playwright config cannot send requests through ${scenario}`, async (t) => {
    const { dir, env } = fakeDocker(t, scenario);
    const requests = [];
    const config = join(dir, 'alternate.config.cjs');
    writeFileSync(
      config,
      `module.exports = ${JSON.stringify({ testDir, testMatch: '**/auth.setup.ts' })}`,
    );
    env.CARTA_TEST_DIR = dir;
    env.ADMIN_PASSWORD = 'fake';
    env.PLAYWRIGHT_TEST_BASE_URL = await fakeApp(t, requests);
    let expected = /Use node scripts\/test-stack\/run.mjs e2e/;
    if (scenario === 'different baseURL') {
      // The launcher target is valid, but the Playwright fixture chose another app.
      const project = 'carta-e2e-0123456789abcdef';
      const url = await fakeApp(t, requests);
      const owner = 'test-owner';
      Object.assign(env, {
        COMPOSE_PROJECT_NAME: project,
        COMPOSE_FILE: composeFile,
        COMPOSE_DISABLE_ENV_FILE: '1',
        CARTA_TEST_ID: owner,
        JWT_SECRET: 'fake',
        BASE_URL: url,
        TEST_PORT: new URL(url).port,
      });
      writeFileSync(join(dir, 'state'), 'running');
      writeFileSync(
        join(dir, 'stack.json'),
        JSON.stringify({ project, owner, url, frontend: 'nginx' }),
      );
      expected = /Playwright baseURL does not match the test stack/;
    }
    const args =
      scenario === 'backup' ? ['-c', testDir, '--list', 'backup.spec.ts'] : ['-c', config];
    await assert.rejects(
      promisify(execFile)(playwright, ['test', ...args], { cwd: dir, env, timeout: 15000 }),
      (error) => {
        assert.deepEqual(requests, []);
        assert.equal(error.code, 1);
        assert.match(error.stdout + error.stderr, expected);
        return true;
      },
    );
  });
}
