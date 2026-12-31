import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  BROWSERS,
  PROFILES,
  PROFILE_GROUPS,
  composeFile,
  root,
} from '../../scripts/test-stack/stack.mjs';
import { fakeDocker } from '../../scripts/test-stack/test/fixture.mjs';

const playwright = join(root, 'e2e/node_modules/.bin/playwright');
const testDir = join(root, 'e2e/tests');
/** The files of chromium-menus. Any other desktop file runs in chromium-main, or -public by name. */
const MENU_FILES = [
  'admin-phone-width.spec.ts',
  'availability-warnings.spec.ts',
  'menu-conflict.spec.ts',
  'personal-bottle-menu.spec.ts',
  'public-layout.spec.ts',
  'publish-menu.spec.ts',
  'recipe-conflict.spec.ts',
];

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

async function runInlineSpec(t, name, source, { url = 'http://127.0.0.1:41234', extraEnv } = {}) {
  const { dir, env } = fakeDocker(t, 'success');
  recordStack(dir, env, url);
  Object.assign(env, extraEnv);
  symlinkSync(join(root, 'e2e/node_modules'), join(dir, 'node_modules'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
  writeFileSync(
    join(dir, 'admin.json'),
    JSON.stringify({ origins: [{ origin: url, localStorage: [{ name: 'token', value: 'tok' }] }] }),
  );
  writeFileSync(join(dir, `${name}.spec.ts`), source);
  const config = join(dir, `${name}.config.mjs`);
  writeFileSync(
    config,
    `export default ${JSON.stringify({ testDir: dir, use: { baseURL: url }, workers: 1 })};\n`,
  );
  await promisify(execFile)(playwright, ['test', '-c', config], {
    cwd: join(root, 'e2e'),
    env,
    timeout: 15000,
  });
}

const withoutProject = (line) => line.replace(/^\s*\[[^\]]+\]\s*›\s*/, '');

test('the main suite runs in Chromium without the journeys of the matrix', async (t) => {
  const tests = await listTests(t);
  assert.ok(tests.some((line) => line.includes('[chromium-main]') && line.includes('@matrix')));
  assert.ok(tests.some((line) => line.includes('[chromium-public]') && line.includes('@matrix')));
  assert.ok(
    tests.every((line) =>
      /\[(setup|chromium-main|chromium-menus|chromium-public|mobile)\]/.test(line),
    ),
  );
  assert.ok(tests.every((line) => !line.includes('@matrix-only')));
});

test('the stacks of the main suite run every journey once between them', async (t) => {
  assert.deepEqual(PROFILES, ['chromium-main', 'chromium-menus', 'chromium-public', 'mobile']);
  assert.deepEqual(PROFILE_GROUPS, {
    chromium: ['chromium-main', 'chromium-menus', 'chromium-public'],
  });
  const [all, desktopGroup, ...launches] = await Promise.all([
    listTests(t),
    listTests(t, undefined, 'chromium'),
    ...PROFILES.map((profile) => listTests(t, undefined, profile)),
  ]);
  const setup = all.filter((line) => line.includes('[setup]'));
  const byProfile = new Map();
  for (const [index, profile] of PROFILES.entries()) {
    const journeys = launches[index].filter((line) => !setup.includes(line));
    assert.equal(launches[index].length, journeys.length + setup.length);
    assert.ok(journeys.length && journeys.every((line) => line.includes(`[${profile}]`)));
    byProfile.set(profile, journeys);
  }
  const desktopMain = byProfile.get('chromium-main');
  const desktopMenus = byProfile.get('chromium-menus');
  const desktopPublic = byProfile.get('chromium-public');
  const mobile = byProfile.get('mobile');
  // Every *.spec.ts file on disk (outside @matrix-only) is covered by its desktop project
  const diskSpecs = readdirSync(testDir)
    .filter((name) => name.endsWith('.spec.ts') && name !== 'guest-french-phone.spec.ts')
    .sort();
  const mainFiles = diskSpecs.filter(
    (name) => !name.endsWith('.public.spec.ts') && !MENU_FILES.includes(name),
  );
  const publicFiles = diskSpecs.filter((name) => name.endsWith('.public.spec.ts'));
  for (const file of mainFiles) {
    assert.ok(
      desktopMain.some((line) => line.includes(file)),
      `missing ${file} in chromium-main`,
    );
  }
  // A file that is renamed or gone would leave the list without a word
  for (const file of MENU_FILES) {
    assert.ok(
      desktopMenus.some((line) => line.includes(` ${file}:`)),
      `missing ${file} in chromium-menus`,
    );
  }
  assert.ok(desktopMenus.every((line) => MENU_FILES.some((file) => line.includes(` ${file}:`))));
  for (const file of publicFiles) {
    assert.ok(
      desktopPublic.some((line) => line.includes(file)),
      `missing ${file} in chromium-public`,
    );
  }
  assert.ok(desktopMain.every((line) => !line.includes('.public.spec.ts')));
  assert.ok(desktopPublic.every((line) => line.includes('.public.spec.ts')));
  // E2E_PROFILE=chromium covers the exact union of the desktop profiles
  const desktop = [...desktopMain, ...desktopMenus, ...desktopPublic];
  assert.deepEqual(desktopGroup.toSorted(), [...setup, ...desktop].sort());
  // Desktop public and Pixel 7 cover the exact same *.public.spec.ts journeys, bfcache included
  assert.deepEqual(desktopPublic.map(withoutProject), mobile.map(withoutProject));
  assert.equal(desktopMain.filter((line) => line.includes('bfcache.public.spec.ts')).length, 0);
  // Never behind an option: the back/forward cache runs on desktop and mobile
  assert.equal(desktopPublic.filter((line) => line.includes('bfcache.public.spec.ts')).length, 1);
  assert.equal(mobile.filter((line) => line.includes('bfcache.public.spec.ts')).length, 1);
  const bfcacheSource = readFileSync(join(testDir, 'bfcache.public.spec.ts'), 'utf8');
  assert.match(bfcacheSource, /channel:\s*'chromium'/);
  assert.match(bfcacheSource, /--disable-back-forward-cache/);
  // No desktop journey runs in two of the desktop profiles
  assert.equal(new Set(desktop.map(withoutProject)).size, desktop.length);
  assert.equal(setup.length + desktop.length + mobile.length, all.length);
  assert.deepEqual([...new Set(launches.flat())].sort(), all.toSorted());
});

test('desktop, mobile and matrix profiles keep their devices and setup dependencies', async (t) => {
  const configPath = JSON.stringify(join(root, 'e2e/playwright.config.ts'));
  await runInlineSpec(
    t,
    'config-check',
    `import { devices, expect, test } from '@playwright/test';
import config from ${configPath};

test('main projects keep devices and dependencies', () => {
  const projects = config.projects ?? [];
  expect(projects.map((p) => p.name)).toEqual([
    'setup',
    'chromium-main',
    'chromium-menus',
    'chromium-public',
    'mobile',
  ]);
  const byName = new Map(projects.map((p) => [p.name, p]));
  for (const name of ['chromium-main', 'chromium-menus', 'chromium-public', 'mobile']) {
    expect(byName.get(name)?.dependencies).toEqual(['setup']);
  }
  expect(byName.get('chromium-main')?.use).toEqual(devices['Desktop Chrome']);
  expect(byName.get('chromium-menus')?.use).toEqual(devices['Desktop Chrome']);
  expect(byName.get('chromium-public')?.use).toEqual(devices['Desktop Chrome']);
  expect(byName.get('mobile')?.use).toEqual(devices['Pixel 7']);
});
`,
  );
  const expectedDevices = {
    chromium: 'Desktop Chrome',
    firefox: 'Desktop Firefox',
    webkit: 'Desktop Safari',
  };
  for (const browser of BROWSERS) {
    await runInlineSpec(
      t,
      `matrix-${browser}`,
      `import { devices, expect, test } from '@playwright/test';
import config from ${configPath};

test('matrix ${browser} keeps device, locale, viewport and setup dependency', () => {
  const projects = config.projects ?? [];
  expect(projects.map((p) => p.name)).toEqual(['setup', '${browser}-fr-375']);
  const matrix = projects[1];
  expect(matrix?.dependencies).toEqual(['setup']);
  expect(matrix?.use).toEqual({
    ...devices[${JSON.stringify(expectedDevices[browser])}],
    viewport: { width: 375, height: 812 },
    locale: 'fr-FR',
  });
});
`,
      { extraEnv: { E2E_BROWSER: browser } },
    );
  }
});

test('an unknown E2E_PROFILE, inherited object key, or combination with E2E_BROWSER is refused', async (t) => {
  const invalidProfile =
    /E2E_PROFILE must be one of chromium, chromium-main, chromium-menus, chromium-public, mobile/;
  for (const [browser, profile, message] of [
    [undefined, 'tablet', invalidProfile],
    [undefined, 'toString', invalidProfile],
    [undefined, 'constructor', invalidProfile],
    [undefined, '__proto__', invalidProfile],
    ['firefox', 'mobile', /Set E2E_BROWSER or E2E_PROFILE, not both/],
    ['firefox', 'chromium', /Set E2E_BROWSER or E2E_PROFILE, not both/],
  ]) {
    await assert.rejects(listTests(t, browser, profile), (error) => {
      assert.match(error.stdout + error.stderr, message);
      assert.doesNotMatch(error.stdout + error.stderr, /TypeError/);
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

test('an unknown or inherited E2E_BROWSER is refused instead of running another suite', async (t) => {
  for (const browser of ['safari', 'toString', 'constructor']) {
    await assert.rejects(listTests(t, browser), (error) => {
      assert.match(error.stdout + error.stderr, /E2E_BROWSER must be one of chromium, firefox/);
      assert.doesNotMatch(error.stdout + error.stderr, /TypeError/);
      return true;
    });
  }
});

test('AdminApi batches identical bottles, skips unused sections and isolates instances', async (t) => {
  const calls = [];
  let nextId = 1;
  const app = createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
      calls.push({ method: request.method, url: request.url, body });
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/units') {
        response.writeHead(200).end(JSON.stringify([{ id: 1, abbreviation: 'cl' }]));
        return;
      }
      if (request.method === 'POST' && request.url === '/api/bottles' && body?.quantity > 1) {
        const count = body.name === 'short-reply' ? body.quantity - 1 : body.quantity;
        const created = Array.from({ length: count }, () => ({ id: nextId++ }));
        response.writeHead(201).end(JSON.stringify(created));
        return;
      }
      const id = nextId++;
      const answer = { id, compositionVersion: `v${id}`, composition: { version: `v${id}` } };
      response.writeHead(request.method === 'POST' ? 201 : 200).end(JSON.stringify(answer));
    });
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());

  const url = `http://127.0.0.1:${app.address().port}`;
  const apiPath = JSON.stringify(join(root, 'e2e/support/api.ts'));
  await runInlineSpec(
    t,
    'api-helper',
    `import { expect, test } from '@playwright/test';
import { AdminApi } from ${apiPath};

test('AdminApi helpers', async ({ request }) => {
  const first = new AdminApi(request);
  const second = new AdminApi(request);

  const bottles = await first.createBottles('Maison', 7, 2);
  expect(bottles).toHaveLength(2);
  expect(bottles[0]!.id).not.toBe(bottles[1]!.id);
  await expect(first.createBottles('Maison', 7, 1)).rejects.toThrow(/quantity >= 2/);
  await expect(first.createBottles('short-reply', 7, 2)).rejects.toThrow();

  const cocktail = await first.createCocktail('Spritz', 'cl');
  await first.createPublicMenu('Empty', []);
  await first.createPublicMenu('No Sections', [cocktail.id]);
  await first.createPublicMenu('With Section', [cocktail.id], 'Classics');
  await second.createCocktail('Negroni', 'cl');
});
`,
    { url },
  );

  const bottleCalls = calls.filter(
    ({ method, url: path }) => method === 'POST' && path === '/api/bottles',
  );
  assert.equal(bottleCalls.length, 2);
  assert.deepEqual(bottleCalls[0].body, {
    name: 'Maison',
    categoryId: 7,
    capacityMl: 700,
    remainingPercent: 100,
    quantity: 2,
  });
  const sectionCalls = calls.filter(({ url: path }) => path.startsWith('/api/menu-sections/'));
  assert.equal(sectionCalls.length, 1);
  assert.deepEqual(sectionCalls[0].body, { name: 'Classics' });
  // The list is sent with the version of the new menu, or of its last section, unless empty
  const versions = calls
    .filter(({ method, url: path }) => method === 'PUT' && path.startsWith('/api/menus/'))
    .map(({ body }) => body.compositionVersion);
  assert.equal(versions.length, 2);
  for (const version of versions) assert.match(version, /^v\d+$/);
  assert.equal(calls.filter(({ url: path }) => path === '/api/units').length, 1);
  // Two AdminApi instances create two distinct free ingredients (no cross-test entity sharing)
  assert.equal(
    calls.filter(({ method, url: path }) => method === 'POST' && path === '/api/ingredients')
      .length,
    2,
  );
});
