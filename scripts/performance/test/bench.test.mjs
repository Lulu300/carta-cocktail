import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createWorkFolder, root, schedule } from '../bench.mjs';

const launcher = join(import.meta.dirname, 'fixtures/launcher.mjs');
const workFolders = join(realpathSync(root), 'build/performance');
// A test that hangs fails, and then stops what it has started
const options = { timeout: 20_000 };

/** Waits for `find` to return something, but neither forever nor after the end of the run. */
async function waitFor(run, find) {
  const deadline = performance.now() + 10_000;
  while (performance.now() < deadline) {
    const found = find();
    if (found) return found;
    if (run.ended) break;
    await delay(20);
  }
  assert.fail(`Not seen before the end or 10 s:\n${run.stderr}`);
}

const pidOf = (run, role) => Number(new RegExp(`${role} process: (\\d+)`).exec(run.stderr)?.[1]);
const folderOf = (run) => /^Working folder.*: (.+)\n/m.exec(run.stderr)?.[1];

/** Started by the test and still there. Zombies count until the system reaps them. */
function isRunning(pid) {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

const closesWithin = (run, timeoutMs) =>
  Promise.race([run.closed.then(() => true), delay(timeoutMs, false, { ref: false })]);

/**
 * Ends the run whatever the result of the test, then removes the folder it may have left. `close`
 * waits for stderr, which the worker and its child share: nothing uses the folder by then.
 */
async function stop(run) {
  run.child.kill('SIGTERM');
  if (!(await closesWithin(run, 5_000))) {
    run.child.kill('SIGKILL');
    // The fake worker does not watch its launcher
    const worker = pidOf(run, 'Worker');
    if (worker && isRunning(worker)) process.kill(-worker, 'SIGKILL');
    assert.ok(await closesWithin(run, 5_000), `Still running, folder kept:\n${run.stderr}`);
  }
  const folder = folderOf(run);
  if (!folder) return;
  // Read from the output, whatever the test has checked: only a folder of the tool may go
  const isOwn = dirname(folder) === workFolders && /^carta\.\w{6}$/.test(basename(folder));
  assert.ok(isOwn && !run.stderr.includes('Folder kept'), `Folder not removed:\n${run.stderr}`);
  rmSync(folder, { recursive: true, force: true });
}

function launch(t, scenarios, spawnOptions = {}) {
  const child = spawn(process.execPath, [launcher, ...scenarios], {
    stdio: ['ignore', 'pipe', 'pipe'],
    ...spawnOptions,
  });
  const run = { child, stdout: '', stderr: '', ended: false };
  for (const stream of ['stdout', 'stderr']) {
    child[stream].on('data', (chunk) => {
      run[stream] += chunk;
    });
  }
  run.closed = new Promise((resolve) => {
    const end = (...result) => {
      run.ended = true;
      resolve(result);
    };
    child.once('close', end);
    child.once('error', (error) => end(error.message));
  });
  t.after(() => stop(run));
  return run;
}

function temporaryFolder(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'carta.')));
  t.after(() => rmSync(dir, { recursive: true }));
  return dir;
}

test('the first size comes back last', () => {
  assert.deepEqual(schedule([0, 20]), [
    { bottles: 0, back: false },
    { bottles: 20, back: false },
    { bottles: 0, back: true },
  ]);
});

test('a folder is new each time and leaves the others alone', (t) => {
  const checkout = temporaryFolder(t);
  mkdirSync(join(checkout, 'build/performance/kept'), { recursive: true });
  const folders = [createWorkFolder(checkout), createWorkFolder(checkout)];
  assert.notEqual(folders[0], folders[1]);
  for (const folder of folders) assert.equal(dirname(folder), join(checkout, 'build/performance'));
  assert.equal(readdirSync(join(checkout, 'build/performance')).length, 3);
});

for (const name of ['build', 'build/performance']) {
  test(`${name} may not lead out of the checkout`, (t) => {
    const [checkout, outside] = [temporaryFolder(t), temporaryFolder(t)];
    if (name !== 'build') mkdirSync(join(checkout, 'build'));
    symlinkSync(outside, join(checkout, name));
    assert.throws(() => createWorkFolder(checkout), /leads to another folder/);
    assert.deepEqual(readdirSync(outside), []);
  });
}

for (const cwd of [root, join(root, 'backend')]) {
  test(
    `the folders stay in the worktree from ${cwd === root ? 'the root' : 'backend'}`,
    options,
    async (t) => {
      const outside = temporaryFolder(t);
      const env = { ...process.env, TMPDIR: outside };
      const run = launch(t, ['first', 'second'], { cwd, env });
      assert.deepEqual(await run.closed, [0, null], run.stderr);
      const results = JSON.parse(run.stdout);
      assert.deepEqual(
        results.map(({ scenario }) => scenario),
        ['first', 'second'],
      );
      assert.equal(dirname(folderOf(run)), workFolders);
      assert.deepEqual(
        results.map(({ dir }) => dir),
        [join(folderOf(run), '0'), join(folderOf(run), '1')],
      );
      assert.equal(existsSync(folderOf(run)), false);
      assert.deepEqual(readdirSync(outside), []);
    },
  );
}

for (const [scenario, message] of [
  ['fail', /Worker exited with 3/],
  // Closed the channel without a result
  ['silent', /Worker exited with 0/],
  // Sent its result but never exits
  ['linger', /Worker exited with SIGKILL/],
]) {
  test(
    `a worker that ends as “${scenario}” stops the run and leaves no file`,
    options,
    async (t) => {
      const run = launch(t, [scenario, 'second']);
      assert.deepEqual(await run.closed, [1, null]);
      assert.match(run.stderr, message);
      assert.equal(run.stdout, '');
      assert.equal(existsSync(folderOf(run)), false);
    },
  );
}

for (const [signal, code, scenario] of [
  ['SIGINT', 130, 'hang'],
  ['SIGTERM', 143, 'hang'],
  ['SIGHUP', 129, 'hang'],
  ['SIGINT', 130, 'stubborn'],
]) {
  test(
    `${signal} stops a “${scenario}” worker and its child, then removes the files`,
    options,
    async (t) => {
      const run = launch(t, [scenario, 'second']);
      const child = await waitFor(run, () => pidOf(run, 'Child'));
      const worker = pidOf(run, 'Worker');
      assert.ok(existsSync(join(folderOf(run), '0/data')));
      run.child.kill(signal);
      if (scenario === 'stubborn') {
        // The launcher now waits before SIGKILL: an impatient second signal must not skip the cleanup
        await delay(100);
        run.child.kill('SIGTERM');
      }
      assert.deepEqual(await run.closed, [code, null], run.stderr);
      assert.match(run.stderr, new RegExp(`Interrupted by ${signal}`));
      assert.equal(run.stdout, '');
      assert.equal(existsSync(folderOf(run)), false);
      assert.deepEqual([worker, child].filter(isRunning), []);
    },
  );
}
