import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { minimalLog } from '../quota.mjs';
import { root } from '../stack.mjs';
import { fakeDocker } from './fixture.mjs';
import { quotaLog } from './quotaLog.mjs';

// Stand in for the test process. Exercise Playwright's real entry guard, then
// simulate a failed or interrupted probe with the backend still paused.
const client = `#!/usr/bin/env bash
set -eu
cp "$CARTA_TEST_DIR/stack.json" "$TMPDIR/record"
echo '[]' > "$CARTA_TEST_DIR/journeys.json"
if [[ "$SCENARIO" == wrong-url ]]; then export BASE_URL=http://localhost; fi
node scripts/test-stack/stack.mjs e2e
echo verified >> "$TMPDIR/calls"
echo "$E2E_PROFILE" >> "$TMPDIR/profiles"
case "$SCENARIO" in
  fail|interrupt|group-*)
    docker compose -p "$COMPOSE_PROJECT_NAME" pause carta-cocktail-backend
    if [[ "$SCENARIO" != interrupt ]]; then exit 31; fi
    kill -INT "$PPID"
    kill -TERM "$PPID"
    exec sleep 5 ;;
  fail-first)
    if [[ "$E2E_PROFILE" == chromium-main ]]; then exit 31; fi ;;
esac`;

function fixture(t, scenario) {
  const { dir, env } = fakeDocker(t, scenario);
  writeFileSync(join(dir, 'npm'), client, { mode: 0o755 });
  writeFileSync(join(dir, 'quota'), quotaLog([{ hit: 1 }]));
  function run(args = [process.execPath, 'scripts/test-stack/run.mjs', 'e2e'], extra = {}) {
    const result = spawnSync(args[0], args.slice(1), {
      cwd: root,
      encoding: 'utf8',
      timeout: 15_000,
      detached: true,
      env: {
        ...env,
        RUNNER_TEMP: dir,
        GITHUB_ACTIONS: 'true',
        // One stack, unless a test checks how the launches follow each other
        E2E_PROFILE: 'chromium-main',
        ...extra,
      },
    });
    assert.ifError(result.error);
    const calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').filter(Boolean);
    const compose = calls.filter((line) => line.startsWith('compose '));
    for (const command of compose) assert.match(command, /^compose -p carta-e2e-[a-f0-9]{16} /);
    const projects = [...new Set(compose.map((line) => line.split(' ')[2]))];
    // The launcher keeps the quota log there after the teardown
    const [results, ...others] = projects.map((name) => join(root, 'e2e/test-results', name));
    t.after(() => {
      for (const path of [results, ...others].filter(Boolean)) {
        rmSync(path, { recursive: true, force: true });
      }
    });
    const steps = compose.map((line) => line.split(' ')[3]);
    const dirs = readdirSync(dir).filter((name) => name.startsWith('carta.'));
    return { ...result, calls, steps, dirs, results, projects };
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
  const { status, stdout, stderr, steps, calls, dirs, results } = run();
  assert.equal(status, 0, stderr);
  const stack = JSON.parse(readFileSync(join(dir, 'record'), 'utf8'));
  assert.equal(stack.url, 'http://127.0.0.1:41234');
  assert.equal(stack.resources.length, 6);
  assert.ok(stack.resources.every(({ name }) => name.startsWith(stack.project)));
  assert.ok(calls.includes('verified'));
  assert.deepEqual(steps, ['up', 'port', 'port', 'logs', 'down']);
  assert.match(stdout, /\| 1 \| client 1 \| 600 \| 1 \| 0 \| 1 \| 599 \|/);
  assert.equal(
    readFileSync(join(results, 'quota.log'), 'utf8'),
    minimalLog(readFileSync(join(dir, 'quota'), 'utf8')),
  );
  assert.equal(readFileSync(join(results, 'journeys.json'), 'utf8').trim(), '[]');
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
      // The entry guard of Playwright refuses the last two after the launch: nothing was sent
      [
        'up',
        ...(['wrong-url', 'replaced'].includes(scenario) ? ['logs'] : []),
        'ps',
        'logs',
        'down',
      ],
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
    // A failed suite still reports its quota, an interrupted one goes straight to the teardown
    const report = scenario === 'fail' ? ['logs'] : [];
    assert.deepEqual(steps.slice(3), ['pause', ...report, 'ps', 'logs', 'unpause', 'down']);
    assert.match(readFileSync(join(dir, 'compose.log'), 'utf8'), /diagnostics logs/);
    assert.deepEqual(dirs, []);
  });
}

for (const phase of ['inventory', 'unpause', 'down']) {
  test(`a terminal interrupt during ${phase} cannot stop teardown`, (t) => {
    const { dir, run } = fixture(t, `group-${phase}`);
    const { status, stderr, steps, dirs } = run();
    assert.equal(readFileSync(join(dir, 'interrupted'), 'utf8').trim(), phase);
    assert.deepEqual(steps.slice(3), ['pause', 'logs', 'ps', 'logs', 'unpause', 'down']);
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

test('a request over the limit fails a suite whose journeys all passed', (t) => {
  const { dir, run } = fixture(t, 'success');
  const refused = { uri: '/internal/embed-origins', upstream: '429', hit: 2, limit: 1 };
  writeFileSync(join(dir, 'quota'), quotaLog([{ hit: 1, limit: 1 }, refused]));
  const { status, stderr, steps, dirs } = run();
  assert.equal(status, 1);
  assert.match(stderr, /HTTP 429 for 1 requests over a limit:\nGET \/api\/public\/embed-origins/);
  assert.deepEqual(steps, ['up', 'port', 'port', 'logs', 'ps', 'logs', 'down']);
  assert.deepEqual(dirs, []);
});

test('a quota log with a lost line fails a suite whose journeys all passed', (t) => {
  const { dir, run } = fixture(t, 'success');
  writeFileSync(join(dir, 'quota'), quotaLog([{ hit: 1 }, { hit: 3 }]));
  const { status, stdout, stderr, dirs } = run();
  assert.equal(status, 1);
  assert.match(stdout, /Counted by the API/);
  assert.match(stderr, /The quota measure is not reliable:\nThe API counted 3 requests/);
  assert.deepEqual(dirs, []);
});

test('a suite without any measured request fails rather than report a free quota', (t) => {
  const { dir, run } = fixture(t, 'success');
  writeFileSync(join(dir, 'quota'), '');
  const { status, stderr, dirs } = run();
  assert.equal(status, 1);
  assert.match(stderr, /The quota log holds no API request/);
  assert.deepEqual(dirs, []);
});

const lifecycle = ['up', 'port', 'port', 'logs', 'down'];

test('each profile runs on its own stack, one after the other', (t) => {
  const { dir, run } = fixture(t, 'success');
  const { status, stderr, steps, dirs, projects } = run(undefined, { E2E_PROFILE: '' });
  assert.equal(status, 0, stderr);
  assert.equal(
    readFileSync(join(dir, 'profiles'), 'utf8'),
    'chromium-main\nchromium-menus\nchromium-public\nmobile\n',
  );
  assert.equal(projects.length, 4);
  assert.deepEqual(steps, [...lifecycle, ...lifecycle, ...lifecycle, ...lifecycle]);
  assert.deepEqual(dirs, []);
});

test('E2E_PROFILE=chromium expands to the three desktop stacks sequentially', (t) => {
  const { dir, run } = fixture(t, 'success');
  const { status, stderr, steps, dirs, projects } = run(undefined, { E2E_PROFILE: 'chromium' });
  assert.equal(status, 0, stderr);
  assert.equal(
    readFileSync(join(dir, 'profiles'), 'utf8'),
    'chromium-main\nchromium-menus\nchromium-public\n',
  );
  assert.equal(projects.length, 3);
  assert.deepEqual(steps, [...lifecycle, ...lifecycle, ...lifecycle]);
  assert.deepEqual(dirs, []);
});

test('E2E_PROFILE=chromium still runs the other desktop profiles when chromium-main fails', (t) => {
  const { dir, run } = fixture(t, 'fail-first');
  const { status, dirs, projects } = run(undefined, { E2E_PROFILE: 'chromium' });
  assert.equal(status, 1);
  assert.equal(
    readFileSync(join(dir, 'profiles'), 'utf8'),
    'chromium-main\nchromium-menus\nchromium-public\n',
  );
  assert.equal(projects.length, 3);
  assert.deepEqual(dirs, []);
});

for (const profile of ['chromium-main', 'chromium-menus', 'chromium-public', 'mobile']) {
  test(`E2E_PROFILE=${profile} runs that profile alone on one stack`, (t) => {
    const { dir, run } = fixture(t, 'success');
    const { status, stderr, steps, dirs, projects } = run(undefined, { E2E_PROFILE: profile });
    assert.equal(status, 0, stderr);
    assert.equal(readFileSync(join(dir, 'profiles'), 'utf8'), `${profile}\n`);
    assert.equal(projects.length, 1);
    assert.deepEqual(steps, lifecycle);
    assert.deepEqual(dirs, []);
  });
}

for (const [label, extra, message] of [
  [
    'unknown E2E_PROFILE',
    { E2E_PROFILE: 'tablet' },
    /E2E_PROFILE must be one of chromium, chromium-main, chromium-menus, chromium-public, mobile/,
  ],
  [
    'typo in E2E_PROFILE',
    { E2E_PROFILE: 'chromium-pub' },
    /E2E_PROFILE must be one of chromium, chromium-main, chromium-menus, chromium-public, mobile/,
  ],
  [
    'inherited key in E2E_PROFILE (toString)',
    { E2E_PROFILE: 'toString' },
    /E2E_PROFILE must be one of chromium, chromium-main, chromium-menus, chromium-public, mobile/,
  ],
  [
    'inherited key in E2E_PROFILE (constructor)',
    { E2E_PROFILE: 'constructor' },
    /E2E_PROFILE must be one of chromium, chromium-main, chromium-menus, chromium-public, mobile/,
  ],
  [
    'unknown E2E_BROWSER',
    { E2E_PROFILE: '', E2E_BROWSER: 'safari' },
    /E2E_BROWSER must be one of chromium, firefox, webkit/,
  ],
  [
    'inherited key in E2E_BROWSER (toString)',
    { E2E_PROFILE: '', E2E_BROWSER: 'toString' },
    /E2E_BROWSER must be one of chromium, firefox, webkit/,
  ],
  [
    'E2E_BROWSER with E2E_PROFILE=chromium',
    { E2E_PROFILE: 'chromium', E2E_BROWSER: 'firefox' },
    /Set E2E_BROWSER or E2E_PROFILE, not both/,
  ],
  [
    'E2E_BROWSER with E2E_PROFILE=mobile',
    { E2E_PROFILE: 'mobile', E2E_BROWSER: 'webkit' },
    /Set E2E_BROWSER or E2E_PROFILE, not both/,
  ],
]) {
  test(`refuses ${label} before any Docker call`, (t) => {
    const { run } = fixture(t, 'direct');
    const { status, stderr, calls } = run(undefined, extra);
    assert.equal(status, 1);
    assert.match(stderr, message);
    assert.doesNotMatch(stderr, /TypeError/);
    assert.deepEqual(calls, []);
  });
}

test('the matrix keeps a single stack for its browser', (t) => {
  const { run } = fixture(t, 'success');
  const { status, stderr, steps } = run(undefined, { E2E_PROFILE: '', E2E_BROWSER: 'webkit' });
  assert.equal(status, 0, stderr);
  assert.deepEqual(steps, lifecycle);
});

test('a failed profile fails the run, still shows the others and keeps all logs', (t) => {
  const { dir, run } = fixture(t, 'fail');
  const { status, dirs, projects } = run(undefined, { E2E_PROFILE: '' });
  assert.equal(status, 1);
  assert.equal(
    readFileSync(join(dir, 'profiles'), 'utf8'),
    'chromium-main\nchromium-menus\nchromium-public\nmobile\n',
  );
  const logs = readFileSync(join(dir, 'compose.log'), 'utf8');
  assert.ok(projects.length === 4 && projects.every((project) => logs.includes(project)));
  assert.deepEqual(dirs, []);
});

test('a failure in the first profile still runs the following profiles to completion', (t) => {
  const { dir, run } = fixture(t, 'fail-first');
  const { status, dirs, projects } = run(undefined, { E2E_PROFILE: '' });
  assert.equal(status, 1);
  assert.equal(
    readFileSync(join(dir, 'profiles'), 'utf8'),
    'chromium-main\nchromium-menus\nchromium-public\nmobile\n',
  );
  assert.equal(projects.length, 4);
  assert.deepEqual(dirs, []);
});

for (const [scenario, reason] of [
  ['interrupt', 'an interrupted run'],
  ['partial', 'a stack that cannot start'],
  ['stuck', 'a failed teardown'],
]) {
  test(`${reason} never launches the next profile`, (t) => {
    const { run } = fixture(t, scenario);
    const { status, projects } = run(undefined, { E2E_PROFILE: '' });
    assert.notEqual(status, 0);
    assert.equal(projects.length, 1);
  });
}
