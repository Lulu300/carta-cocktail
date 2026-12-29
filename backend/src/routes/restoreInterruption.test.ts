import { spawnSync } from 'node:child_process';
import { hash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PRISMA_DIR } from '../lib/databasePath';
import { withBackupArchive } from '../services/backupService';
import { candidate, verifiedBytes } from '../services/restoreCopyFiles';
import { getAuthToken, prisma, seedCocktail } from '../test/helpers';
import { jpegOfSize, uploadedFile, writeStoredPhoto } from '../test/images';
import { setupRestoreTests } from '../test/restore';
import type { Publication, RestoreState } from '../test/restoreChild';
import { TEST_DATABASE_PATH } from '../test/testDatabase';

setupRestoreTests();
let root: string;
const file = (...names: string[]) => path.join(root, ...names);
const database = () => file('private.db');
const marker = () => database() + '.restore-pending';
const uploads = () => file('uploads');
const backup = () => file('backups');
const keyName = '.carta-restore.key';
const photoPaths = (state: string) => [
  'same.jpg',
  state + '.jpg',
  'nested%2Fextra.jpg',
  'nested/extra.jpg',
];

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'carta.')));
  fs.mkdirSync(backup());
  const saved = await jpegOfSize(1024);
  const live = await sharp(saved).negate().jpeg().toBuffer();
  for (const state of ['B', 'A']) {
    const image =
      state === 'B' ? saved : Buffer.concat([live, Buffer.alloc(saved.length - live.length)]);
    fs.writeFileSync(file(state + '.jpeg'), image);
    fs.mkdirSync(uploadedFile('nested'), { recursive: true });
    for (const name of photoPaths(state)) await writeStoredPhoto(name, image);
    if (state === 'B') {
      await seedCocktail({ name: 'B', imagePath: 'same.jpg' });
      await seedCocktail({ name: 'Nested', imagePath: 'nested%2Fextra.jpg' });
      await withBackupArchive(new AbortController().signal, async (zip) => {
        fs.copyFileSync(zip, file('input.zip'));
      });
      fs.unlinkSync(uploadedFile('B.jpg'));
    }
  }
  await prisma.cocktail.updateMany({ where: { name: 'B' }, data: { name: 'A' } });
  await prisma.$disconnect();
  fs.copyFileSync(TEST_DATABASE_PATH, database());
  fs.cpSync(uploadedFile(''), uploads(), { recursive: true });
  // Only the real guard may run. Stop any unexpected command, including
  // a write probe, before it could launch migrations or touch the sandbox.
  fs.writeFileSync(
    file('node'),
    '#!/bin/sh\n[ "$1" = dist/scripts/migration-state.js ] && [ "$2" = --check-restore ] || exit 44\nexec "$NODE" --import tsx src/scripts/migration-state.ts --check-restore\n',
    { mode: 0o700 },
  );
  for (const tool of ['npx', 'mktemp'])
    fs.writeFileSync(file(tool), '#!/bin/sh\nexit 44\n', { mode: 0o700 });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function inventory(dir: string) {
  const entries = fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .sort()
    .map((name) => {
      const entry = path.join(dir, name);
      return [
        name,
        fs.statSync(entry).isDirectory() ? null : hash('sha256', fs.readFileSync(entry)),
      ];
    });
  return hash('sha256', JSON.stringify(entries));
}

// candidate requires the exact empty marker and receipt directories and
// a standalone payload without journals. Never print key or receipt data.
function matchesPublication(dir: string, reference: Publication) {
  try {
    const copy = candidate(path.join(dir, 'backups', reference.name));
    if (!copy?.generation || !verifiedBytes(copy, copy.file)) return false;
    return (
      reference.source === reference.payload &&
      hash('sha256', fs.readFileSync(copy.file)) === reference.payload &&
      hash('sha256', fs.readFileSync(path.join(dir, keyName))) === reference.key &&
      hash('sha256', copy.generation.proof.name) === reference.receipt
    );
  } catch {
    return false;
  }
}

function expectPublication(reference: Publication | undefined) {
  if (reference) expect(matchesPublication(root, reference)).toBe(true);
  else {
    // Guarded starts also have pre-migration rotation probes.
    expect(fs.readdirSync(backup()).filter((name) => !name.startsWith('pre-migrate-'))).toEqual([]);
    for (const name of [keyName, 'publication.json'])
      expect(fs.lstatSync(file(name), { throwIfNoEntry: false })).toBeUndefined();
  }
}

function readPublication(): Publication {
  expect(fs.existsSync(file('publication.json'))).toBe(true);
  const reference: Publication = JSON.parse(fs.readFileSync(file('publication.json'), 'utf8'));
  expectPublication(reference);
  return reference;
}

function expectBothPhotoSets() {
  const folders = fs.readdirSync(uploads());
  for (const [state, prefix] of [
    ['A', '.pre-restore-'],
    ['B', '.restore-'],
  ]) {
    const reserved = folders.find((name) => name.startsWith(prefix));
    expect(reserved).toBeDefined();
    const photo = fs.readFileSync(file(state + '.jpeg'));
    for (const name of photoPaths(state)) {
      const locations = [file('uploads', name), file('uploads', reserved!, name)];
      const copies = locations.filter(
        (entry) => fs.existsSync(entry) && fs.readFileSync(entry).equals(photo),
      );
      expect(copies.length, state + ' ' + name).toBe(1);
    }
  }
}

function start(mode: string, point: string, extra: NodeJS.ProcessEnv = {}) {
  const relative = path.relative(PRISMA_DIR, database());
  const env = {
    ...process.env,
    TMPDIR: root,
    TSX_DISABLE_CACHE: '1',
    NODE: process.execPath,
    PATH: root + ':/usr/bin:/bin',
    DATABASE_URL:
      'file:' + (point === 'entrypoint' ? database() : relative) + '?connection_limit=1',
    UPLOAD_DIR: uploads(),
    SQLITE_WAL: String(mode === 'wal'),
    PORT: '0',
    RESTORE_TEST_POINT: point,
    OLD_SESSION: getAuthToken(),
    NEW_SESSION: getAuthToken(1, { tokenVersion: 1 }),
    ...extra,
  };
  const options = { env, timeout: 15000, killSignal: 'SIGKILL', encoding: 'utf8' } as const;
  const run =
    point === 'entrypoint'
      ? spawnSync('/bin/sh', ['docker-entrypoint.sh'], options)
      : spawnSync(
          process.execPath,
          [
            '--import',
            'tsx',
            ...(point === 'direct' ? [] : ['--import', './src/test/restoreChild.ts']),
            'src/index.ts',
          ],
          options,
        );
  if (run.error) throw run.error;
  const output = run.stdout + run.stderr;
  expect(output.includes('PRIVATE-SENTINEL') || output.includes(root)).toBe(false);
  return { ...run, output };
}

function expectClosed(mode: string, reference: Publication | undefined) {
  expect(fs.readdirSync(marker())).toEqual([]);
  fs.writeFileSync(database() + '.session-floor', '17\n');
  for (const suffix of ['', '-wal', '-shm']) {
    fs.writeFileSync(
      file('backups', 'pre-migrate-20260101-000000.db' + suffix),
      'previous' + suffix,
    );
  }
  const before = inventory(root);
  for (const point of ['direct', 'entrypoint', 'direct', 'entrypoint']) {
    const run = start(mode === 'wal' ? 'delete' : 'wal', point);
    expect(run.status, run.output).toBe(point === 'direct' ? 1 : 2);
    expect(run.output).toContain('Restore recovery required');
    expect(run.output).not.toMatch(/private.db|SQLite journal|API running|\[uploads\]/);
    expectPublication(reference);
    expect(inventory(root)).toEqual(before);
  }
}

function expectOpen(
  mode: string,
  state: RestoreState,
  reference: Publication,
  options: { siteName?: string; secret?: string } = {},
) {
  expect(fs.existsSync(marker())).toBe(false);
  expectPublication(reference);
  const copies = inventory(backup());
  const run = start(mode, 'restart', {
    JWT_SECRET: options.secret ?? process.env.JWT_SECRET,
    EXPECTED_STATE: state,
    EXPECTED_NAME: options.siteName ?? 'Test Carta',
    OLD_STATUS: state === 'A' ? 'valid' : 'revoked',
  });
  expect(run.status, run.output).toBe(0);
  expect(run.output).toContain('SQLite journal mode: ' + mode);
  expectPublication(reference);
  expect(inventory(backup())).toEqual(copies);
}

const stops = [
  'before database',
  'after database',
  'outgoing',
  'incoming',
  'before reconnect',
  'rollback',
  'before release',
];
const errors = [
  'ambiguous creation',
  'ambiguous database',
  'ambiguous outgoing',
  'ambiguous incoming',
  'ambiguous rollback',
  'release refused',
  'rollback corruption',
  'rollback journal',
];

describe.each(['wal', 'delete'])('%s restore interruption', (mode) => {
  it.each([...stops, ...errors])(
    'keeps both volumes closed at %s',
    (point) => {
      const run = start(mode, point);
      expect(run.output).toContain('SQLite journal mode: ' + mode);
      if (stops.includes(point)) {
        expect(run.signal, run.output).toBe('SIGKILL');
        expect(run.output).toContain('interrupt ' + point);
      } else {
        expect(run.status, run.output).toBe(0);
        expect(run.output).toContain('Restore recovery required');
      }
      const reference = point === 'ambiguous creation' ? undefined : readPublication();
      if (!reference) expectPublication(undefined);
      const zip = fs.readdirSync(root).find((name) => /^[\da-f]{32}$/.test(name));
      expect(zip).toBeDefined();
      if (errors.includes(point)) expect(fs.statSync(file(zip!)).mode & 0o077).toBe(0);
      expect(fs.readFileSync(file(zip!)).equals(fs.readFileSync(file('input.zip')))).toBe(true);
      expectBothPhotoSets();
      if (point === 'rollback journal')
        expect(fs.readFileSync(database() + '-journal', 'utf8')).toBe('unexpected');
      expect(fs.readdirSync(backup())).toEqual(reference ? [reference.name] : []);
      expectClosed(mode, reference);
    },
    30000,
  );

  it.each(['safe rollback', 'success', 'after release', 'ambiguous removal', 'retaining'])(
    'reopens the confirmed pair after %s',
    (point) => {
      if (point === 'retaining') {
        for (let i = 0; i < 10; i++)
          fs.copyFileSync(database(), file('backups', 'pre-restore-20260101-00000000' + i + '.db'));
      }
      const run = start(mode, point);
      if (point === 'after release' || point === 'retaining') {
        expect(run.signal, run.output).toBe('SIGKILL');
        expect(run.output).toContain('interrupt ' + point);
      } else expect(run.status, run.output).toBe(0);
      expectOpen(mode, point === 'safe rollback' ? 'A' : 'B', readPublication(), {
        siteName: point === 'retaining' ? 'Accepted' : 'Test Carta',
      });
    },
    30000,
  );

  it('detects missing or changed recovery files on a disposable duplicate', () => {
    const run = start(mode, 'before database');
    expect(run.signal, run.output).toBe('SIGKILL');
    const reference = readPublication();
    const duplicate = file('duplicate');
    fs.cpSync(backup(), path.join(duplicate, 'backups'), { recursive: true });
    const key = path.join(duplicate, keyName);
    fs.copyFileSync(file(keyName), key);
    const payload = path.join(duplicate, 'backups', reference.name, 'copy.db');
    expect(matchesPublication(duplicate, reference)).toBe(true);
    fs.writeFileSync(payload + '-wal', '');
    expect(matchesPublication(duplicate, reference)).toBe(false);
    fs.unlinkSync(payload + '-wal');
    fs.unlinkSync(key);
    expect(matchesPublication(duplicate, reference)).toBe(false);
    fs.copyFileSync(file(keyName), key);
    expect(matchesPublication(duplicate, reference)).toBe(true);
    const bytes = fs.readFileSync(payload);
    bytes[bytes.length - 1] ^= 1;
    fs.writeFileSync(payload, bytes);
    expect(matchesPublication(duplicate, reference)).toBe(false);
    fs.unlinkSync(payload);
    expect(matchesPublication(duplicate, reference)).toBe(false);
    expectPublication(reference);
  });

  it('checks a cold duplicate before lifting its guard and leaves the originals untouched', () => {
    const run = start(mode, 'after database');
    expect(run.signal, run.output).toBe('SIGKILL');
    const reference = readPublication();
    const original = root;
    const before = inventory(original);
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'carta.')));
    try {
      fs.cpSync(original, root, { recursive: true });
      const db = new DatabaseSync(database());
      try {
        expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok');
        expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
        expect(db.prepare('SELECT name,imagePath FROM Cocktail').get()).toMatchObject({
          name: 'B',
          imagePath: 'same.jpg',
        });
        db.exec('DELETE FROM ApiToken');
      } finally {
        db.close();
      }
      const expected = fs.readFileSync(file('B.jpeg'));
      expect(fs.readFileSync(file('uploads', 'same.jpg')).equals(expected)).toBe(false);
      const staged = fs.readdirSync(uploads()).find((name) => name.startsWith('.restore-'))!;
      const replacement = file('uploads', staged);
      for (const name of photoPaths('B'))
        expect(fs.readFileSync(path.join(replacement, name))).toEqual(expected);
      fs.renameSync(uploads(), file('old'));
      fs.renameSync(file('old', staged), uploads());
      fs.rmdirSync(marker());
      expectOpen(mode, 'B', reference, { secret: 'rotated-for-recovery' });
      expectOpen(mode, 'B', reference, { secret: 'rotated-for-recovery' });
      expect(inventory(original)).toEqual(before);
    } finally {
      fs.rmSync(root, { recursive: true });
      root = original;
    }
  }, 30000);
});
