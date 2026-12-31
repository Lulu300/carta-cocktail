import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { root } from '../stack.mjs';
import { fakeDocker } from './fixture.mjs';
import { quotaLog } from './quotaLog.mjs';

const guides = [
  { file: 'scripts/test-stack/README.md', browser: 'chromium', installed: false },
  // This guide announces `npm ci` as a prerequisite of its block.
  { file: 'docs/agents/frontend.md', browser: 'webkit', installed: true },
];

function documentedBlock(file) {
  const blocks = [...readFileSync(join(root, file), 'utf8').matchAll(/^```sh\n(.*?)^```$/gms)]
    .map(([, block]) => block)
    .filter((block) => block.includes('playwright install'));
  assert.equal(blocks.length, 1, `${file}: expected one block that installs a browser`);
  return blocks[0];
}

// Offline stand-ins for the parts of npm and Playwright the guides rely on. They never delete
// anything (npm moves the previous node_modules away) and only write inside the sandbox. Each
// broken rule is recorded and ends the stub: an explicit exit, since Bash 3.2 (macOS) ignores a
// failed `[[ ]]` under `set -e`.
const prelude = `
fail() { echo "$1" | tee -a "$SANDBOX/violations" >&2; exit 9; }
local_registry="$COPY/e2e/node_modules/playwright-core/.local-browsers"
check_registry() {
  if [[ "\${PLAYWRIGHT_BROWSERS_PATH:-}" == 0 ]]; then
    registry="$local_registry"
  else
    registry="\${PLAYWRIGHT_BROWSERS_PATH:-}"
    [[ "$registry" == "$CACHE" ]] || fail "unexpected browser path: $registry"
  fi
}`;
const stubs = {
  npm: `[[ "$*" == ci ]] || fail "unexpected npm $*"
[[ "$PWD" == "$COPY/e2e" ]] || fail "npm ran outside e2e"
[[ ! -d node_modules ]] || mv node_modules "$SANDBOX/replaced-$$"
mkdir node_modules`,
  npx: `[[ $# == 3 && "$1 $2" == "playwright install" ]] || fail "unexpected npx $*"
[[ "$3" == chromium || "$3" == webkit ]] || fail "unexpected browser $3"
[[ "$PWD" == "$COPY/e2e" ]] || fail "npx ran outside e2e"
[[ -d node_modules ]] || fail "npx ran without node_modules"
check_registry
if [[ "\${PLAYWRIGHT_SKIP_BROWSER_GC:-}" != 1 ]]; then
  # What a real collection would hit, marked rather than removed.
  mkdir -p "$registry"
  touch "$registry/collected"
  fail "install would collect unused browsers"
fi
mkdir -p "$registry"
touch "$registry/$3"
[[ "$registry" == "$local_registry" ]] || fail "install left the worktree"`,
  node: `[[ $# == 2 && "$1" == scripts/test-stack/run.mjs ]] || fail "unexpected node $*"
[[ "$PWD" == "$COPY" ]] || fail "launcher ran outside the worktree root"
[[ "$2" == e2e ]] || exit 0
check_registry
[[ "$registry" == "$local_registry" ]] || fail "launch left the worktree"
[[ "\${PLAYWRIGHT_SKIP_BROWSER_GC:-}" == 1 ]] || fail "launch may collect unused browsers"
[[ -f "$registry/\${E2E_BROWSER:-chromium}" ]] || fail "browser missing"
echo "$registry" >> "$COPY/launches"`,
};

function sandbox(t) {
  // Physical path: the stubs compare it with $PWD, and macOS symlinks its temporary root.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'carta.')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  for (const [name, body] of Object.entries(stubs)) {
    writeFileSync(join(bin, name), `#!/bin/bash\nset -eu${prelude}\n${body}\n`, { mode: 0o755 });
  }
  // Another session's browser, in a cache the developer's shell already points at.
  const cache = join(dir, 'third-party-cache');
  mkdirSync(cache);
  writeFileSync(join(cache, 'chromium-other'), 'other session');
  const violations = join(dir, 'violations');

  function copy(name, { installed = false } = {}) {
    const path = join(dir, name);
    mkdirSync(join(path, 'e2e', installed ? 'node_modules' : ''), { recursive: true });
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
        SANDBOX: dir,
        COPY: path,
        CACHE: cache,
        PLAYWRIGHT_BROWSERS_PATH: cache,
      },
    });
    assert.ifError(result.error);
    const broken = existsSync(violations) ? readFileSync(violations, 'utf8') : '';
    return { ...result, broken };
  }
  return { cache, copy, run };
}

for (const { file, browser, installed } of guides) {
  test(`${file} installs and launches the browser of each worktree`, (t) => {
    const { cache, copy, run } = sandbox(t);
    const script = documentedBlock(file);
    const copies = ['first', 'second'].map((name) => copy(name, { installed }));
    const passes = (path, commands) => {
      const { status, stderr, broken } = run(path, commands);
      assert.equal(broken, '');
      assert.equal(status, 0, stderr);
    };
    for (const path of copies) passes(path, script);

    // Launch again after both installs: neither one touched the other's browser.
    const relaunch = script.replace(/^.*playwright install.*$/m, '');
    for (const path of copies) {
      passes(path, relaunch);
      const local = join(path, 'e2e/node_modules/playwright-core/.local-browsers');
      assert.deepEqual(readdirSync(local), [browser]);
      assert.deepEqual(readFileSync(join(path, 'launches'), 'utf8').trim().split('\n'), [
        local,
        local,
      ]);
    }
    assert.deepEqual(readdirSync(cache), ['chromium-other']);
    assert.equal(readFileSync(join(cache, 'chromium-other'), 'utf8'), 'other session');
  });
}

for (const { file, browser } of guides) {
  test(`${file} works after verify replaced the dependencies`, (t) => {
    const { cache, copy, run } = sandbox(t);
    const script = documentedBlock(file);
    for (const path of ['first', 'second'].map((name) => copy(name, { installed: true }))) {
      assert.equal(run(path, script).status, 0);
      // What verify leaves: its own browsers, and an e2e/node_modules renewed without any
      const own = join(path, 'e2e/.playwright-browsers');
      mkdirSync(own);
      writeFileSync(join(own, 'witness'), 'verify');
      assert.equal(run(path, 'cd e2e && npm ci').status, 0);

      const relaunch = script.replace(/^.*playwright install.*$/m, '');
      assert.match(run(path, relaunch).broken, /browser missing/);
      rmSync(join(path, '../violations'));
      const { status, stderr, broken } = run(path, script);
      assert.equal(broken, '');
      assert.equal(status, 0, stderr);
      const local = join(path, 'e2e/node_modules/playwright-core/.local-browsers');
      assert.deepEqual(readdirSync(local), [browser]);
      assert.deepEqual(readdirSync(own), ['witness']);
    }
    assert.deepEqual(readdirSync(cache), ['chromium-other']);
  });
}

const regressions = [
  { name: 'no variables', remove: /^export .*$/m, expected: /would collect/, cache: 'collected' },
  { name: 'no GC guard', remove: 'PLAYWRIGHT_SKIP_BROWSER_GC=1', expected: /would collect/ },
  {
    name: 'no local path',
    remove: 'PLAYWRIGHT_BROWSERS_PATH=0',
    expected: /install left the worktree/,
    cache: 'chromium',
  },
  { name: 'no cd', remove: 'cd e2e && ', expected: /outside e2e/ },
  { name: 'no npm ci', remove: 'npm ci && ', expected: /without node_modules/ },
];

for (const { name, remove, expected, cache: added } of regressions) {
  test(`the documented flow check catches a regression: ${name}`, (t) => {
    const { cache, copy, run } = sandbox(t);
    const script = documentedBlock(guides[0].file);
    const broken = script.replace(remove, '');
    assert.notEqual(broken, script);
    assert.match(run(copy('regressed'), broken).broken, expected);
    assert.deepEqual(
      readdirSync(cache).sort(),
      ['chromium-other', ...(added ? [added] : [])].sort(),
    );
  });
}

// 0 for a manual launch, an absolute path from verify
for (const path of ['0', '/a worktree/e2e/.playwright-browsers/key']) {
  test(`the launcher hands the browser settings to Playwright: ${path}`, (t) => {
    const { dir, env } = fakeDocker(t, 'pass');
    writeFileSync(join(dir, 'quota'), quotaLog([{ hit: 1 }]));
    writeFileSync(
      join(dir, 'npm'),
      '#!/bin/sh\necho "$PLAYWRIGHT_BROWSERS_PATH $PLAYWRIGHT_SKIP_BROWSER_GC" > "$TMPDIR/browsers"\necho "[]" > "$CARTA_TEST_DIR/journeys.json"\n',
      { mode: 0o755 },
    );
    const result = spawnSync(process.execPath, ['scripts/test-stack/run.mjs', 'e2e'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 15_000,
      env: {
        ...env,
        E2E_PROFILE: 'mobile',
        PLAYWRIGHT_BROWSERS_PATH: path,
        PLAYWRIGHT_SKIP_BROWSER_GC: '1',
      },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(dir, 'browsers'), 'utf8'), `${path} 1\n`);
    const [project] = /carta-e2e-[a-f0-9]{16}/.exec(result.stdout);
    const results = join(root, 'e2e/test-results', project);
    t.after(() => rmSync(results, { recursive: true, force: true }));
  });
}
