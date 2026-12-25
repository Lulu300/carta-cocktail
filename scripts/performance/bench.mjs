import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { constants } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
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
 * Creates a new folder in build/performance of the checkout, which Git ignores: AGENTS.md keeps
 * the test databases in the worktree. Neither the working directory nor TMPDIR has a say. A `build`
 * or `build/performance` that links elsewhere is refused before anything is written there.
 */
export function createWorkFolder(checkout = root) {
  let parent = realpathSync(checkout);
  for (const name of ['build', 'performance']) {
    parent = join(parent, name);
    // `recursive` only accepts a folder that exists: its parent always does
    mkdirSync(parent, { recursive: true });
    if (realpathSync(parent) !== parent) throw new Error(`${parent} leads to another folder`);
  }
  return mkdtempSync(join(parent, 'carta.'));
}

/** Signals a process group. False once it has no process left. */
function signalGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    // macOS answers EPERM while the last processes of the group wait to be reaped
    if (error.code !== 'EPERM') throw error;
  }
  return true;
}

/**
 * Runs `worker` once per job, one after the other, each in a folder of its own, and returns what
 * each one sent. The folders are removed on success, failure and SIGINT, SIGTERM or SIGHUP, once
 * no process of the worker is left. After a SIGKILL, remove the folder printed at the start by hand.
 */
export async function runWorkers(
  jobs,
  worker,
  { log = console.error, stopTimeoutMs = 10_000 } = {},
) {
  let workerPid;
  let interrupted;
  let killTimer;
  // For a worker that should have stopped: it was signalled, or it has sent its result
  const killLater = () => {
    killTimer ??= setTimeout(() => workerPid && signalGroup(workerPid, 'SIGKILL'), stopTimeoutMs);
  };
  // The whole group: the worker may be waiting for the Prisma CLI
  const interrupt = (signal) => {
    interrupted ??= signal;
    process.exitCode = 128 + constants.signals[interrupted];
    if (!workerPid) return;
    signalGroup(workerPid, 'SIGTERM');
    killLater();
  };

  /** Stops what the worker left behind: nothing may use the folder when it is removed. */
  async function endGroup() {
    const deadline = performance.now() + stopTimeoutMs;
    while (signalGroup(workerPid, 'SIGKILL')) {
      if (performance.now() > deadline) throw new Error(`Group ${workerPid} is still running`);
      await delay(20);
    }
    workerPid = undefined;
  }

  async function runWorker(job, dir) {
    mkdirSync(dir);
    const child = spawn(process.execPath, [...worker, JSON.stringify(job), dir], {
      cwd: backend,
      detached: true,
      // Only what Node needs, and a TMPDIR of its own for the cache of the loader
      env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: dir },
      // The request logs of the application go to stdout
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    workerPid = child.pid;
    let result;
    child.on('message', (message) => {
      result = message;
    });
    child.once('disconnect', killLater);
    try {
      if (workerPid) log(`Worker process: ${workerPid}`);
      // A message can still be in the channel when the process has exited
      const [[code, signal]] = await Promise.all([once(child, 'exit'), once(child, 'disconnect')]);
      if (interrupted) throw new Error(`Interrupted by ${interrupted}`);
      if (code !== 0 || !result) throw new Error(`Worker exited with ${signal ?? code}`);
      return result;
    } finally {
      if (workerPid) await endGroup();
      clearTimeout(killTimer);
      killTimer = undefined;
    }
  }

  for (const signal of SIGNALS) process.on(signal, interrupt);
  try {
    const dir = createWorkFolder();
    try {
      log(`Working folder, removed at the end: ${dir}`);
      const results = [];
      for (const [index, job] of jobs.entries()) {
        if (interrupted) throw new Error(`Interrupted by ${interrupted}`);
        results.push(await runWorker(job, join(dir, String(index))));
      }
      return results;
    } finally {
      if (workerPid) log(`Folder kept, a process still uses it: ${dir}`);
      else rmSync(dir, { recursive: true, force: true });
    }
  } finally {
    for (const signal of SIGNALS) process.off(signal, interrupt);
  }
}
