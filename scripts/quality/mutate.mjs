import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, snapshot } from './snapshot.mjs';

const suite = 'src/utils/servings.test.ts';
// One entry per rule, with the form it takes in each revision the pilot compares.
const mutations = [
  [
    {
      before: 'maxServings <= LOW_SERVINGS',
      after: 'maxServings < LOW_SERVINGS',
      survivor: 'test gap',
    },
  ],
  [
    {
      before: 'maxServings >= UNLIMITED_SERVINGS',
      after: 'maxServings === UNLIMITED_SERVINGS',
      survivor: 'rule to clarify (C-78)',
    },
    // Since C-78, only for a response without the explicit flag
    {
      before: 'maxServings === UNLIMITED_SERVINGS',
      after: 'maxServings >= UNLIMITED_SERVINGS',
      survivor: 'test gap',
    },
  ],
];

/** The form of a rule that the source contains: none or several stop the comparison. */
export function formIn(source, forms) {
  const present = forms.filter(({ before }) => source.includes(before));
  if (present.length !== 1) throw new Error('Expected exactly one form of ' + forms[0].before);
  return present[0];
}

export function mutate(source, { before, after }) {
  const parts = source.split(before);
  if (parts.length !== 2) throw new Error('Expected exactly one occurrence of ' + before);
  return parts.join(after);
}

async function run(cwd, signal, command, ...args) {
  signal.throwIfAborted();
  const child = spawn(command, args, {
    cwd,
    detached: true,
    stdio: ['ignore', 2, 2],
    env: { ...process.env, CI: 'true' },
  });
  const stop = () => {
    if (!child.pid) return;
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  };
  signal.addEventListener('abort', stop);
  try {
    const [code, reason] = await once(child, 'close');
    signal.throwIfAborted();
    if (reason) throw new Error(command + ' stopped by ' + reason);
    return code;
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

function conclusive({ state, errors }) {
  if (state === 'passed') return errors.length === 0;
  return (
    state === 'failed' && errors.length > 0 && errors.every((type) => type === 'AssertionError')
  );
}

// A runner error, a skipped test or a broken baseline is never evidence of detection.
export function outcome(report, code, tests) {
  if (!report.cases?.length || report.runnerError || !report.cases.every(conclusive))
    throw new Error('Inconclusive Vitest run');
  const names = report.cases.map((test) => test.name).sort();
  const failed = report.cases.filter((test) => test.state === 'failed').map((test) => test.name);
  if (code !== (failed.length ? 1 : 0) || report.reason !== (failed.length ? 'failed' : 'passed'))
    throw new Error('Inconclusive Vitest run');
  if (!tests && failed.length) throw new Error('Baseline failed');
  if (tests && JSON.stringify(names) !== JSON.stringify(tests))
    throw new Error('Test selection changed');
  return { tests: names, failed };
}

async function vitest(cwd, signal, id, tests) {
  const start = performance.now();
  const output = join(cwd, 'result-' + id + '.json');
  const code = await run(
    cwd,
    signal,
    process.execPath,
    'node_modules/vitest/vitest.mjs',
    'run',
    suite,
    '--reporter=' + join(import.meta.dirname, 'mutation-reporter.mjs'),
    '--outputFile=' + output,
  );
  const results = outcome(JSON.parse(readFileSync(output, 'utf8')), code, tests);
  return { ...results, durationMs: Math.round(performance.now() - start) };
}

async function pilot(ref, interrupt) {
  const start = performance.now();
  const signal = AbortSignal.any([interrupt, AbortSignal.timeout(120_000)]);
  const commit = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}');
  using archive = snapshot(commit, 'frontend');
  const cwd = join(archive.dir, 'frontend');
  const file = join(cwd, 'src/utils/servings.ts');
  if (realpathSync(file) !== file) throw new Error('Expected a regular source path');
  const original = readFileSync(file, 'utf8');
  const selected = mutations.map((forms) => formIn(original, forms));
  const variants = selected.map((mutation) => mutate(original, mutation));
  const install = await run(
    cwd,
    signal,
    'npm',
    'ci',
    '--ignore-scripts',
    '--no-fund',
    '--no-audit',
    '--prefer-offline',
  );
  if (install !== 0) throw new Error('Frontend install failed');
  const baseline = await vitest(cwd, signal, 'baseline');
  const results = [];
  for (const [i, { before, after, survivor }] of selected.entries()) {
    writeFileSync(file, variants[i]);
    const { failed, durationMs } = await vitest(cwd, signal, i, baseline.tests);
    results.push({
      before,
      after,
      status: failed.length ? 'detected' : 'survived',
      classification: failed.length ? undefined : survivor,
      failed,
      durationMs,
    });
  }
  return { commit, suite, baseline, results, durationMs: Math.round(performance.now() - start) };
}

if (import.meta.main) {
  const controller = new AbortController();
  const stop = (signal) => controller.abort(new Error('Interrupted by ' + signal));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    const reports = [];
    const refs = process.argv.slice(2);
    for (const ref of refs.length ? refs : ['HEAD'])
      reports.push(await pilot(ref, controller.signal));
    console.log(JSON.stringify(reports, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
