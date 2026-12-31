// Offline checks of the browsers kept by verify. workflow.test.mjs imports this file.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import os, { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual, promisify } from 'node:util';
import { planChecks } from './checks.mjs';
import { componentsOf, double, pinned } from './playwright.fixture.mjs';
import { isolateBrowsers, verifiedBrowsers } from './playwright.mjs';

const steps = [
  ['e2e', 'npm', 'ci'],
  ['e2e', 'npx', 'playwright', 'install', 'chromium'],
  ['.', 'node', 'scripts/test-stack/run.mjs', 'e2e'],
].map(([cwd, ...argv]) => ({ cwd, argv }));
const actions = ['ci', 'install', 'launch'];

test('the plan still holds the commands that verify checks', () => {
  const { commands } = planChecks({ files: ['e2e/playwright.config.ts'] }, false);
  const positions = steps.map(({ cwd, argv }) =>
    commands.findIndex((other) => other.cwd === cwd && isDeepStrictEqual(other.argv, argv)),
  );
  assert.ok(positions[0] >= 0 && positions[1] === positions[0] + 1 && positions[2] > positions[1]);
});

function sandbox(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'carta.')));
  const foreign = join(dir, 'foreign');
  mkdirSync(foreign);
  writeFileSync(join(foreign, 'witness'), 'other session', { mode: 0o755 });
  t.after(() => {
    assert.deepEqual(readdirSync(foreign), ['witness']);
    assert.equal(readFileSync(join(foreign, 'witness'), 'utf8'), 'other session');
    rmSync(dir, { recursive: true });
  });
  return { dir, foreign };
}

function checkout(dir, name = 'first copy') {
  const root = join(dir, name);
  const home = join(root, 'e2e/.playwright-browsers');
  mkdirSync(join(root, 'e2e'), { recursive: true });
  const pin = (lock) => writeFileSync(join(root, 'e2e/pinned.json'), JSON.stringify(lock));
  pin(pinned);

  /** The three commands of verify that involve browsers. Returns what the double recorded. */
  async function pass({ from = root, host, failure = '', before = {} } = {}) {
    const calls = join(dir, 'calls');
    writeFileSync(calls, '');
    const env = { ...process.env, BROWSER_CALLS: calls, INSTALL_FAILURE: failure };
    isolateBrowsers(env);
    let error;
    const logs = [];
    try {
      const browsers = verifiedBrowsers(from, { host, log: (line) => logs.push(line) });
      for (const [index, command] of steps.entries()) {
        before[actions[index]]?.(env.PLAYWRIGHT_BROWSERS_PATH);
        const finish = browsers.prepare(command, env);
        await promisify(execFile)(process.execPath, [double, actions[index]], {
          cwd: join(from, command.cwd),
          env,
        });
        finish?.();
      }
    } catch (caught) {
      error = caught;
    }
    const records = readFileSync(calls, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
    const of = (kind) => records.filter(([name]) => name === kind).map(([, ...rest]) => rest);
    return {
      error,
      logs: logs.join('\n'),
      registry: of('install')[0]?.[0],
      transfers: of('transfer').flat(),
      launched: of('launch').map(([, revision]) => revision),
      files: of('launch').map(([file]) => file),
    };
  }
  async function passes(options) {
    const result = await pass(options);
    assert.ifError(result.error);
    assert.equal(dirname(result.registry), home);
    assert.ok(result.files.every((file) => file.startsWith(`${result.registry}/`)));
    return result;
  }
  return { root, home, pin, pass, passes };
}

const all = componentsOf(pinned);

test('an intact installation survives npm ci without a second transfer', async (t) => {
  const { dir } = sandbox(t);
  const { root, home, passes } = checkout(dir);
  const first = await passes();
  assert.deepEqual(first.transfers, all);
  assert.deepEqual(first.launched, all);
  // A leftover lock is Playwright's to judge, and says nothing about the browsers
  mkdirSync(join(first.registry, '__dirlock'));
  const alias = join(dir, 'alias');
  symlinkSync(root, alias);
  for (const from of [root, alias]) {
    const next = await passes({ from });
    assert.deepEqual(next.transfers, []);
    assert.deepEqual(next.launched, all);
    assert.equal(next.registry, first.registry);
  }
  assert.equal(readdirSync(home).length, 2);
});

test('two copies never share a directory, even when one is brought from the other', async (t) => {
  const { dir } = sandbox(t);
  const first = checkout(dir);
  const second = checkout(dir, 'second copy');
  const { registry } = await first.passes();
  cpSync(first.home, second.home, { recursive: true, verbatimSymlinks: true });
  chmodSync(second.home, 0o700);
  const other = await second.passes();
  assert.deepEqual(other.transfers, all);
  assert.notEqual(other.registry, registry);
  assert.deepEqual((await first.passes()).transfers, []);
});

test('a new revision, version or platform never launches the previous browsers', async (t) => {
  const { dir } = sandbox(t);
  const { pin, pass, passes } = checkout(dir);
  const { registry } = await passes();
  const [chromium, ...others] = pinned.browsers;
  const next = { ...pinned, browsers: [{ ...chromium, revision: '1256' }, ...others] };
  pin(next);
  assert.ok((await pass({ failure: 'download' })).error);
  assert.deepEqual((await pass({ failure: 'download' })).launched, []);
  assert.deepEqual((await passes()).launched, componentsOf(next));
  pin({ ...pinned, version: '1.66.0' });
  assert.deepEqual((await passes()).transfers, all);

  pin(pinned);
  for (const changed of [
    { platform: () => 'freebsd' },
    { arch: () => 'other' },
    { release: () => '0' },
    { cpus: () => [{ model: 'other' }] },
  ]) {
    const { transfers, registry: other } = await passes({ host: { ...os, ...changed } });
    assert.deepEqual(transfers, all);
    assert.notEqual(other, registry);
  }
  // Back to the first version: its directory is checked again, then reused
  const back = await passes();
  assert.equal(back.registry, registry);
  assert.deepEqual(back.transfers, []);
});

const link = (target, path) => {
  unlinkSync(path);
  symlinkSync(target, path);
};
const damages = [
  [
    'a missing component',
    /content differs/,
    (dir) => rmSync(join(dir, all[1]), { recursive: true }),
  ],
  [
    'a missing file behind its marker',
    /content differs/,
    (dir) => unlinkSync(join(dir, all[0], 'run')),
  ],
  [
    'a missing marker',
    /incomplete/,
    (dir) => unlinkSync(join(dir, all[0], 'INSTALLATION_COMPLETE')),
  ],
  [
    'a changed file of the same size',
    /content differs/,
    (dir) => writeFileSync(join(dir, all[0], 'Versions/159/library'), 'LIBRARY'),
  ],
  [
    'a lost execution right',
    /content differs/,
    (dir) => chmodSync(join(dir, all[0], 'run'), 0o644),
  ],
  ['an added file', /content differs/, (dir) => writeFileSync(join(dir, all[0], 'added'), '')],
  ['a missing receipt', /Installing/, (dir) => unlinkSync(`${dir}.json`)],
  ['a truncated receipt', /content differs/, (dir) => writeFileSync(`${dir}.json`, '{')],
  [
    'a receipt linked elsewhere',
    /not a private file/,
    (dir, foreign) => link(join(foreign, 'witness'), `${dir}.json`),
  ],
  [
    'a file linked elsewhere',
    /links outside/,
    (dir, foreign) => link(join(foreign, 'witness'), join(dir, all[0], 'run')),
  ],
  [
    'a relative link to another component',
    /links outside/,
    (dir) => link(`../${all[1]}/library`, join(dir, all[0], 'library')),
  ],
  // Where `..` leads after a link depends on that link, not on the written path
  [
    'a link that climbs after following another',
    /links outside/,
    (dir) => link('Versions/Current/../Current/library', join(dir, all[0], 'library')),
  ],
  [
    'a hard link to a foreign file',
    /shared through a hard link/,
    (dir, foreign) => {
      unlinkSync(join(dir, all[0], 'run'));
      linkSync(join(foreign, 'witness'), join(dir, all[0], 'run'));
    },
  ],
  [
    'a redirected component',
    /links outside/,
    (dir, foreign) => {
      rmSync(join(dir, all[0]), { recursive: true });
      symlinkSync(foreign, join(dir, all[0]));
    },
  ],
  [
    'redirected metadata',
    /unexpected type/,
    (dir, foreign) => {
      rmSync(join(dir, '.links'), { recursive: true });
      symlinkSync(foreign, join(dir, '.links'));
    },
  ],
  // The installer would write through this one
  [
    'metadata hard linked to a foreign file',
    /shared through a hard link/,
    (dir, foreign) => {
      unlinkSync(join(dir, '.links/package'));
      linkSync(join(foreign, 'witness'), join(dir, '.links/package'));
    },
  ],
  [
    'a redirected directory',
    /not a directory/,
    (dir, foreign) => {
      renameSync(dir, `${dir}.moved`);
      symlinkSync(foreign, dir);
    },
  ],
];
test('a doubtful installation is left in place and replaced', { concurrency: 4 }, async (t) => {
  const cases = damages.map(([name, reason, damage]) =>
    t.test(name, async (t) => {
      const { dir, foreign } = sandbox(t);
      const { passes } = checkout(dir);
      const { registry } = await passes();
      damage(registry, foreign);
      const next = await passes();
      assert.match(next.logs, reason);
      assert.deepEqual(next.transfers, all);
      assert.notEqual(next.registry, registry);
      // Nothing is removed, and the new copy is the one that later runs share
      assert.ok(existsSync(registry));
      const last = await passes();
      assert.equal(last.registry, next.registry);
      assert.deepEqual(last.transfers, []);
    }),
  );
  await Promise.all(cases);
});

for (const [failure, message] of [
  ['download', /Command failed/],
  ['partial', /Command failed/],
  ['late', /Command failed/],
  ['silent', /no browser is installed/],
  ['unusable', /is incomplete/],
]) {
  test(`an installation with a ${failure} failure is neither launched nor reused`, async (t) => {
    const { dir } = sandbox(t);
    const { home, pass, passes } = checkout(dir);
    const failed = await pass({ failure });
    assert.match(failed.error.message, message);
    assert.deepEqual(failed.launched, []);
    assert.ok(readdirSync(home).every((name) => !name.endsWith('.json')));
    const next = await passes();
    assert.notEqual(next.registry, failed.registry);
    assert.deepEqual(next.transfers, all);
  });
}

for (const path of ['e2e', 'e2e/node_modules', 'e2e/.playwright-browsers']) {
  test(`a redirected ${path} is refused before npm ci`, async (t) => {
    const { dir, foreign } = sandbox(t);
    const { root, pass } = checkout(dir);
    rmSync(join(root, path), { recursive: true, force: true });
    symlinkSync(foreign, join(root, path));
    const { error, registry } = await pass();
    assert.match(error.message, /is not a directory of this worktree/);
    assert.equal(registry, undefined);
  });
}

test('a redirection that appears while Smoke runs is refused before npm ci', async (t) => {
  const { dir, foreign } = sandbox(t);
  const { root, pass } = checkout(dir);
  const ci = () => symlinkSync(foreign, join(root, 'e2e/node_modules'));
  const { error, registry } = await pass({ before: { ci } });
  assert.match(error.message, /is not a directory of this worktree/);
  assert.equal(registry, undefined);
});

test('a directory that other users can write to is refused', async (t) => {
  const { home, pass } = checkout(sandbox(t).dir);
  mkdirSync(home);
  chmodSync(home, 0o777);
  assert.match((await pass()).error.message, /writable by other users/);
});

test('browsers changed after their check are not launched', async (t) => {
  const { pass, passes } = checkout(sandbox(t).dir);
  const launch = (dir) => writeFileSync(join(dir, all[0], 'run'), 'changed');
  for (const setUp of [() => {}, passes]) {
    await setUp();
    const { error, launched } = await pass({ before: { launch } });
    assert.match(error.message, /changed since/);
    assert.deepEqual(launched, []);
  }
});

test('no inherited setting picks another directory, mirror or platform', () => {
  const env = {
    PLAYWRIGHT_BROWSERS_PATH: '/shared',
    npm_config_playwright_browsers_path: '/shared',
    npm_package_config_playwright_browsers_path: '/shared',
    PLAYWRIGHT_DOWNLOAD_HOST: 'http://mirror',
    PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST: 'http://mirror',
    PLAYWRIGHT_HOST_PLATFORM_OVERRIDE: 'other',
    PLAYWRIGHT_SKIP_BROWSER_GC: '0',
    PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT: '60000',
    PATH: '/bin',
  };
  isolateBrowsers(env);
  assert.deepEqual(env, {
    PLAYWRIGHT_BROWSERS_PATH: '0',
    PLAYWRIGHT_SKIP_BROWSER_GC: '1',
    PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT: '60000',
    PATH: '/bin',
  });
});
