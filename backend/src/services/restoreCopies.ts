import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RestoreCopySchemas } from './restoreCopySchemas';
import {
  candidate,
  copySequence,
  removeCopy,
  sameCopy,
  unchanged,
  type RestoreCopy,
} from './restoreCopyFiles';

export {
  fileTimestamp,
  publishRestoreCopy,
  SQLITE_SIDE_FILE_SUFFIXES,
  type RestoreCopy,
} from './restoreCopyFiles';

const KEEP = 10;
const stat = (file: string) => fs.lstatSync(file, { bigint: true });

function checkAlias(source: string, alias: string, first: fs.BigIntStats): void {
  fs.linkSync(source, alias);
  try {
    for (const file of [source, alias]) {
      const linked = stat(file);
      if (linked.nlink !== 2n || linked.ino !== first.ino || linked.dev !== first.dev)
        throw new Error('Unreliable link metadata.');
    }
  } finally {
    fs.unlinkSync(alias);
  }
}

// Some shares report one link even for two names. Probe only an empty
// scratch file, after reconnect. Failure disables deletion, never restore.
function checkLinkCounts(dir: string): void {
  const folder = fs.mkdtempSync(path.join(dir, '.link-check-'));
  const source = path.join(folder, 'source.db');
  const alias = path.join(folder, 'alias.db');
  try {
    fs.writeFileSync(source, '', { flag: 'wx' });
    try {
      const first = stat(source);
      if (!first.ino || first.nlink !== 1n) throw new Error('Invalid initial link count.');
      checkAlias(source, alias, first);
      if (stat(source).nlink !== 1n) throw new Error('Invalid final link count.');
    } finally {
      fs.unlinkSync(source);
    }
  } finally {
    fs.rmdirSync(folder);
  }
}

async function inspect(copy: RestoreCopy, schemas: RestoreCopySchemas): Promise<boolean> {
  const { file, stat } = copy;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carta-restore-check-'));
  const duplicate = path.join(dir, 'copy.db');
  try {
    await fs.promises.copyFile(
      file,
      duplicate,
      fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL,
    );
    fs.chmodSync(duplicate, 0o600);
    return schemas.accepts(duplicate, stat.size);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}

function orderedEntries(dir: string): string[] {
  // Strip both extensions so that the original precedes suffix -000001.
  const entries = new Map<string, string>();
  for (const name of fs.readdirSync(dir)) {
    if (copySequence(name) === undefined) continue;
    const stem = name.slice(0, name.lastIndexOf('.'));
    if (entries.has(stem)) throw new Error('Ambiguous pre-restore order.');
    entries.set(stem, path.join(dir, name));
  }
  return [...entries.keys()]
    .sort()
    .reverse()
    .map((stem) => entries.get(stem)!);
}

async function validCopies(entries: string[], device: bigint): Promise<RestoreCopy[]> {
  const valid: RestoreCopy[] = [];
  const identities = new Set<bigint>();
  const schemas = new RestoreCopySchemas();
  try {
    for (const entry of entries) {
      const copy = candidate(entry);
      if (!copy || copy.stat.dev !== device) continue;
      // Two supposedly standalone names on this device must never alias.
      if (identities.has(copy.stat.ino)) throw new Error('Ambiguous pre-restore identity.');
      identities.add(copy.stat.ino);
      if (await inspect(copy, schemas)) valid.push(copy);
    }
  } finally {
    schemas.close();
  }
  if (valid.length !== entries.length)
    console.warn('Pre-restore retention skipped questionable copies.');
  return valid;
}

async function prune(current: RestoreCopy): Promise<void> {
  const dir = path.dirname(path.dirname(current.file));
  if (!stat(dir).isDirectory()) throw new Error('Invalid pre-restore directory.');
  const entries = orderedEntries(dir);
  if (entries.length <= KEEP) return;
  try {
    checkLinkCounts(dir);
  } catch {
    console.warn('Pre-restore retention skipped. Cannot verify hard link counts.');
    return;
  }
  const root = stat(dir);
  const copies = await validCopies(entries, root.dev);
  if (copies.length <= KEEP) return;
  // A clock reversal or an unexpected change to the rollback source warrants
  // keeping extra copies. Recheck identities before deleting anything.
  if (!copies.slice(0, KEEP).some(({ file }) => file === current.file) || !sameCopy(current))
    throw new Error('Unexpected rollback copy.');
  if (!unchanged(root, stat(dir)) || !copies.every(sameCopy))
    throw new Error('Pre-restore copies changed.');
  for (const copy of copies.slice(KEEP).reverse()) removeCopy(copy);
}

/** A committed restore cannot fail because of housekeeping. */
export async function retainRestoreCopies(current: RestoreCopy): Promise<void> {
  try {
    await prune(current);
  } catch {
    console.warn('Pre-restore retention failed. Check the backups directory.');
  }
}
