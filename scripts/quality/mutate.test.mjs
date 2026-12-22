import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { formIn, mutate, outcome } from './mutate.mjs';
import { summarize } from './mutation-reporter.mjs';
import { repository } from './repository.mjs';

test('rejects missing and ambiguous mutation sites', () => {
  const change = { before: 'a', after: 'b' };
  assert.equal(mutate('a', change), 'b');
  assert.throws(() => mutate('b', change), /exactly one/);
  assert.throws(() => mutate('aa', change), /exactly one/);
});

const assertion = { name: 'AssertionError', message: 'expected 1 to be 2' };
const hook = new Error('test infrastructure error');

function report({
  state = 'failed',
  errors = [assertion],
  suite = [],
  file = [],
  unhandled = [],
} = {}) {
  const mod = {
    errors: () => file,
    children: {
      allSuites: () => [{ errors: () => suite }],
      allTests: () => [{ fullName: 'case', result: () => ({ state, errors }) }],
    },
  };
  return summarize([mod], unhandled, state);
}

test('requires a nonempty list of assertion errors and rejects mixed failures', () => {
  for (const errors of [
    [],
    [new Error('expected AssertionError handler')],
    [assertion, hook],
    [hook, assertion],
  ]) {
    assert.throws(() => outcome(report({ errors }), 1, ['case']), /Inconclusive/);
  }
  const result = outcome(report({ errors: [assertion, assertion] }), 1, ['case']);
  assert.deepEqual(result.failed, ['case']);
});

test('rejects unhandled, module and nested suite errors even with a failed assertion', () => {
  for (const origin of ['file', 'suite', 'unhandled']) {
    assert.throws(() => outcome(report({ [origin]: [hook] }), 1, ['case']), /Inconclusive/);
  }
});

test('rejects a failing baseline, broken runs and changed selections', () => {
  const passed = report({ state: 'passed', errors: [] });
  assert.throws(() => outcome(report(), 1), /Baseline failed/);
  assert.throws(() => outcome(passed, 1, ['case']), /Inconclusive/);
  assert.throws(() => outcome(report({ state: 'skipped' }), 1, ['case']), /Inconclusive/);
  assert.throws(() => outcome({ cases: [] }, 0), /Inconclusive/);
  assert.throws(() => outcome(passed, 0, ['new']), /selection changed/);
});

test('selects the only form of a rule that the revision contains', () => {
  const former = { before: 'a >= b' };
  const current = { before: 'a === b' };
  assert.equal(formIn('x = a >= b', [former, current]), former);
  assert.equal(formIn('x = a === b', [former, current]), current);
  for (const source of ['x = a', 'a >= b; a === b'])
    assert.throws(() => formIn(source, [former, current]), /exactly one form/);
});

// Fake installers and runner keep these CLI checks offline and independent of the product rule.
const cli = join(import.meta.dirname, 'mutate.mjs');
const FORMER_RULE = 'maxServings >= UNLIMITED_SERVINGS';
const CURRENT_RULE = 'ingredients.every(isUnmeasured)';
function project(t, rule = FORMER_RULE) {
  const { cwd, write, commit, git } = repository(t);
  const file = 'frontend/src/utils/servings.ts';
  write(file, 'maxServings <= LOW_SERVINGS; ' + rule);
  write(
    'frontend/vitest.mjs',
    `
    import { readFileSync, writeFileSync } from 'node:fs';
    const source = readFileSync('src/utils/servings.ts', 'utf8');
    const detected = ['< LOW_SERVINGS', 'ingredients.some('].some((text) => source.includes(text));
    if (detected && process.env.HOLD) {
      console.error('running mutation');
      setInterval(() => {}, 1000);
    }
    writeFileSync(process.argv.at(-1).slice('--outputFile='.length), JSON.stringify({
      reason: detected ? 'failed' : 'passed',
      runnerError: false,
      cases: [{
        name: 'example',
        state: detected ? 'failed' : 'passed',
        errors: detected ? ['AssertionError'] : [],
      }],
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
  assert.equal(pilot.results[1].before, FORMER_RULE);
  assert.equal(pilot.results[1].after, 'maxServings === UNLIMITED_SERVINGS');
  assert.match(pilot.results[1].classification, /rule to clarify \(C-78\)/);
  assert.ok(pilot.durationMs > 0);
  check();
});

test('mutates the rule on the lines in a revision from C-78 on', (t) => {
  const { cwd, env, check } = project(t, CURRENT_RULE);
  const [pilot] = JSON.parse(execFileSync(process.execPath, [cli], { cwd, env }));
  assert.deepEqual(
    pilot.results.map(({ after, status }) => [after, status]),
    [
      ['maxServings < LOW_SERVINGS', 'detected'],
      ['ingredients.some(', 'detected'],
    ],
  );
  check();
});

test('stops on a revision that has neither form of the rule', (t) => {
  const { cwd, env, check } = project(t, 'unlimitedServings');
  assert.throws(
    () => execFileSync(process.execPath, [cli], { cwd, env, stdio: 'pipe' }),
    /Expected exactly one form of maxServings >= UNLIMITED_SERVINGS/,
  );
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
