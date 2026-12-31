import { Worker } from 'node:worker_threads';
import { onTestFinished } from 'vitest';
import { TEST_DATABASE_PATH } from './testDatabase';

const HOLD_MS = 200;

/**
 * Another writer, on its own SQLite connection and thread: it runs the statement, says so while
 * it still holds the write lock, then ends its transaction with `end`. A second connection in
 * this thread would not do: better-sqlite3 waits for the lock synchronously, so the first one
 * could never release it. The worker is stopped when the test ends, whatever its result.
 */
export async function otherWriter(
  sql: string,
  values: (string | number)[],
  end: 'COMMIT' | 'ROLLBACK',
): Promise<void> {
  const worker = new Worker(
    `const { parentPort, workerData } = require('node:worker_threads');
     const db = require('better-sqlite3')(workerData.path);
     db.exec('BEGIN IMMEDIATE');
     db.prepare(workerData.sql).run(...workerData.values);
     parentPort.postMessage('locked');
     Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, workerData.holdMs);
     db.exec(workerData.end);
     db.close();`,
    { eval: true, workerData: { path: TEST_DATABASE_PATH, sql, values, end, holdMs: HOLD_MS } },
  );
  onTestFinished(async () => {
    await worker.terminate();
  });
  await new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
  });
}
