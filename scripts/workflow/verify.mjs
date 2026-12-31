#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { globSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { root, snapshot } from './changes.mjs';
import { planChecks } from './checks.mjs';
import { isolateBrowsers, verifiedBrowsers } from './playwright.mjs';
import { findTask } from './task.mjs';

function checkSuite(argv) {
  // Node exits successfully with zero tests when a glob no longer matches.
  const suites = [];
  if (argv[1] === '--test') suites.push(argv[2]);
  if (argv[1] === 'scripts/test-stack/run.mjs' && argv[2] === 'e2e') {
    suites.push('e2e/tests/*.spec.ts', 'e2e/tests/*.public.spec.ts');
  }
  for (const suite of suites) {
    if (!globSync(suite, { cwd: root }).length)
      throw new Error(`Required suite not found: ${suite}`);
  }
}

const coverageFloors = { lines: 90, branches: 85, functions: 60, statements: 60 };

// A passing substitute npm script must not be able to reuse an earlier Vitest report.
export function coverageCheck(cwd) {
  const dir = join(cwd, 'coverage');
  const reports = ['coverage-final.json', 'coverage-summary.json'].map((name) => join(dir, name));
  const stamp = (file) => statSync(file, { throwIfNoEntry: false, bigint: true })?.ctimeNs;
  const before = reports.map(stamp);
  return () => {
    for (const [i, file] of reports.entries()) {
      const current = stamp(file);
      if (current === undefined || current === before[i])
        throw new Error(`Missing or stale coverage report: ${file}`);
    }
    const { total } = JSON.parse(readFileSync(reports[1], 'utf8'));
    for (const [metric, minimum] of Object.entries(coverageFloors)) {
      const pct = total?.[metric]?.pct;
      if (!Number.isFinite(pct) || pct < minimum) {
        throw new Error(`${metric} coverage: expected at least ${minimum}%, got ${pct}`);
      }
    }
    return total;
  };
}

async function execute(command, env) {
  const { argv } = command;
  const cwd = join(root, command.cwd);
  const coverage = argv[2] === 'test:coverage' ? coverageCheck(cwd) : null;
  console.error(`[${command.cwd}] ${argv.join(' ')}`);
  checkSuite(argv);
  const child = spawn(argv[0], argv.slice(1), {
    cwd,
    env,
    detached: true,
    stdio: ['ignore', 2, 2],
  });
  // Wait for the isolated launcher to finish its own cleanup before exiting.
  let interrupted;
  const forward = (signal) => {
    interrupted = signal;
    if (!child.pid) return;
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  };
  process.on('SIGINT', forward);
  process.on('SIGTERM', forward);
  try {
    const [code, signal] = await once(child, 'exit');
    command.code = code;
    if (code !== 0 || interrupted)
      throw new Error(`${argv[0]} exited with ${interrupted || signal || code}`);
    if (coverage) command.coverage = coverage();
    command.status = 'passed';
  } finally {
    process.off('SIGINT', forward);
    process.off('SIGTERM', forward);
  }
}

function print(report) {
  const { id, mode, status, complete, sha, base, dirty, error } = report;
  console.log(`${id} · ${mode} · ${status} · full validation: ${complete ? 'yes' : 'no'}`);
  if (sha) {
    const { changes, outside, e2e, commands, exclusions } = report;
    console.log(`HEAD ${sha} (${dirty ? 'dirty' : 'clean'}) · origin/develop ${base}`);
    for (const change of changes)
      console.log(change.layer, change.status, ...change.paths.map((path) => JSON.stringify(path)));
    if (outside.length)
      console.log('Outside touches (review associated tests):', JSON.stringify(outside));
    console.log(`Playwright: ${e2e.selection} (${e2e.reason})`);
    for (const { status, cwd, argv, code } of commands) {
      console.log(`${status} ${code ?? '-'} [${cwd}] ${argv.join(' ')}`);
    }
    for (const { suite, reason } of exclusions) console.log(`Excluded ${suite}: ${reason}`);
  }
  if (error) console.error(error);
}

async function verify(report) {
  const { values, positionals } = parseArgs({
    options: {
      targeted: { type: 'boolean' },
      full: { type: 'boolean' },
      'frontend-workers': { type: 'string' },
      'dry-run': { type: 'boolean' },
      json: { type: 'boolean' },
    },
    allowPositionals: true,
  });
  if (positionals.length !== 1 || (values.targeted && values.full)) {
    throw new Error(
      'Usage: node scripts/workflow/verify.mjs ID [--targeted|--full] [--dry-run] [--json] [--frontend-workers N]',
    );
  }
  report.id = positionals[0];
  report.mode = values.full ? 'full' : 'targeted';
  const workers = values['frontend-workers'];
  if (workers !== undefined) {
    if (!/^[1-9]\d*$/.test(workers) || !Number.isSafeInteger(Number(workers))) {
      throw new Error('--frontend-workers requires a positive integer');
    }
    report.frontendWorkers = Number(workers);
  }
  const { task } = findTask(report.id);
  if (task.exclusion) throw new Error(`${task.exclusion.reason}. ${task.exclusion.action}`);
  if (task.effStatus === 'dropped') throw new Error('Task was dropped');
  const state = snapshot(task);
  Object.assign(report, state, planChecks(state, values.full, report.frontendWorkers));
  if (values['dry-run']) {
    report.status = 'dry-run';
    return;
  }
  // Delta coverage compares commits. A dirty checkout would test different code from the diff.
  if (values.full && state.dirty) {
    throw new Error('Commit or set aside local changes before --full. Delta coverage checks HEAD.');
  }
  // Playwright and Vitest reject focused tests in CI.
  const env = { ...process.env };
  if (values.full) env.CI = 'true';
  // An inherited cache is shared with other sessions: keep Chromium inside the worktree, and stop
  // Playwright from removing the revisions it considers unused.
  isolateBrowsers(env);
  // Left in the shell after a manual launch, either one would verify only a part of the journeys
  delete env.E2E_PROFILE;
  delete env.E2E_BROWSER;
  const browsers = report.e2e.selection === 'none' ? null : verifiedBrowsers(root);
  for (const command of report.commands) {
    try {
      const finish = browsers?.prepare(command, env);
      await execute(command, env);
      finish?.();
    } catch (error) {
      command.status = 'failed';
      throw error;
    }
  }
  const after = snapshot(task);
  if (after.sha !== state.sha || after.base !== state.base || (values.full && after.dirty)) {
    throw new Error('HEAD, origin/develop or worktree changed during verification. Run again.');
  }
  report.status = 'passed';
  report.complete = Boolean(values.full);
}

if (import.meta.main) {
  const report = { id: 'verify', mode: 'usage', complete: false };
  try {
    await verify(report);
  } catch (error) {
    report.status = 'failed';
    report.error = error.message;
    process.exitCode = 1;
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else print(report);
}
