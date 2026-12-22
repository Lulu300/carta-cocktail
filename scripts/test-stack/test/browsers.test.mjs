import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { root } from '../stack.mjs';
import { fakeDocker } from './fixture.mjs';

const guides = [
  { file: 'scripts/test-stack/README.md', browser: 'chromium' },
  { file: 'docs/agents/frontend.md', browser: 'webkit' },
];

function documentedBlock(file) {
  const blocks = [...readFileSync(join(root, file), 'utf8').matchAll(/^```sh\n(.*?)^```$/gms)]
    .map(([, block]) => block)
    .filter((block) => block.includes('playwright install'));
  assert.equal(blocks.length, 1, `${file}: expected one block that installs a browser`);
  return blocks[0];
}

// Offline stand-ins for the parts of npm and Playwright the guides rely on: `npm ci` drops
// node_modules, an install collects the other revisions of its registry unless told not to,
// and a launch looks for the browser where the current environment points.
const registry = `
if [[ "\${PLAYWRIGHT_BROWSERS_PATH:-}" == 0 ]]; then
  registry="$COPY/e2e/node_modules/playwright-core/.local-browsers"
else
  registry="\${PLAYWRIGHT_BROWSERS_PATH:-$HOME/shared-cache}"
fi`;
const stubs = {
  npm: `[[ "$*" == ci ]]
rm -rf node_modules
mkdir node_modules`,
  npx: `[[ "$1 $2" == "playwright install" ]]
${registry}
if [[ "\${PLAYWRIGHT_SKIP_BROWSER_GC:-}" != 1 ]]; then rm -rf "$registry"/*; fi
mkdir -p "$registry/$3"`,
  node: `[[ "$1" == scripts/test-stack/run.mjs ]]
[[ "$2" == e2e ]] || exit 0
${registry}
test -d "$registry/\${E2E_BROWSER:-chromium}"
echo "$registry" >> "$COPY/launches"`,
};

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'carta.'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  for (const [name, body] of Object.entries(stubs)) {
    writeFileSync(join(bin, name), `#!/bin/bash\nset -eu\n${body}\n`, { mode: 0o755 });
  }
  // Another session's browser, in a cache the developer's shell already points at.
  const cache = join(dir, 'third-party-cache');
  mkdirSync(join(cache, 'chromium-other'), { recursive: true });
  writeFileSync(join(cache, 'chromium-other', 'marker'), 'other session');

  function copy(name) {
    const path = join(dir, name);
    mkdirSync(join(path, 'e2e'), { recursive: true });
    return path;
  }
  function run(path, script) {
    const result = spawnSync('/bin/bash', ['-euc', script], {
      cwd: path,
      encoding: 'utf8',
      timeout: 15_000,
      env: {
        PATH: `${bin}:/usr/bin:/bin`,
        HOME: dir,
        COPY: path,
        PLAYWRIGHT_BROWSERS_PATH: cache,
      },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  }
  const assertCacheIntact = () => {
    assert.deepEqual(readdirSync(cache), ['chromium-other']);
    assert.equal(readFileSync(join(cache, 'chromium-other', 'marker'), 'utf8'), 'other session');
    assert.equal(existsSync(join(dir, 'shared-cache')), false);
  };
  return { cache, copy, run, assertCacheIntact };
}

for (const { file, browser } of guides) {
  test(`${file} installs and launches the browser of each worktree`, (t) => {
    const { copy, run, assertCacheIntact } = sandbox(t);
    const script = documentedBlock(file);
    const copies = ['first', 'second'].map(copy);
    for (const path of copies) run(path, script);

    // Launch again after both installs: neither one removed the other's browser.
    const relaunch = script.replace(/^.*playwright install.*$/m, '');
    for (const path of copies) {
      run(path, relaunch);
      const local = join(path, 'e2e/node_modules/playwright-core/.local-browsers');
      assert.ok(existsSync(join(local, browser)));
      assert.deepEqual(readFileSync(join(path, 'launches'), 'utf8').trim().split('\n'), [
        local,
        local,
      ]);
    }
    assertCacheIntact();
  });
}

test('without the documented variables an install collects the third-party browser', (t) => {
  const { cache, copy, run } = sandbox(t);
  const script = documentedBlock(guides[0].file).replace(/^export PLAYWRIGHT_.*$/m, '');
  run(copy('unprotected'), script);
  assert.deepEqual(readdirSync(cache), ['chromium']);
});

test('the launcher hands the browser settings to Playwright', (t) => {
  const { dir, env } = fakeDocker(t, 'pass');
  writeFileSync(
    join(dir, 'npm'),
    '#!/bin/sh\necho "$PLAYWRIGHT_BROWSERS_PATH $PLAYWRIGHT_SKIP_BROWSER_GC" > "$TMPDIR/browsers"\n',
    { mode: 0o755 },
  );
  const result = spawnSync(process.execPath, ['scripts/test-stack/run.mjs', 'e2e'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 15_000,
    env: { ...env, PLAYWRIGHT_BROWSERS_PATH: '0', PLAYWRIGHT_SKIP_BROWSER_GC: '1' },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(dir, 'browsers'), 'utf8'), '0 1\n');
});
