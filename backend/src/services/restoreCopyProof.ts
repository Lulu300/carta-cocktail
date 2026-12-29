import { createHash, createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MANAGED_SUFFIX = '.v1.copy';
export const PROOF_NAME = /^owner-([a-f0-9]{32})-[a-f0-9]{64}$/;

export class RestoreLinkError extends Error {
  constructor(object: 'new copy' | 'installation key') {
    super(`Pre-restore copy failed before replacement. Multiple links reported for the ${object}.`);
  }
}

type CopyRole = 'new copy' | 'original' | 'duplicate';
type PayloadRole = CopyRole | 'source';

export function checkPayload(info: fs.BigIntStats, role: PayloadRole): void {
  if (!info.isFile()) throw new Error('Invalid restore payload.');
  if (info.nlink > 1n) {
    if (role === 'new copy') throw new RestoreLinkError('new copy');
    if (role === 'original' || role === 'duplicate') throw new Error('Unexpected restore link.');
  }
}

// Bounded memory even for a database larger than the ZIP import limit.
// Never open a link, directory or device as a payload.
function digest(file: string, role: PayloadRole): string {
  checkPayload(fs.lstatSync(file, { bigint: true }), role);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    checkPayload(fs.fstatSync(fd, { bigint: true }), role);
    const buffer = Buffer.allocUnsafe(128 * 1024);
    const hash = createHash('sha256');
    for (;;) {
      const size = fs.readSync(fd, buffer);
      if (!size) return hash.digest('hex');
      hash.update(buffer.subarray(0, size));
    }
  } finally {
    fs.closeSync(fd);
  }
}

// Keep this key alongside the database, outside the replaced file, backup
// exports and session credentials. Only a new publication may create it.
// The checksum detects partial or damaged records, not a hostile writer.
function installationKey(folder: string, use: 'create' | 'confirm' | 'retention'): Buffer {
  const file = path.join(path.dirname(path.dirname(folder)), '.carta-restore.key');
  const existing = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (use === 'create' && !existing) {
    const key = randomBytes(32);
    const bytes = Buffer.concat([key, createHash('sha256').update(key).digest()]);
    fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600, flush: true });
  }
  checkKey(existing ?? fs.lstatSync(file, { bigint: true }), use !== 'retention');
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    checkKey(fs.fstatSync(fd, { bigint: true }), use !== 'retention');
    const bytes = Buffer.alloc(64);
    if (fs.readSync(fd, bytes) !== bytes.length) throw new Error('Incomplete restore identity.');
    const key = bytes.subarray(0, 32);
    if (!createHash('sha256').update(key).digest().equals(bytes.subarray(32)))
      throw new Error('Damaged restore identity.');
    return key;
  } finally {
    fs.closeSync(fd);
  }
}

function checkKey(info: fs.BigIntStats, publishing: boolean): void {
  if (!info.isFile()) throw new Error('Invalid restore identity.');
  if (info.nlink > 1n) {
    if (publishing) throw new RestoreLinkError('installation key');
    throw new Error('Unexpected restore link.');
  }
  if (info.size !== 64n) throw new Error('Invalid restore identity.');
}

// Inodes and timestamps may change across mounts even with identical bytes.
// Authenticate the reserved path and contents independently of those signals.
function receipt(folder: string, key: Buffer, id: string, hash: string): string {
  const tag = createHmac('sha256', key)
    .update(JSON.stringify(['carta/pre-restore/v1', id, path.basename(folder), hash]))
    .digest('hex');
  return `owner-${id}-${tag}`;
}

export function recordOwnership(folder: string, file: string, source: string): string {
  const hash = digest(source, 'source');
  if (digest(file, 'new copy') !== hash) throw new Error('Restore copy differs from source.');
  const name = receipt(
    folder,
    installationKey(folder, 'create'),
    randomBytes(16).toString('hex'),
    hash,
  );
  // An empty directory cannot be hard-linked as an ordinary file. This
  // record alone never publishes anything: complete/ must be created last.
  fs.mkdirSync(path.join(folder, name), 0o700);
  return name;
}

export function ownsPayload(folder: string, name: string, bytes: string, role: CopyRole): boolean {
  const match = PROOF_NAME.exec(name);
  if (!match) return false;
  const key = installationKey(folder, role === 'new copy' ? 'confirm' : 'retention');
  return name === receipt(folder, key, match[1], digest(bytes, role));
}
