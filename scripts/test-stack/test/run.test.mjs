import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { root } from '../stack.mjs';

// Stand in for the test process. Exercise Playwright's real entry guard, then
// simulate a failed or interrupted probe with the backend still paused.
const client = `#!/usr/bin/env bash
set -eu
cp "$CARTA_TEST_DIR/stack.json" "$TMPDIR/record"
if [[ "$SCENARIO" == wrong-url ]]; then export BASE_URL=http://localhost; fi
node scripts/test-stack/stack.mjs e2e
echo verified >> "$TMPDIR/calls"
case "$SCENARIO" in
  fail|interrupt|group-*)
    docker compose -p "$COMPOSE_PROJECT_NAME" pause carta-cocktail-backend
    if [[ "$SCENARIO" != interrupt ]]; then exit 31; fi
    kill -INT "$PPID"
    kill -TERM "$PPID"
    exec sleep 5 ;;
esac`;

function fixture(t, scenario) {
  const dir = mkdtempSync(join(tmpdir(), 'carta.'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'docker'), readFileSync(join(import.meta.dirname, 'docker.sh')), {
    mode: 0o755,
  });
  writeFileSync(join(dir, 'npm'), client, { mode: 0o755 });
  writeFileSync(join(dir, 'calls'), '');
  function run(args = [process.execPath, 'scripts/test-stack/run.mjs', 'e2e'], extra = {}) {
    const result = spawnSync(args[0], args.slice(1), {
      cwd: root,
      encoding: 'utf8',
      timeout: 15_000,
      detached: true,
      env: {
        NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE,
        PATH: `${dir}:${process.env.PATH}`,
        TMPDIR: dir,
        RUNNER_TEMP: dir,
        GITHUB_ACTIONS: 'true',
        SCENARIO: scenario,
        ...extra,
      },
    });
    assert.ifError(result.error);
    const calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').filter(Boolean);
    const compose = calls.filter((line) => line.startsWith('compose '));
    for (const command of compose) assert.match(command, /^compose -p carta-e2e-[a-f0-9]{16} /);
    const steps = compose.map((line) => line.split(' ')[3]);
    const dirs = readdirSync(dir).filter((name) => name.startsWith('carta.'));
    return { ...result, calls, steps, dirs };
  }
  return { dir, run };
}

test('direct smoke, uid and Playwright entry points require a session before any Docker call', (t) => {
  const { run } = fixture(t, 'direct');
  for (const args of [
    ['./scripts/smoke/smoke.sh'],
    ['./scripts/smoke/custom-uid.sh'],
    [process.execPath, 'scripts/test-stack/stack.mjs', 'e2e'],
  ]) {
    const { status, stderr, calls } = run(args, {
      ADMIN_PASSWORD: 'local',
      BASE_URL: 'http://localhost',
    });
    assert.equal(status, 1);
    assert.match(stderr, /Use node scripts\/test-stack\/run.mjs/);
    assert.deepEqual(calls, []);
  }
});

test('never accept a caller-supplied project or URL', (t) => {
  const { run } = fixture(t, 'direct');
  for (const extra of [{ COMPOSE_PROJECT_NAME: 'carta-local' }, { BASE_URL: 'http://localhost' }]) {
    const { status, calls } = run(undefined, extra);
    assert.equal(status, 1);
    assert.deepEqual(calls, []);
  }
});

test('a remote daemon cannot identify a service on this host', (t) => {
  const { run } = fixture(t, 'remote');
  const { status, stderr, steps } = run();
  assert.equal(status, 1);
  assert.match(stderr, /local Docker daemon/);
  assert.deepEqual(steps, []);
});

for (const scenario of ['occupied', 'unavailable']) {
  test(`an ${scenario} project aborts before up and never arms down`, (t) => {
    const { run } = fixture(t, scenario);
    const { status, steps, dirs, calls } = run();
    assert.equal(status, 1);
    assert.ok(calls.some((call) => call.startsWith('volume ls ')));
    assert.deepEqual(steps, []);
    assert.deepEqual(dirs, []);
  });
}

test('a session records only its own resources and drops them once', (t) => {
  const { dir, run } = fixture(t, 'success');
  const { status, stderr, steps, calls, dirs } = run();
  assert.equal(status, 0, stderr);
  const stack = JSON.parse(readFileSync(join(dir, 'record'), 'utf8'));
  assert.equal(stack.url, 'http://127.0.0.1:41234');
  assert.equal(stack.resources.length, 6);
  assert.ok(stack.resources.every(({ name }) => name.startsWith(stack.project)));
  assert.ok(calls.includes('verified'));
  assert.deepEqual(steps, ['up', 'port', 'port', 'down']);
  assert.ok(calls.includes(`compose -p ${stack.project} down -v --remove-orphans --rmi local`));
  assert.deepEqual(dirs, []);
});

for (const scenario of ['wrong-url', 'wrong-port', 'wrong-db', 'partial', 'replaced']) {
  test(`${scenario} prevents test writes and removes only the newly launched stack`, (t) => {
    const { dir, run } = fixture(t, scenario);
    const { status, steps, calls, dirs } = run();
    assert.equal(status, 1);
    assert.ok(!calls.includes('verified'));
    assert.equal(existsSync(join(dir, 'record')), ['wrong-url', 'replaced'].includes(scenario));
    assert.deepEqual(
      steps.filter((step) => step !== 'port'),
      ['up', 'ps', 'logs', 'down'],
    );
    assert.deepEqual(dirs, []);
  });
}

test('a foreign volume blocks tests and destructive cleanup', (t) => {
  const { run } = fixture(t, 'foreign');
  const { status, stderr, steps, dirs } = run();
  assert.equal(status, 1);
  assert.match(stderr, /Refusing occupied project/);
  assert.deepEqual(steps, ['up']);
  assert.equal(dirs.length, 1);
});

for (const scenario of ['fail', 'interrupt']) {
  test(`${scenario} during pause resumes the backend before a single teardown`, (t) => {
    const { dir, run } = fixture(t, scenario);
    const { status, stderr, steps, dirs } = run();
    if (scenario === 'fail') assert.equal(status, 1);
    else assert.ok([130, 143].includes(status), stderr);
    assert.deepEqual(steps.slice(3), ['pause', 'ps', 'logs', 'unpause', 'down']);
    assert.match(readFileSync(join(dir, 'compose.log'), 'utf8'), /diagnostics logs/);
    assert.deepEqual(dirs, []);
  });
}

for (const phase of ['inventory', 'unpause', 'down']) {
  test(`a terminal interrupt during ${phase} cannot stop teardown`, (t) => {
    const { dir, run } = fixture(t, `group-${phase}`);
    const { status, stderr, steps, dirs } = run();
    assert.equal(readFileSync(join(dir, 'interrupted'), 'utf8').trim(), phase);
    assert.deepEqual(steps.slice(3), ['pause', 'ps', 'logs', 'unpause', 'down']);
    assert.equal(readFileSync(join(dir, 'state'), 'utf8').trim(), 'absent', stderr);
    assert.deepEqual(dirs, []);
    assert.ok([1, 130].includes(status), stderr);
  });
}

test('a failed teardown returns an error and keeps its recovery record', (t) => {
  const { dir, run } = fixture(t, 'stuck');
  const { status, stderr, dirs } = run();
  assert.equal(status, 1);
  assert.match(stderr, /exit 19/);
  assert.ok(existsSync(join(dir, dirs[0], 'stack.json')));
});
