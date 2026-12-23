import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { schedule } from '../bench.mjs';

const bench = pathToFileURL(join(import.meta.dirname, '../bench.mjs')).href;

// Stands in for worker.mjs, which needs the backend packages. `hang` has a child of its own in
// the same group, as the Prisma CLI is.
const worker = `
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const [job, dir] = process.argv.slice(2);
writeFileSync(dir + '/data', job);
const { scenario } = JSON.parse(job);
if (scenario === 'fail') process.exit(3);
if (scenario === 'hang') {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
  console.error('hanging ' + child.pid);
  setInterval(() => {}, 1000);
} else process.send({ job, dir }, () => process.disconnect());
`;

function launch(t, ...scenarios) {
  const dir = mkdtempSync(join(tmpdir(), 'carta.'));
  t.after(() => rmSync(dir, { recursive: true }));
  const temporary = join(dir, 'tmp');
  mkdirSync(temporary);
  writeFileSync(join(dir, 'worker.mjs'), worker);
  writeFileSync(
    join(dir, 'launcher.mjs'),
    `import { runWorkers } from '${bench}';
    const jobs = ${JSON.stringify(scenarios.map((scenario) => ({ scenario })))};
    try {
      const results = await runWorkers(jobs, [${JSON.stringify(join(dir, 'worker.mjs'))}]);
      console.log(JSON.stringify(results));
    } catch (error) {
      console.error(error.message);
      process.exitCode ||= 1;
    }`,
  );
  const child = spawn(process.execPath, [join(dir, 'launcher.mjs')], {
    env: { ...process.env, TMPDIR: temporary },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill('SIGKILL'));
  const output = { stdout: '', stderr: '' };
  for (const stream of ['stdout', 'stderr']) {
    child[stream].on('data', (chunk) => {
      output[stream] += chunk;
    });
  }
  return { child, output, closed: once(child, 'close'), leftovers: () => readdirSync(temporary) };
}

async function hangingPid({ child, output }) {
  while (!/hanging (\d+)/.test(output.stderr)) await once(child.stderr, 'data');
  return Number(/hanging (\d+)/.exec(output.stderr)[1]);
}

/** Waits for the system to reap an orphan process, which can take a moment. */
async function assertStopped(pid) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await setTimeout(50);
  }
  assert.fail(`Process ${pid} is still running`);
}

test('the first size comes back last', () => {
  assert.deepEqual(schedule([0, 20]), [
    { bottles: 0, back: false },
    { bottles: 20, back: false },
    { bottles: 0, back: true },
  ]);
});

test('each worker has a folder of its own, removed at the end', async (t) => {
  const { closed, output, leftovers } = launch(t, 'first', 'second');
  assert.deepEqual(await closed, [0, null], output.stderr);
  const results = JSON.parse(output.stdout);
  assert.deepEqual(
    results.map(({ job }) => JSON.parse(job).scenario),
    ['first', 'second'],
  );
  assert.notEqual(results[0].dir, results[1].dir);
  assert.deepEqual(leftovers(), []);
});

test('a failed worker stops the run and leaves no file', async (t) => {
  const { closed, output, leftovers } = launch(t, 'fail', 'second');
  assert.deepEqual(await closed, [1, null]);
  assert.match(output.stderr, /Worker exited with 3/);
  assert.equal(output.stdout, '');
  assert.deepEqual(leftovers(), []);
});

for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
  ['SIGHUP', 129],
]) {
  test(`${signal} stops the worker and its children, then removes the files`, async (t) => {
    const run = launch(t, 'hang', 'second');
    const pid = await hangingPid(run);
    assert.equal(run.leftovers().length, 1);
    run.child.kill(signal);
    // An impatient second signal must not skip the cleanup
    run.child.kill('SIGTERM');
    const [exitCode] = await run.closed;
    assert.ok([code, 143].includes(exitCode), run.output.stderr);
    assert.match(run.output.stderr, /Interrupted by SIG/);
    assert.equal(run.output.stdout, '');
    assert.deepEqual(run.leftovers(), []);
    await assertStopped(pid);
  });
}
