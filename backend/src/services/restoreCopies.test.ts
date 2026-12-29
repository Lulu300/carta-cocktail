import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { migrationScript } from '../test/migrationReplay';
import { TEST_DATABASE_DIR } from '../test/testDatabase';
import { publishRestoreCopy, retainRestoreCopies } from './restoreCopies';
import { candidate, verifiedBytes } from './restoreCopyFiles';

let workspace: string;
let db: string;
let dir: string;
const stamp = (ms: number) => `20261229-080000${String(ms).padStart(3, '0')}`;
const publish = (ms: number) => publishRestoreCopy(db, stamp(ms));
const list = () => fs.readdirSync(dir).sort();

beforeEach(() => {
  workspace = fs.mkdtempSync(path.join(TEST_DATABASE_DIR, 'generation-'));
  db = path.join(workspace, 'source.db');
  dir = path.join(workspace, 'backups');
  const source = new DatabaseSync(db);
  try {
    source.exec(migrationScript('0_init'));
  } finally {
    source.close();
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(workspace, { recursive: true });
});

function denyLinks() {
  return vi.spyOn(fs, 'linkSync').mockImplementation(() => {
    throw Object.assign(new Error('unsupported'), { code: 'ENOTSUP' });
  });
}

it('reconstructs ownership after a module restart without a link probe', async () => {
  const link = denyLinks();
  for (let i = 0; i < 10; i++) publish(i);
  const old = list();
  vi.resetModules();
  const restarted = await import('./restoreCopies');
  const current = restarted.publishRestoreCopy(db, stamp(10));
  await restarted.retainRestoreCopies(current);
  expect(list()).toEqual([...old.slice(1), path.basename(path.dirname(current.file))]);
  expect(link).not.toHaveBeenCalled();
});

it('preserves generations if the installation secret changes', async () => {
  const first = publish(1);
  vi.stubEnv('JWT_SECRET', 'a-different-secret-for-this-test-only');
  vi.resetModules();
  const restarted = await import('./restoreCopies');
  for (let i = 2; i <= 12; i++)
    await restarted.retainRestoreCopies(restarted.publishRestoreCopy(db, stamp(i)));
  expect(fs.existsSync(first.file)).toBe(true);
  expect(list()).toHaveLength(11);
  expect(list()[1]).toContain(stamp(3));
});

it.each(['unsupported', 'unreliable', 'changed probe', 'changed original'])(
  'rotates only owned copies alongside legacy entries with %s links',
  async (mode) => {
    const first = publish(10);
    const flat = path.join(dir, `pre-restore-${stamp(1)}.db`);
    const old = path.join(dir, `pre-restore-${stamp(2)}.copy`);
    fs.mkdirSync(old);
    fs.copyFileSync(db, flat);
    fs.copyFileSync(db, path.join(old, 'copy.db'));
    fs.mkdirSync(path.join(old, 'complete'));
    const historical = list().slice(0, 2);
    if (mode === 'unsupported') denyLinks();
    else {
      const stat = fs.lstatSync;
      const counts = new Map<string, number>();
      const unstableRead = mode === 'changed probe' ? 3 : 2;
      vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
        const value = stat(target, options);
        if (!options?.bigint || !value?.isFile()) return value;
        const name = String(target);
        if (mode === 'unreliable') Object.assign(value, { nlink: 0n });
        if (mode.startsWith('changed') && /\.link-check-[^/]+\/source\.db$/.test(name)) {
          const count = (counts.get(name) ?? 0) + 1;
          counts.set(name, count);
          if (count === unstableRead) Object.assign(value, { ino: 0n });
        }
        return value;
      });
    }
    for (let i = 11; i <= 21; i++) await retainRestoreCopies(publish(i));
    expect(fs.existsSync(first.file)).toBe(false);
    expect(list().filter((name) => name.startsWith('pre-restore-'))).toEqual([
      ...historical,
      ...Array.from({ length: 10 }, (_, i) => `pre-restore-${stamp(i + 12)}.v1.copy`),
    ]);
    expect(fs.readFileSync(flat)).toEqual(fs.readFileSync(db));
    expect(fs.readdirSync(old).sort()).toEqual(['complete', 'copy.db']);
    if (mode.startsWith('changed')) {
      const probes = list().filter((name) => name.startsWith('.link-check-'));
      expect(probes.length).toBeGreaterThan(0);
      const expected = mode === 'changed probe' ? ['source.db'] : ['alias.db', 'source.db'];
      for (const folder of probes)
        expect(fs.readdirSync(path.join(dir, folder)).sort()).toEqual(expected);
    }
  },
);

it('rejects a different receipt at publication even when its shape matches', () => {
  const mkdir = fs.mkdirSync;
  vi.spyOn(fs, 'mkdirSync').mockImplementation((target, options) => {
    if (path.basename(String(target)) === 'complete') {
      const folder = path.dirname(String(target));
      const name = fs.readdirSync(folder).find((entry) => entry.startsWith('owner-'))!;
      const substitute = name.slice(0, -1) + (name.endsWith('a') ? 'b' : 'a');
      fs.renameSync(path.join(folder, name), path.join(folder, substitute));
    }
    return mkdir(target, options);
  });
  expect(() => publish(1)).toThrow('Pre-restore copy failed');
  expect(fs.readFileSync(path.join(dir, list()[0], 'copy.db'))).toEqual(fs.readFileSync(db));
});

it.each([
  'lost',
  'corrupted',
  'copied',
  'replaced',
  'altered',
  'hard link',
  'symbolic link',
  'linked marker',
  'linked receipt',
  'enriched receipt',
  'extra file',
  'no marker',
])('keeps a generation with %s evidence outside the ten', async (mode) => {
  const first = publish(1);
  const folder = path.dirname(first.file);
  const proof = path.join(folder, first.generation!.proof!.name);
  const damage: Record<string, () => void> = {
    lost: () => fs.rmdirSync(proof),
    corrupted: () => fs.renameSync(proof, proof.slice(0, -1) + (proof.endsWith('a') ? 'b' : 'a')),
    copied: () => {
      const replacement = path.join(workspace, 'other.copy');
      fs.cpSync(folder, replacement, { recursive: true });
      fs.renameSync(folder, path.join(workspace, 'original.copy'));
      fs.renameSync(replacement, folder);
    },
    replaced: () => {
      fs.renameSync(first.file, path.join(workspace, 'saved.db'));
      fs.copyFileSync(db, first.file);
    },
    altered: () => {
      const changed = new DatabaseSync(first.file);
      try {
        changed.exec("INSERT INTO User(email,passwordHash) VALUES ('other@example.test','test')");
      } finally {
        changed.close();
      }
    },
    'hard link': () => fs.linkSync(first.file, path.join(workspace, 'alias.db')),
    'symbolic link': () => {
      fs.unlinkSync(first.file);
      fs.symlinkSync(db, first.file);
    },
    'extra file': () => fs.writeFileSync(path.join(folder, 'manual'), 'private'),
    'linked marker': () => {
      fs.rmdirSync(path.join(folder, 'complete'));
      fs.symlinkSync(proof, path.join(folder, 'complete'));
    },
    'linked receipt': () => {
      fs.rmdirSync(proof);
      fs.symlinkSync(path.join(folder, 'complete'), proof);
    },
    'enriched receipt': () => fs.writeFileSync(path.join(proof, 'manual'), 'private'),
    'no marker': () => fs.rmdirSync(path.join(folder, 'complete')),
  };
  damage[mode]();
  const entries = fs.readdirSync(folder);
  const bytes = fs.readFileSync(first.file);
  const linked = fs.lstatSync(first.file).isSymbolicLink();
  denyLinks();
  for (let i = 2; i <= 12; i++) await retainRestoreCopies(publish(i));
  expect(list()).toHaveLength(11);
  expect(list()[1]).toContain(stamp(3));
  expect(fs.readdirSync(folder)).toEqual(entries);
  expect(fs.readFileSync(first.file)).toEqual(bytes);
  expect(fs.lstatSync(first.file).isSymbolicLink()).toBe(linked);
});

it.each(['marker', 'payload', 'receipt', 'folder'])(
  'stops on failed managed %s removal and preserves interrupted generations',
  async (failure) => {
    const first = publish(1);
    const folder = path.dirname(first.file);
    const marker = path.join(folder, 'complete');
    const receipt = path.join(folder, first.generation!.proof!.name);
    const targets: Record<string, string> = { folder, marker, receipt, payload: first.file };
    for (let i = 2; i <= 11; i++) publish(i);
    const current = publish(12);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rmdir = fs.rmdirSync;
    const unlink = fs.unlinkSync;
    function fail(target: fs.PathLike) {
      if (target === targets[failure]) throw new Error('private');
    }
    vi.spyOn(fs, 'rmdirSync').mockImplementation((target) => {
      fail(target);
      rmdir(target);
    });
    vi.spyOn(fs, 'unlinkSync').mockImplementation((target) => {
      fail(target);
      unlink(target);
    });
    await retainRestoreCopies(current);
    expect(warn.mock.calls).toEqual([
      ['Pre-restore retention failed. Check the backups directory.'],
    ]);
    expect(list()).toHaveLength(12);
    expect(fs.existsSync(marker)).toBe(failure === 'marker');
    const remaining = fs.readdirSync(folder);
    vi.restoreAllMocks();
    await retainRestoreCopies(publish(13));
    if (failure === 'marker') expect(fs.existsSync(folder)).toBe(false);
    else expect(fs.readdirSync(folder)).toEqual(remaining);
    expect(list()).toHaveLength(failure === 'marker' ? 10 : 11);
  },
);

it('preserves an unregistered copy even under a reserved managed name', async () => {
  const first = publish(1);
  const foreign = path.join(dir, `pre-restore-${stamp(0)}.v1.copy`);
  fs.cpSync(path.dirname(first.file), foreign, { recursive: true });
  const entries = fs.readdirSync(foreign);
  for (let i = 2; i <= 11; i++) await retainRestoreCopies(publish(i));
  expect(fs.existsSync(first.file)).toBe(false);
  expect(list()).toHaveLength(11);
  expect(fs.readdirSync(foreign)).toEqual(entries);
  expect(fs.readFileSync(path.join(foreign, 'copy.db'))).toEqual(fs.readFileSync(db));
});

it('cannot infer an outside alias if the volume hides both link count and change time', () => {
  const first = publish(1);
  const folder = path.dirname(first.file);
  const before = candidate(folder)!;
  fs.linkSync(first.file, path.join(workspace, 'outside.db'));
  expect(fs.lstatSync(first.file).nlink).toBe(2);
  expect(candidate(folder)).toBeUndefined();
  // Negative control only: never invoke deletion under this broken isolation contract.
  const stat = fs.lstatSync;
  vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
    const current = stat(target, options);
    if (target === first.file && options?.bigint && current)
      Object.assign(current, {
        nlink: 1n,
        ctimeNs: before.stat.ctimeNs,
        ctime: before.stat.ctime,
        ctimeMs: before.stat.ctimeMs,
      });
    return current;
  });
  const masked = candidate(folder)!;
  expect(verifiedBytes(masked, masked.file)).toBe(true);
  expect(fs.readFileSync(first.file)).toEqual(fs.readFileSync(db));
});
