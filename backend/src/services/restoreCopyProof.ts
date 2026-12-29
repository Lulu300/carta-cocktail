import { createHash, createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config';

export const MANAGED_SUFFIX = '.v1.copy';
export const PROOF_NAME = /^owner-([a-f0-9]{32})-[a-f0-9]{64}$/;

// Bounded memory even for a database larger than the ZIP import limit.
// Never open a link, directory or device as a payload.
export function digest(file: string): string {
  if (!fs.lstatSync(file, { bigint: true }).isFile()) throw new Error('Invalid restore payload.');
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error('Invalid restore payload.');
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

// One immutable receipt per exclusive reservation. It travels with the
// generation but cannot authorize a different name, file or set of bytes.
// Derive a purpose-specific key. Secret rotation leaves old receipts untrusted.
function receipt(
  folder: string,
  dir: fs.BigIntStats,
  payload: fs.BigIntStats,
  id: string,
  hash: string,
): string {
  const key = createHmac('sha256', config.jwtSecret).update('carta/pre-restore/v1').digest();
  const identity = [
    id,
    path.basename(folder),
    dir.ino,
    dir.birthtimeNs,
    payload.ino,
    payload.ctimeNs,
    payload.size,
    hash,
  ];
  const tag = createHmac('sha256', key)
    .update(JSON.stringify(identity.map(String)))
    .digest('hex');
  return `owner-${id}-${tag}`;
}

export function recordOwnership(
  folder: string,
  file: string,
  payload: fs.BigIntStats,
  source: string,
): { name: string; hash: string } {
  const hash = digest(source);
  if (digest(file) !== hash) throw new Error('Restore copy differs from source.');
  const name = receipt(
    folder,
    fs.lstatSync(folder, { bigint: true }),
    payload,
    randomBytes(16).toString('hex'),
    hash,
  );
  // An empty directory cannot be hard-linked as an ordinary file. This
  // record alone never publishes anything: complete/ must be created last.
  fs.mkdirSync(path.join(folder, name), 0o700);
  return { name, hash };
}

export function ownsPayload(
  folder: string,
  dir: fs.BigIntStats,
  payload: fs.BigIntStats,
  name: string,
  bytes: string,
): boolean {
  const match = PROOF_NAME.exec(name);
  return !!match && name === receipt(folder, dir, payload, match[1], digest(bytes));
}
