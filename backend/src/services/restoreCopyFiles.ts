import fs from 'node:fs';
import path from 'node:path';

export const SQLITE_SIDE_FILE_SUFFIXES = ['-wal', '-shm', '-journal'];
const COPY_NAME =
  /^pre-restore-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(\d{3})(?:-(\d{6}))?\.(?:db|copy)$/;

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

function hasJournal(file: string): boolean {
  return SQLITE_SIDE_FILE_SUFFIXES.some((suffix) =>
    fs.lstatSync(file + suffix, { throwIfNoEntry: false }),
  );
}

const PAYLOAD = 'copy.db';
const MARKER = 'complete';
const stat = (file: string) => fs.lstatSync(file, { bigint: true });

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
    if (hasJournal(stem + '.db') || fs.lstatSync(stem + '.db', { throwIfNoEntry: false })) continue;
    try {
      fs.mkdirSync(stem + '.copy', 0o700);
      return stem + '.copy';
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error('No free pre-restore copy name.');
}

interface Generation {
  dir: fs.BigIntStats;
  marker: fs.BigIntStats;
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
  if (!root.isDirectory() || !contents(dir, [PAYLOAD, MARKER])) return;
  const marker = path.join(dir, MARKER);
  const completed = stat(marker);
  if (completed.isDirectory() && contents(marker, [])) return { dir: root, marker: completed };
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
    fs.copyFileSync(dbPath, file, fs.constants.COPYFILE_EXCL);
    const payload = stat(file);
    if (
      !payload.isFile() ||
      !payload.size ||
      payload.size !== stat(dbPath).size ||
      !contents(folder, [PAYLOAD])
    )
      throw new Error('Incomplete pre-restore copy.');
    fs.mkdirSync(path.join(folder, MARKER), 0o700);
    const generation = generationAt(folder);
    if (!generation || !unchanged(payload, stat(file)))
      throw new Error('Invalid pre-restore copy.');
    return { file, stat: payload, generation };
  } catch {
    // The HTTP error handler logs the exception. Keep private paths out of it.
    throw new Error('Pre-restore copy failed before replacement. Check the backups directory.');
  }
}

function standalone(file: string): fs.BigIntStats | undefined {
  const value = stat(file);
  if (
    value.isFile() &&
    value.nlink === 1n &&
    value.ino !== 0n &&
    value.size > 0n &&
    !hasJournal(file)
  )
    return value;
}

export function candidate(entry: string): RestoreCopy | undefined {
  const grouped = entry.endsWith('.copy');
  const generation = grouped ? generationAt(entry) : undefined;
  if (grouped && (!generation?.dir.ino || !generation.marker.ino)) return;
  const file = grouped ? path.join(entry, PAYLOAD) : entry;
  const payload = standalone(file);
  if (payload) return { file, stat: payload, generation };
}

function sameNode(a: fs.BigIntStats, b: fs.BigIntStats): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

export function unchanged(a: fs.BigIntStats, b: fs.BigIntStats): boolean {
  return sameNode(a, b) && a.ctimeNs === b.ctimeNs && a.size === b.size;
}

export function sameCopy(copy: RestoreCopy): boolean {
  if (copy.generation) {
    const current = generationAt(path.dirname(copy.file));
    if (
      !current ||
      !unchanged(copy.generation.dir, current.dir) ||
      !unchanged(copy.generation.marker, current.marker)
    )
      return false;
  }
  const payload = standalone(copy.file);
  return !!payload && unchanged(copy.stat, payload);
}

export function removeCopy(copy: RestoreCopy): void {
  if (!sameCopy(copy)) throw new Error('Pre-restore copy changed.');
  const folder = path.dirname(copy.file);
  if (copy.generation) {
    // Withdraw the marker first. A failed unlink leaves an incomplete,
    // protected generation. Never recursively remove a discovered directory.
    fs.rmdirSync(path.join(folder, MARKER));
    const dir = stat(folder);
    if (!dir.isDirectory() || !sameNode(copy.generation.dir, dir) || !contents(folder, [PAYLOAD]))
      throw new Error('Pre-restore directory changed.');
    const payload = standalone(copy.file);
    if (!payload || !unchanged(copy.stat, payload)) throw new Error('Pre-restore payload changed.');
  }
  fs.unlinkSync(copy.file);
  if (copy.generation) fs.rmdirSync(folder);
}
