import fs from 'node:fs';
import path from 'node:path';
import {
  checkPayload,
  MANAGED_SUFFIX,
  ownsPayload,
  PROOF_NAME,
  recordOwnership,
  RestoreLinkError,
} from './restoreCopyProof';

export const SQLITE_SIDE_FILE_SUFFIXES = ['-wal', '-shm', '-journal'];
const COPY_NAME =
  /^pre-restore-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(\d{3})(?:-(\d{6}))?\.(?:db|copy|v1\.copy)$/;

/** `20261011-153700123`: sortable, and readable in the backups folder. */
export function fileTimestamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:.Z]/g, '')
    .replace('T', '-');
}

export function copySequence(name: string): number | undefined {
  const match = COPY_NAME.exec(name);
  if (!match) return;
  const [, year, month, day, hour, minute, second, ms, sequence] = match;
  if (year === '0000' || sequence === '000000') return;
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}.${ms}Z`);
  // Date normalizes February 30 and 24:00. Neither can come from fileTimestamp.
  if (Number.isFinite(date.getTime()) && name.startsWith(`pre-restore-${fileTimestamp(date)}`))
    return Number(sequence ?? 0);
}

// Private prototypes and manual suffixes still occupy their slot, but only
// the unsuffixed flat file was ever an automatic historical backup.
export function eligibleName(name: string): boolean {
  const sequence = copySequence(name);
  return (
    sequence !== undefined &&
    (name.endsWith(MANAGED_SUFFIX) || (name.endsWith('.db') && sequence === 0))
  );
}

function hasJournal(file: string): boolean {
  return SQLITE_SIDE_FILE_SUFFIXES.some((suffix) =>
    fs.lstatSync(file + suffix, { throwIfNoEntry: false }),
  );
}

const PAYLOAD = 'copy.db';
const MARKER = 'complete';
export const stat = (file: string) => fs.lstatSync(file, { bigint: true });

function reserve(dir: string, stamp: string): string {
  const prefix = `pre-restore-${stamp}`;
  // Share the sequence with historical files and never reuse an interrupted slot.
  let next = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.startsWith(prefix)) continue;
    const sequence = copySequence(name);
    if (sequence !== undefined) next = Math.max(next, sequence + 1);
  }
  for (; next <= 999999; next++) {
    const suffix = next ? `-${String(next).padStart(6, '0')}` : '';
    const stem = path.join(dir, prefix + suffix);
    if (
      hasJournal(stem + '.db') ||
      ['.db', '.copy'].some((ext) => fs.lstatSync(stem + ext, { throwIfNoEntry: false }))
    )
      continue;
    try {
      fs.mkdirSync(stem + MANAGED_SUFFIX, 0o700);
      return stem + MANAGED_SUFFIX;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error('No free pre-restore copy name.');
}

interface Generation {
  dir: fs.BigIntStats;
  marker: fs.BigIntStats;
  proof: { name: string; stat: fs.BigIntStats };
}

export interface RestoreCopy {
  file: string;
  stat: fs.BigIntStats;
  generation?: Generation;
}

function contents(dir: string, expected: string[]): boolean {
  const names = fs.readdirSync(dir);
  return names.length === expected.length && expected.every((name) => names.includes(name));
}

function generationAt(dir: string): Generation | undefined {
  const root = stat(dir);
  if (!root.isDirectory()) return;
  const name = fs.readdirSync(dir).find((entry) => PROOF_NAME.test(entry));
  if (!name || !contents(dir, [PAYLOAD, MARKER, name])) return;
  const receipt = path.join(dir, name);
  const info = stat(receipt);
  if (!info.isDirectory() || !contents(receipt, [])) return;
  const marker = path.join(dir, MARKER);
  const completed = stat(marker);
  if (completed.isDirectory() && contents(marker, []))
    return { dir: root, marker: completed, proof: { name, stat: info } };
}

function copyPayload(dbPath: string, folder: string, file: string): void {
  fs.copyFileSync(dbPath, file, fs.constants.COPYFILE_EXCL);
  const payload = stat(file);
  checkPayload(payload, 'new copy');
  if (!payload.size || payload.size !== stat(dbPath).size || !contents(folder, [PAYLOAD]))
    throw new Error('Incomplete pre-restore copy.');
}

function sameGeneration(folder: string, generation: Generation): boolean {
  const current = generationAt(folder);
  return (
    !!current &&
    current.proof.name === generation.proof.name &&
    unchanged(generation.proof.stat, current.proof.stat) &&
    unchanged(generation.dir, current.dir) &&
    unchanged(generation.marker, current.marker)
  );
}

// On a late link signal, retire only our own empty publication marker.
// Never remove the suspect payload, key, receipt or an unfamiliar entry.
function revokeMarker(folder: string, generation: Generation): void {
  try {
    if (!sameGeneration(folder, generation)) throw new Error('Uncertain restore marker.');
    try {
      fs.rmdirSync(path.join(folder, MARKER));
    } catch {
      // Some providers allow creation but deny deletion. An extra entry
      // excludes the generation even after the contradictory signal clears.
      if (!sameGeneration(folder, generation)) throw new Error('Uncertain restore marker.');
      fs.mkdirSync(path.join(folder, 'rejected'), 0o700);
    }
  } catch {
    console.warn('Could not withdraw the pre-restore marker. Isolate the generation.');
  }
}

function confirmPublication(folder: string, file: string, generation: Generation): fs.BigIntStats {
  try {
    // The expected receipt binds the closed source hash. Recheck both
    // the key and the payload after the marker, before switching.
    if (!ownsPayload(folder, generation.proof.name, file, 'new copy'))
      throw new Error('Invalid pre-restore copy.');
    const payload = stat(file);
    checkPayload(payload, 'new copy');
    return payload;
  } catch (error) {
    if (error instanceof RestoreLinkError) revokeMarker(folder, generation);
    throw error;
  }
}

// Replacing a payload, even by a byte-identical copy, changes both the file
// and its directory. Corroborate a change in one with the other. An inode
// renumbering alone between imports is not a write.
const published = new Map<string, { file: string; directory: string }>();

function mutationTimes(info: fs.BigIntStats): string {
  return [info.mtimeNs, info.ctimeNs, info.birthtimeNs].join('/');
}

function replaced(file: string, payload: fs.BigIntStats, generation?: Generation): boolean {
  const original = published.get(file);
  return (
    !!original &&
    !!generation &&
    original.directory !== mutationTimes(generation.dir) &&
    original.file !== mutationTimes(payload)
  );
}

/** The live database is checkpointed and closed. Only the exclusive creation
 * of the empty marker publishes a generation. Leave ambiguous failures alone. */
export function publishRestoreCopy(dbPath: string, stamp: string): RestoreCopy {
  try {
    const dir = path.join(path.dirname(dbPath), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    if (!stat(dir).isDirectory()) throw new Error('Invalid pre-restore directory.');
    const folder = reserve(dir, stamp);
    const file = path.join(folder, PAYLOAD);
    copyPayload(dbPath, folder, file);
    const expected = recordOwnership(folder, file, dbPath);
    fs.mkdirSync(path.join(folder, MARKER), 0o700);
    const generation = generationAt(folder);
    if (generation?.proof.name !== expected) throw new Error('Invalid pre-restore copy.');
    const payload = confirmPublication(folder, file, generation);
    published.set(file, { file: mutationTimes(payload), directory: mutationTimes(generation.dir) });
    return { file, stat: payload, generation };
  } catch (error) {
    // The HTTP error handler logs the exception. Keep private paths out of it.
    if (error instanceof RestoreLinkError) throw error;
  }
  throw new Error('Pre-restore copy failed before replacement. Check the backups directory.');
}

function standalone(file: string, managed: boolean): fs.BigIntStats | undefined {
  const value = stat(file);
  if (
    value.isFile() &&
    (value.nlink === 1n || (managed && !(value.nlink > 1n))) &&
    (managed || value.ino) &&
    value.size > 0n &&
    !hasJournal(file)
  )
    return value;
}

export function candidate(entry: string): RestoreCopy | undefined {
  if (!eligibleName(path.basename(entry))) return;
  const grouped = entry.endsWith(MANAGED_SUFFIX);
  const generation = grouped ? generationAt(entry) : undefined;
  if (grouped && !generation) return;
  const file = grouped ? path.join(entry, PAYLOAD) : entry;
  const payload = standalone(file, grouped);
  if (!payload || replaced(file, payload, generation)) return;
  return { file, stat: payload, generation };
}

function sameNode(a: fs.BigIntStats, b: fs.BigIntStats): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

export function unchanged(a: fs.BigIntStats, b: fs.BigIntStats): boolean {
  return sameNode(a, b) && a.ctimeNs === b.ctimeNs && a.size === b.size;
}

export function verifiedBytes(copy: RestoreCopy, bytes: string): boolean {
  const generation = copy.generation;
  if (!generation) return true;
  const role = bytes === copy.file ? 'original' : 'duplicate';
  return ownsPayload(path.dirname(copy.file), generation.proof.name, bytes, role);
}

export function sameCopy(copy: RestoreCopy): boolean {
  if (copy.generation && !sameGeneration(path.dirname(copy.file), copy.generation)) return false;
  const payload = standalone(copy.file, !!copy.generation);
  return !!payload && unchanged(copy.stat, payload);
}

function withdraw(folder: string, generation: Generation): void {
  // Withdraw the marker first. A failed unlink leaves an incomplete,
  // protected generation. Never recursively remove a discovered directory.
  fs.rmdirSync(path.join(folder, MARKER));
  const dir = stat(folder);
  const proof = generation.proof;
  if (
    !dir.isDirectory() ||
    !sameNode(generation.dir, dir) ||
    !contents(folder, [PAYLOAD, proof.name])
  )
    throw new Error('Pre-restore directory changed.');
  if (!unchanged(proof.stat, stat(path.join(folder, proof.name))))
    throw new Error('Pre-restore receipt changed.');
}

// Compare two opened files across marker removal. Some providers change the
// directory lookup metadata as the marker appears or disappears.
export function openedIdentity(copy: RestoreCopy): fs.BigIntStats {
  const fd = fs.openSync(copy.file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const info = fs.fstatSync(fd, { bigint: true });
    checkPayload(info, 'original');
    if (!copy.generation && (info.nlink !== 1n || !unchanged(copy.stat, info)))
      throw new Error('Unverified historical copy.');
    return info;
  } finally {
    fs.closeSync(fd);
  }
}

export function removeCopy(copy: RestoreCopy): void {
  if (!sameCopy(copy) || !verifiedBytes(copy, copy.file))
    throw new Error('Pre-restore copy changed.');
  const folder = path.dirname(copy.file);
  const before = openedIdentity(copy);
  if (copy.generation) {
    withdraw(folder, copy.generation);
    if (
      !standalone(copy.file, true) ||
      !unchanged(before, openedIdentity(copy)) ||
      !verifiedBytes(copy, copy.file)
    )
      throw new Error('Pre-restore payload changed.');
  }
  fs.unlinkSync(copy.file);
  if (copy.generation) {
    published.delete(copy.file);
    fs.rmdirSync(path.join(folder, copy.generation.proof.name));
    fs.rmdirSync(folder);
  }
}
