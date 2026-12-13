import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { mutate, outcome } from './mutate.mjs';
import { repository } from './repository.mjs';

test('rejects missing and ambiguous mutation sites', () => {
  const change = { before: 'a', after: 'b' };
  assert.equal(mutate('a', change), 'b');
  assert.throws(() => mutate('b', change), /exactly one/);
  assert.throws(() => mutate('aa', change), /exactly one/);
});

test('rejects a failing baseline, broken runs and changed selections', () => {
  function report(status, message = 'AssertionError') {
    return {
      success: status === 'passed',
      testResults: [
        { assertionResults: [{ fullName: 'case', status, failureMessages: [message] }] },
      ],
    };
  }
  assert.throws(() => outcome(report('failed'), 1), /Baseline failed/);
  assert.throws(() => outcome(report('passed'), 1, ['case']), /Inconclusive/);
  assert.throws(() => outcome(report('failed', 'Setup error'), 1, ['case']), /Inconclusive/);
  assert.throws(() => outcome(report('pending'), 1, ['case']), /Inconclusive/);
  assert.throws(() => outcome({ testResults: [] }, 0), /Inconclusive/);
  assert.throws(() => outcome(report('passed'), 0, ['new']), /selection changed/);
});

// Fake installers and runner keep these CLI checks offline and independent of the product rule.
const cli = join(import.meta.dirname, 'mutate.mjs');
function project(t) {
  const { cwd, write, commit, git } = repository(t);
  const file = 'frontend/src/utils/servings.ts';
  write(file, 'maxServings <= LOW_SERVINGS; maxServings >= UNLIMITED_SERVINGS;');
  write(
    'frontend/vitest.mjs',
    `
    import { readFileSync, writeFileSync } from 'node:fs';
    const source = readFileSync('src/utils/servings.ts', 'utf8');
    const detected = source.includes('< LOW_SERVINGS');
    if (detected && process.env.HOLD) {
      console.error('running mutation');
      setInterval(() => {}, 1000);
    }
    writeFileSync(process.argv.at(-1).slice('--outputFile='.length), JSON.stringify({
      success: !detected,
      testResults: [{ assertionResults: [{
        fullName: 'example',
        status: detected ? 'failed' : 'passed',
        failureMessages: detected ? ['AssertionError'] : [],
      }] }],
    }));
    process.exitCode = detected ? 1 : 0;
  `,
  );
  const revision = commit();
  write(file, 'local edits');
  const dirty = git('diff');
  write('npm', '#!/bin/sh\nmkdir -p node_modules/vitest && cp vitest.mjs node_modules/vitest/\n');
  chmodSync(join(cwd, 'npm'), 0o755);
  const temp = join(cwd, 'temporary');
  mkdirSync(temp);
  const env = { ...process.env, PATH: cwd + ':' + process.env.PATH, TMPDIR: temp };
  function check() {
    assert.equal(git('diff'), dirty);
    assert.deepEqual(readdirSync(temp), []);
  }
  return { cwd, env, check, revision };
}

test('runs each mutation against the original commit and cleans up afterwards', (t) => {
  const { cwd, env, check, revision } = project(t);
  const [pilot] = JSON.parse(execFileSync(process.execPath, [cli], { cwd, env }));
  assert.equal(pilot.commit, revision);
  assert.deepEqual(pilot.baseline.tests, ['example']);
  assert.deepEqual(
    pilot.results.map((r) => r.status),
    ['detected', 'survived'],
  );
  assert.deepEqual(pilot.results[0].failed, ['example']);
  assert.match(pilot.results[1].classification, /rule to clarify \(C-78\)/);
  assert.ok(pilot.durationMs > 0);
  check();
});

test(
  'SIGINT stops the active child and removes only the archive',
  { timeout: 10000 },
  async (t) => {
    const { cwd, env, check } = project(t);
    const child = spawn(process.execPath, [cli], { cwd, env: { ...env, HOLD: '1' } });
    let messages = '';
    child.stderr.on('data', (data) => {
      messages += data;
      if (data.toString().includes('running mutation')) child.kill('SIGINT');
    });
    const [code] = await once(child, 'close');
    assert.equal(code, 1, messages);
    assert.match(messages, /Interrupted by SIGINT/);
    check();
  },
);
