import { fork } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { TEST_DATABASE_PATH } from './testDatabase';

const locks = {
  writer: 'BEGIN IMMEDIATE',
  reader: 'BEGIN; SELECT id FROM "User"',
  exclusive: 'BEGIN EXCLUSIVE',
};

// A different process owns the lock even while better-sqlite3 blocks the test thread.
// Only disconnecting the IPC channel can end this transaction.
if (process.argv[1] === __filename) {
  const db = new DatabaseSync(TEST_DATABASE_PATH);
  db.exec(locks[process.argv[2] as keyof typeof locks]);
  const ingredient = process.argv[3];
  if (ingredient) {
    db.prepare('INSERT INTO Ingredient (name, createdAt) VALUES (?, ?)').run(
      ingredient,
      Date.now(),
    );
  }
  process.once('disconnect', () => {
    if (!db.isTransaction) throw new Error('Lost the database lock before release');
    db.exec(process.argv[4] === 'commit' ? 'COMMIT' : 'ROLLBACK');
    db.close();
  });
  process.send?.(db.isTransaction);
}

/** Run between SQLite acquiring the lock and the child checking it again at release. */
export async function withDatabaseLock(
  lock: keyof typeof locks | { ingredient: string; finish: 'commit' | 'rollback' },
  run: () => Promise<void>,
) {
  const args = typeof lock === 'string' ? [lock] : ['writer', lock.ingredient, lock.finish];
  const child = fork(__filename, args, { execArgv: ['--import', 'tsx'] });
  const exited = once(child, 'exit').then(([code]) => {
    if (code !== 0) throw new Error('Database lock process failed');
  });
  try {
    const acquired = once(child, 'message').then(([held]) => held);
    const held = await Promise.race([acquired, exited]);
    if (held !== true) throw new Error('Could not acquire the database lock');
    await run();
  } finally {
    if (child.connected) child.disconnect();
    await exited;
  }
}
