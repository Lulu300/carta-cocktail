import fs from 'node:fs';
import path from 'node:path';
import { resolveDatabasePath } from '../lib/databasePath';

export class RecoveryRequired extends Error {
  constructor() {
    super(
      'Restore recovery required. Keep both volumes offline and follow docs/operations.md before restarting.',
    );
  }
}

// The database itself can be absent or replaced. Never follow a marker link
// or interpret an unreadable directory as permission to open SQLite.
export function assertNoPendingRestore(dbPath = resolveDatabasePath()): void {
  try {
    if (
      fs.statSync(path.dirname(dbPath)).isDirectory() &&
      !fs.lstatSync(dbPath + '.restore-pending', { throwIfNoEntry: false })
    )
      return;
  } catch {
    // Filesystem errors can contain private paths.
  }
  throw new RecoveryRequired();
}

/** Exclusive to the single backend. Only release after a confirmed reconnect. */
export function markRestorePending(dbPath: string): () => void {
  const marker = dbPath + '.restore-pending';
  try {
    fs.mkdirSync(marker, 0o700);
  } catch {
    assertNoPendingRestore(dbPath);
    throw new Error('Cannot create the restore marker. Check database directory permissions.');
  }
  try {
    if (!fs.lstatSync(marker).isDirectory() || fs.readdirSync(marker).length)
      throw new RecoveryRequired();
  } catch {
    throw new RecoveryRequired();
  }

  return () => {
    try {
      fs.rmdirSync(marker);
    } catch {
      // A reported failure can follow an effective removal. Never undo
      // the reconnected pair because of the outcome of this last step.
    }
    assertNoPendingRestore(dbPath);
  };
}
