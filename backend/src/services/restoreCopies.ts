import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RestoreCopySchemas } from './restoreCopySchemas';
import { checkPayload, MANAGED_SUFFIX } from './restoreCopyProof';
import {
  candidate,
  eligibleName,
  openedIdentity,
  removeCopy,
  sameCopy,
  stat,
  unchanged,
  verifiedBytes,
  type RestoreCopy,
} from './restoreCopyFiles';

export {
  fileTimestamp,
  publishRestoreCopy,
  SQLITE_SIDE_FILE_SUFFIXES,
  type RestoreCopy,
} from './restoreCopyFiles';

const KEEP = 10;
function probeStat(file: string, first: fs.BigIntStats): fs.BigIntStats {
  const current = stat(file);
  if (
    !current.isFile() ||
    current.size !== 0n ||
    current.ino !== first.ino ||
    current.dev !== first.dev ||
    current.birthtimeNs !== first.birthtimeNs
  )
    throw new Error('Unexpected probe file.');
  return current;
}

function finishProbe(folder: string, source: string, first: fs.BigIntStats): bigint {
  const final = probeStat(source, first);
  fs.unlinkSync(source);
  fs.rmdirSync(folder);
  return final.nlink;
}

// A successful probe is one prerequisite for the reserved historical
// names. A contradictory identity leaves the uncertain scratch object alone.
function checkLinkCounts(dir: string): void {
  const folder = fs.mkdtempSync(path.join(dir, '.link-check-'));
  const source = path.join(folder, 'source.db');
  const alias = path.join(folder, 'alias.db');
  fs.writeFileSync(source, '', { flag: 'wx' });
  const first = stat(source);
  if (!first.isFile() || !first.ino) throw new Error('Invalid link check file.');
  try {
    if (first.nlink !== 1n) throw new Error('Invalid initial link count.');
    fs.linkSync(source, alias);
  } catch (error) {
    finishProbe(folder, source, first);
    throw error;
  }
  const original = probeStat(source, first);
  const linked = probeStat(alias, first);
  fs.unlinkSync(alias);
  const final = finishProbe(folder, source, first);
  if (original.nlink !== 2n || linked.nlink !== 2n || final !== 1n)
    throw new Error('Unreliable link metadata.');
}

async function inspect(copy: RestoreCopy, schemas: RestoreCopySchemas): Promise<boolean> {
  const { file } = copy;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carta-restore-check-'));
  const duplicate = path.join(dir, 'copy.db');
  try {
    await fs.promises.copyFile(
      file,
      duplicate,
      fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL,
    );
    checkPayload(stat(duplicate), 'duplicate');
    fs.chmodSync(duplicate, 0o600);
    return verifiedBytes(copy, duplicate) && schemas.accepts(duplicate, copy.stat.size);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}

function eligibleEntries(dir: string): string[] {
  let names = fs.readdirSync(dir).filter(eligibleName);
  if (names.length <= KEEP) return [];
  if (names.some((name) => !name.endsWith(MANAGED_SUFFIX))) {
    try {
      // Do not reconsider a rejected flat file just because another one
      // qualified for the volume probe.
      names = names.filter(
        (name) => name.endsWith(MANAGED_SUFFIX) || candidate(path.join(dir, name)),
      );
      if (!names.some((name) => name.endsWith('.db')))
        throw new Error('No verifiable historical file.');
      checkLinkCounts(dir);
    } catch {
      console.warn('Pre-restore retention skipped unverified historical copies.');
      names = names.filter((name) => name.endsWith(MANAGED_SUFFIX));
    }
  }
  return names.map((name) => path.join(dir, name));
}

// A manual file or incomplete generation can expose an alias even when
// the server reports one link. Zero means no usable inode, not an alias.
function visibleAliases(dir: string, device: bigint) {
  const seen = new Set<bigint>();
  const aliases = new Set<bigint>();
  const linked = new Set<string>();
  for (const name of fs.readdirSync(dir)) {
    const entry = path.join(dir, name);
    const root = stat(entry);
    const info =
      root.isDirectory() && name.endsWith('.copy')
        ? fs.lstatSync(path.join(entry, 'copy.db'), { bigint: true, throwIfNoEntry: false })
        : root;
    if (!info?.isFile() || info.dev !== device) continue;
    // A multiple count can disappear on the next lookup, even with no inode.
    if (info.nlink > 1n) linked.add(entry);
    if (!info.ino) continue;
    if (seen.has(info.ino)) aliases.add(info.ino);
    seen.add(info.ino);
  }
  return { aliases, linked };
}

async function validCopies(entries: string[], dir: string, device: bigint): Promise<RestoreCopy[]> {
  const valid = new Map<string, RestoreCopy>();
  const { aliases, linked } = visibleAliases(dir, device);
  const schemas = new RestoreCopySchemas();
  try {
    for (const entry of entries) {
      const copy = candidate(entry);
      if (!copy || copy.stat.dev !== device || linked.has(entry)) continue;
      if (aliases.has(copy.stat.ino)) throw new Error('Ambiguous pre-restore identity.');
      openedIdentity(copy);
      if (!(await inspect(copy, schemas))) continue;
      const stem = path.basename(entry).split('.')[0];
      if (valid.has(stem)) throw new Error('Ambiguous pre-restore order.');
      valid.set(stem, copy);
    }
  } finally {
    schemas.close();
  }
  if (valid.size !== entries.length)
    console.warn('Pre-restore retention skipped questionable copies.');
  return [...valid.keys()]
    .sort()
    .reverse()
    .map((stem) => valid.get(stem)!);
}

async function prune(current: RestoreCopy): Promise<void> {
  const dir = path.dirname(path.dirname(current.file));
  if (!stat(dir).isDirectory()) throw new Error('Invalid pre-restore directory.');
  const entries = eligibleEntries(dir);
  if (entries.length <= KEEP) return;
  if (!sameCopy(current)) throw new Error('Unexpected rollback copy.');
  const root = stat(dir);
  const copies = await validCopies(entries, dir, root.dev);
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
