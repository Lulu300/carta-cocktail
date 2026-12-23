import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { constants, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const root = resolve(import.meta.dirname, '../..');
const backend = join(root, 'backend');
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/** The foreign bottles of each step: every size once, then the first again to expose a drift. */
export function schedule(sizes) {
  return [...sizes, sizes[0]].map((bottles, index) => ({ bottles, back: index === sizes.length }));
}

/** Command that runs worker.mjs with the TypeScript loader of the backend. */
export function backendWorker() {
  if (!existsSync(join(backend, 'node_modules/tsx'))) {
    throw new Error('Install the backend dependencies first: npm ci in backend/');
  }
  const loader = createRequire(join(backend, 'package.json')).resolve('tsx');
  return ['--import', pathToFileURL(loader).href, join(import.meta.dirname, 'worker.mjs')];
}

/**
 * Runs `worker` once per job, one after the other, each in a folder of its own, and returns what
 * each one sent. The folders are removed on success, failure and SIGINT, SIGTERM or SIGHUP, once
 * the worker has exited. After a SIGKILL, remove the folder printed at the start by hand.
 */
export async function runWorkers(jobs, worker, log = console.error) {
  let child;
  let interrupted;
  // The whole group: the worker may be waiting for the Prisma CLI
  const interrupt = (signal) => {
    interrupted ??= signal;
    process.exitCode = 128 + constants.signals[interrupted];
    if (!child?.pid) return;
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch (error) {
      // The group may have exited meanwhile. Never throw here: it would skip the cleanup
      if (error.code !== 'ESRCH') log(error.message);
    }
  };

  async function runWorker(job, dir) {
    mkdirSync(dir);
    child = spawn(process.execPath, [...worker, JSON.stringify(job), dir], {
      cwd: backend,
      detached: true,
      // Only what Node needs, and a TMPDIR of its own for the cache of the loader
      env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: dir },
      // The request logs of the application go to stdout
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    let result;
    child.on('message', (message) => {
      result = message;
    });
    // A message can still be in the channel when the process has exited
    const [[code, signal]] = await Promise.all([once(child, 'exit'), once(child, 'disconnect')]);
    child = undefined;
    if (interrupted) throw new Error(`Interrupted by ${interrupted}`);
    if (code !== 0 || !result) throw new Error(`Worker exited with ${signal ?? code}`);
    return result;
  }

  for (const signal of SIGNALS) process.on(signal, interrupt);
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'carta.'));
  try {
    log(`Working folder, removed at the end: ${dir}`);
    const results = [];
    for (const [index, job] of jobs.entries()) {
      if (interrupted) throw new Error(`Interrupted by ${interrupted}`);
      results.push(await runWorker(job, join(dir, String(index))));
    }
    return results;
  } finally {
    // Retries: a killed Prisma CLI can still be closing its files
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    for (const signal of SIGNALS) process.off(signal, interrupt);
  }
}
