import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { PROFILES, composeFile, root } from '../../scripts/test-stack/stack.mjs';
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

/** The environment and the launch record of a running stack, as run.mjs leaves them. */
function recordStack(dir, env, url) {
  const project = 'carta-e2e-0123456789abcdef';
  const owner = 'test-owner';
  Object.assign(env, {
    COMPOSE_PROJECT_NAME: project,
    COMPOSE_FILE: composeFile,
    COMPOSE_DISABLE_ENV_FILE: '1',
    CARTA_TEST_ID: owner,
    CARTA_TEST_DIR: dir,
    ADMIN_PASSWORD: 'fake',
    JWT_SECRET: 'fake',
    BASE_URL: url,
    TEST_PORT: new URL(url).port,
  });
  writeFileSync(join(dir, 'state'), 'running');
  writeFileSync(
    join(dir, 'stack.json'),
    JSON.stringify({ project, owner, url, frontend: 'nginx' }),
  );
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
      recordStack(dir, env, await fakeApp(t, requests));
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

async function listTests(t, browser, profile) {
  const { dir, env } = fakeDocker(t, 'success');
  recordStack(dir, env, 'http://127.0.0.1:41234');
  if (browser) env.E2E_BROWSER = browser;
  if (profile) env.E2E_PROFILE = profile;
  const { stdout } = await promisify(execFile)(playwright, ['test', '--list'], {
    cwd: join(root, 'e2e'),
    env,
    timeout: 15000,
  });
  return stdout.split('\n').filter((line) => line.includes(' › '));
}

test('the main suite runs in Chromium without the journeys of the matrix', async (t) => {
  const tests = await listTests(t);
  assert.ok(tests.some((line) => line.includes('[chromium]') && line.includes('@matrix')));
  assert.ok(tests.every((line) => /\[(setup|chromium|mobile)\]/.test(line)));
  assert.ok(tests.every((line) => !line.includes('@matrix-only')));
});

test('the stacks of the main suite run every journey once between them', async (t) => {
  const [all, ...launches] = await Promise.all([
    listTests(t),
    ...PROFILES.map((profile) => listTests(t, undefined, profile)),
  ]);
  const setup = all.filter((line) => line.includes('[setup]'));
  for (const [index, profile] of PROFILES.entries()) {
    const journeys = launches[index].filter((line) => !setup.includes(line));
    assert.equal(launches[index].length, journeys.length + setup.length);
    assert.ok(journeys.length && journeys.every((line) => line.includes(`[${profile}]`)));
    // Never behind an option: the back/forward cache is only checked there
    assert.equal(journeys.filter((line) => line.includes('bfcache.public.spec.ts')).length, 1);
  }
  assert.deepEqual([...new Set(launches.flat())].sort(), all.toSorted());
});

test('an unknown E2E_PROFILE, or one next to E2E_BROWSER, is refused', async (t) => {
  for (const [browser, profile, message] of [
    [undefined, 'tablet', /E2E_PROFILE must be one of chromium, mobile/],
    ['firefox', 'mobile', /Set E2E_BROWSER or E2E_PROFILE, not both/],
  ]) {
    await assert.rejects(listTests(t, browser, profile), (error) => {
      assert.match(error.stdout + error.stderr, message);
      return true;
    });
  }
});

for (const browser of ['chromium', 'firefox', 'webkit']) {
  test(`E2E_BROWSER=${browser} runs the matrix in that engine alone`, async (t) => {
    const [setup, ...journeys] = await listTests(t, browser);
    assert.match(setup, /\[setup\]/);
    assert.ok(journeys.every((line) => line.includes(`[${browser}-fr-375]`)));
    for (const file of ['login-logout', 'publish-menu', 'search.public', 'guest-french-phone']) {
      assert.ok(
        journeys.some((line) => line.includes(`${file}.spec.ts`)),
        file,
      );
    }
  });
}

test('an unknown E2E_BROWSER is refused instead of running another suite', async (t) => {
  await assert.rejects(listTests(t, 'safari'), (error) => {
    assert.match(error.stdout + error.stderr, /E2E_BROWSER must be one of chromium, firefox/);
    return true;
  });
});
