import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { assertNoPendingRestore, markRestorePending, RecoveryRequired } from './restoreGuard';

let dir: string;
let db: string;
let marker: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carta.'));
  db = path.join(dir, 'private.db');
  marker = db + '.restore-pending';
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true });
});

it('permits a new database only in an accessible directory with no marker', () => {
  assertNoPendingRestore(db);
  expect(fs.readdirSync(dir)).toEqual([]);
  expect(() => assertNoPendingRestore(path.join(dir, 'missing', 'db'))).toThrow(RecoveryRequired);
  vi.spyOn(fs, 'lstatSync').mockImplementationOnce(() => {
    throw new Error('private');
  });
  expect(() => assertNoPendingRestore(db)).toThrow(RecoveryRequired);
});

it.each(['file', 'dangling link', 'directory'])('preserves a preexisting %s', (type) => {
  if (type === 'file') fs.writeFileSync(marker, 'private');
  if (type === 'dangling link') fs.symlinkSync('missing', marker);
  if (type === 'directory') fs.mkdirSync(marker);
  const original = fs.lstatSync(marker);
  expect(() => assertNoPendingRestore(db)).toThrow(RecoveryRequired);
  expect(() => markRestorePending(db)).toThrow(RecoveryRequired);
  expect(fs.lstatSync(marker)).toEqual(original);
});

it.each([true, false])('checks the effect of failed creation (created: %s)', (created) => {
  const mkdir = fs.mkdirSync;
  vi.spyOn(fs, 'mkdirSync').mockImplementationOnce(() => {
    if (created) mkdir(marker);
    throw new Error('private');
  });
  expect(() => markRestorePending(db)).toThrow(
    created ? 'Restore recovery required' : 'Cannot create the restore marker',
  );
  expect(fs.existsSync(marker)).toBe(created);
});

it('never recursively removes a marker that gained contents', () => {
  const release = markRestorePending(db);
  fs.writeFileSync(path.join(marker, 'unexpected'), 'private');
  expect(release).toThrow(RecoveryRequired);
  expect(fs.readdirSync(marker)).toEqual(['unexpected']);
});

it('accepts a failed removal only if the marker is gone', () => {
  const release = markRestorePending(db);
  const remove = fs.rmdirSync;
  vi.spyOn(fs, 'rmdirSync').mockImplementationOnce(() => {
    remove(marker);
    throw new Error('private');
  });
  release();
  assertNoPendingRestore(db);
});
