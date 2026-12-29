import { ConflictError, HttpError } from '../errors';

// One backend process owns the SQLite file and uploads. Close admission before
// taking each snapshot of the work to drain, so new arrivals cannot starve it.
type Phase = 'open' | 'preparing' | 'switching' | 'retaining';
let recoveryArchive: string | undefined;
let phase: Phase = 'open';
const writes = new Set<Promise<void>>();
const reads = new Set<Promise<void>>();

function enter(active: Set<Promise<void>>): () => void {
  let finish!: () => void;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  active.add(done);
  return () => {
    active.delete(done);
    finish();
  };
}

export function restoreInProgress(): boolean {
  return phase !== 'open';
}

export function writesPaused(): boolean {
  return phase === 'preparing' || phase === 'switching';
}

export async function withRestore<T>(
  restore: () => Promise<T>,
  afterReconnect?: (result: T) => Promise<void>,
): Promise<T> {
  if (restoreInProgress()) throw new ConflictError('errors.restoreInProgress');
  phase = 'preparing';
  try {
    await Promise.all(writes);
    const result = await restore();
    // Keep competing backups out while ordinary traffic resumes on the new database.
    if (afterReconnect && !recoveryArchive) {
      phase = 'retaining';
      await afterReconnect(result);
    }
    return result;
  } finally {
    if (!recoveryArchive) phase = 'open';
  }
}

export async function beginSwitch(): Promise<void> {
  phase = 'switching';
  await Promise.all(reads);
}

// If recovery itself failed, only an operator can check the files and restart.
export function requireRecovery(zipPath: string): void {
  phase = 'switching';
  recoveryArchive = zipPath;
}

export function needsRecovery(zipPath: string): boolean {
  return recoveryArchive === zipPath;
}

/** Includes queued jobs and incidental writes on reads, such as token usage. */
export function tryWrite<T>(work: () => Promise<T>): Promise<T> | undefined {
  const finish = beginAccess('write');
  if (finish) return Promise.resolve().then(work).finally(finish);
}

export function beginAccess(mode: 'read' | 'write'): (() => void) | undefined {
  if (mode === 'read') return phase === 'switching' ? undefined : enter(reads);
  return writesPaused() ? undefined : enter(writes);
}

export function requireAccess(mode: 'read' | 'write'): () => void {
  const finish = beginAccess(mode);
  if (!finish) throw new HttpError(503, 'errors.restoreMaintenance');
  return finish;
}
