import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PRISMA_DIR } from '../lib/databasePath';
import { withBackupArchive } from '../services/backupService';
import { getAuthToken, prisma, seedCocktail } from '../test/helpers';
import { jpegOfSize, uploadedFile, writeStoredPhoto } from '../test/images';
import { setupRestoreTests } from '../test/restore';
import type { RestoreState } from '../test/restoreChild';
import { TEST_DATABASE_PATH } from '../test/testDatabase';

setupRestoreTests();
let root: string;
const file = (...names: string[]) => path.join(root, ...names);
const database = () => file('private.db');
const marker = () => database() + '.restore-pending';
const uploads = () => file('uploads');
const backup = () => file('backups');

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
    for (const name of ['same.jpg', 'nested%2Fextra.jpg', 'nested/extra.jpg', state + '.jpg'])
      await writeStoredPhoto(name, image);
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
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .sort()
    .map((name) => {
      const entry = path.join(dir, name);
      return [
        name,
        fs.statSync(entry).isDirectory()
          ? null
          : createHash('sha256').update(fs.readFileSync(entry)).digest('hex'),
      ];
    });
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
  expect(output).not.toContain('PRIVATE-SENTINEL');
  return { ...run, output };
}

function expectClosed(mode: string) {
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
    expect(inventory(root)).toEqual(before);
  }
}

function expectOpen(
  mode: string,
  state: RestoreState,
  options: { siteName?: string; secret?: string } = {},
) {
  expect(fs.existsSync(marker())).toBe(false);
  const copies = inventory(backup());
  const run = start(mode, 'restart', {
    JWT_SECRET: options.secret ?? process.env.JWT_SECRET,
    EXPECTED_STATE: state,
    EXPECTED_NAME: options.siteName ?? 'Test Carta',
    OLD_STATUS: state === 'A' ? 'valid' : 'revoked',
  });
  expect(run.status, run.output).toBe(0);
  expect(run.output).toContain('SQLite journal mode: ' + mode);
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
      const zip = fs.readdirSync(root).find((name) => /^[\da-f]{32}$/.test(name));
      expect(zip).toBeDefined();
      if (errors.includes(point)) expect(fs.statSync(file(zip!)).mode & 0o077).toBe(0);
      expect(fs.readFileSync(file(zip!)).equals(fs.readFileSync(file('input.zip')))).toBe(true);
      expect(fs.readdirSync(uploads())).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/^\.restore-/),
          expect.stringMatching(/^\.pre-restore-/),
        ]),
      );
      // Both originals survive even when the last move reported an error.
      const common = fs
        .readdirSync(uploads(), { recursive: true, encoding: 'utf8' })
        .filter((name) => path.basename(name) === 'same.jpg');
      expect(common).toHaveLength(2);
      for (const state of ['A', 'B']) {
        const photo = fs.readFileSync(file(state + '.jpeg'));
        expect(common.some((name) => fs.readFileSync(file('uploads', name)).equals(photo))).toBe(
          true,
        );
      }
      if (point === 'rollback journal')
        expect(fs.readFileSync(database() + '-journal', 'utf8')).toBe('unexpected');
      const generations = fs.readdirSync(backup());
      if (point === 'ambiguous creation') expect(generations).toEqual([]);
      else {
        expect(generations).toHaveLength(1);
        expect(fs.readdirSync(file('backups', generations[0], 'complete'))).toEqual([]);
      }
      expectClosed(mode);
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
      expectOpen(mode, point === 'safe rollback' ? 'A' : 'B', {
        siteName: point === 'retaining' ? 'Accepted' : 'Test Carta',
      });
    },
    30000,
  );

  it('checks a cold duplicate before lifting its guard and leaves the originals untouched', () => {
    const run = start(mode, 'after database');
    expect(run.signal, run.output).toBe('SIGKILL');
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
      for (const name of ['same.jpg', 'B.jpg', 'nested%2Fextra.jpg', 'nested/extra.jpg'])
        expect(fs.readFileSync(path.join(replacement, name))).toEqual(expected);
      fs.renameSync(uploads(), file('old'));
      fs.renameSync(file('old', staged), uploads());
      fs.rmdirSync(marker());
      expectOpen(mode, 'B', { secret: 'rotated-for-recovery' });
      expectOpen(mode, 'B', { secret: 'rotated-for-recovery' });
      expect(inventory(original)).toEqual(before);
    } finally {
      fs.rmSync(root, { recursive: true });
      root = original;
    }
  }, 30000);
});
