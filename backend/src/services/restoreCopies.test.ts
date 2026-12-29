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

function changeMetadata(info: fs.BigIntStats, name: string, mode: string, launch: bigint) {
  if (info.isFile()) info.nlink = 0n;
  if (mode === 'zero inode') info.ino = 0n;
  if (mode === 'remounted') info.ino += launch * 100000n;
  if (mode === 'birth time' && name.endsWith('.v1.copy')) info.birthtimeNs += launch;
  if (!name.endsWith('/copy.db') || !fs.existsSync(path.join(path.dirname(name), 'complete')))
    return;
  if (mode === 'marker inode') info.ino += 100000n;
  if (mode === 'marker ctime') info.ctimeNs += 1n;
}

function simulateVolume(mode: string, launch: () => bigint) {
  const stat = fs.lstatSync;
  vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
    const value = stat(target, options);
    if (!value || !options?.bigint || !String(target).startsWith(dir)) return value;
    changeMetadata(value as fs.BigIntStats, String(target), mode, launch());
    return value;
  });
}

it.each(['JWT renewal', 'remounted', 'zero inode', 'birth time', 'marker inode', 'marker ctime'])(
  'retains exactly ten states over twelve publications with %s',
  async (mode) => {
    const link = denyLinks();
    let launch = 0n;
    simulateVolume(mode, () => launch);
    const copies = [];
    for (let i = 0; i < 12; i++) {
      if (i === 10 && mode === 'JWT renewal') {
        // Restore a verified duplicate while the source is closed. Leave the originals in place.
        const restored = path.join(workspace, 'verified.db');
        fs.copyFileSync(copies[4].file, restored, fs.constants.COPYFILE_EXCL);
        const duplicate = new DatabaseSync(restored);
        expect(duplicate.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok');
        duplicate.close();
        fs.renameSync(restored, db);
        vi.stubEnv('JWT_SECRET', 'a-different-secret-for-this-test-only');
      }
      launch++;
      vi.resetModules();
      const service = await import('./restoreCopies');
      const source = new DatabaseSync(db);
      source.exec('PRAGMA user_version=' + i);
      source.close();
      const current = service.publishRestoreCopy(db, stamp(i));
      copies.push({ file: current.file, bytes: fs.readFileSync(current.file) });
      await service.retainRestoreCopies(current);
      expect
        .soft(list())
        .toEqual(copies.slice(-10).map((copy) => path.basename(path.dirname(copy.file))));
    }
    for (const copy of copies.slice(-10)) expect(fs.readFileSync(copy.file)).toEqual(copy.bytes);
    expect(link).not.toHaveBeenCalled();
  },
);

it('never accumulates probes for a flat file without an inode', async () => {
  fs.mkdirSync(dir);
  const flat = 'pre-restore-' + stamp(0) + '.db';
  fs.copyFileSync(db, path.join(dir, flat));
  const stat = fs.lstatSync;
  vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
    const info = stat(target, options);
    if (info && options?.bigint && String(target).startsWith(dir)) Object.assign(info, { ino: 0n });
    return info;
  });
  const link = denyLinks();
  for (let i = 1; i <= 12; i++) await retainRestoreCopies(publish(i));
  expect(list()).toEqual([
    flat,
    ...Array.from({ length: 10 }, (_, i) => 'pre-restore-' + stamp(i + 3) + '.v1.copy'),
  ]);
  expect(fs.readFileSync(path.join(dir, flat))).toEqual(fs.readFileSync(db));
  expect(link).not.toHaveBeenCalled();
});

function multipleLinks(mode: string) {
  const stat = fs.lstatSync;
  const fstat = fs.fstatSync;
  const key = path.join(workspace, '.carta-restore.key');
  vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
    const info = stat(target, options);
    if (info?.isFile() && mode === 'all') Object.assign(info, { nlink: options?.bigint ? 2n : 2 });
    return info;
  });
  vi.spyOn(fs, 'fstatSync').mockImplementation((fd, options) => {
    const info = fstat(fd, options);
    const identity = stat(key, { bigint: true, throwIfNoEntry: false });
    const isKey = identity && BigInt(info.ino) === identity.ino;
    if (info.isFile() && (mode === 'all' || (mode === 'key descriptor' ? isKey : !isKey)))
      Object.assign(info, { nlink: options?.bigint ? 2n : 2 });
    return info;
  });
}

it.each(['all', 'key descriptor'])(
  'guards multiple links reported by %s before replacement',
  (mode) => {
    multipleLinks(mode);
    expect(() => publish(1)).toThrow('Pre-restore copy failed before replacement.');
    expect(fs.readdirSync(path.join(dir, list()[0]))).toEqual(['copy.db']);
    expect(fs.readFileSync(path.join(dir, list()[0], 'copy.db'))).toEqual(fs.readFileSync(db));
  },
);

it.each(['normal', 'no removal', 'read only'])(
  'protects a real new alias at the marker with %s access',
  (mode) => {
    const folder = path.join(dir, 'pre-restore-' + stamp(1) + '.v1.copy');
    const marker = path.join(folder, 'complete');
    const payload = path.join(folder, 'copy.db');
    const alias = path.join(workspace, 'outside.db');
    const mkdir = fs.mkdirSync;
    const rmdir = fs.rmdirSync;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(fs, 'mkdirSync').mockImplementation((target, options) => {
      if (mode === 'read only' && fs.existsSync(marker)) throw new Error('private');
      const result = mkdir(target, options);
      if (target === marker) fs.linkSync(payload, alias);
      return result;
    });
    vi.spyOn(fs, 'rmdirSync').mockImplementation((target) => {
      if (mode !== 'normal' && target === marker) throw new Error('private');
      rmdir(target);
    });
    expect(() => publish(1)).toThrow('Multiple links reported for the new copy.');
    expect(fs.lstatSync(payload).nlink).toBe(2);
    expect(fs.readFileSync(alias)).toEqual(fs.readFileSync(db));
    expect(candidate(folder)).toBeUndefined();
    if (mode === 'read only') {
      expect(warn.mock.calls).toEqual([
        ['Could not withdraw the pre-restore marker. Isolate the generation.'],
      ]);
    } else {
      expect(warn).not.toHaveBeenCalled();
      expect(fs.existsSync(marker)).toBe(mode === 'no removal');
      fs.unlinkSync(alias);
      expect(candidate(folder)).toBeUndefined();
    }
  },
);

it.each(['source', 'duplicate', 'key'])(
  'distinguishes a multiple link count on the %s from a new copy',
  async (role) => {
    const stat = fs.lstatSync;
    const key = path.join(workspace, '.carta-restore.key');
    for (let i = 1; i <= 10; i++) publish(i);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let observed = false;
    let retaining = false;
    vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
      const info = stat(target, options);
      if (!options?.bigint || !info?.isFile()) return info;
      const match =
        role === 'key'
          ? retaining && target === key
          : role === 'source'
            ? target === db
            : path.basename(path.dirname(String(target))).startsWith('carta-restore-check-');
      if (match) {
        Object.assign(info, { nlink: 2n });
        observed = true;
      }
      return info;
    });
    const current = publish(11);
    retaining = true;
    await retainRestoreCopies(current);
    expect(observed).toBe(true);
    expect(list()).toHaveLength(role === 'source' ? 10 : 11);
    expect(warn.mock.calls).toEqual(
      role === 'source' ? [] : [['Pre-restore retention failed. Check the backups directory.']],
    );
  },
);

it('keeps multiple links reported by payload descriptors out of the quota', async () => {
  const first = publish(1);
  for (let i = 2; i <= 10; i++) publish(i);
  const current = publish(11);
  multipleLinks('payload descriptor');
  const names = list();
  await retainRestoreCopies(current);
  expect(list()).toEqual(names);
  expect(fs.readFileSync(first.file)).toEqual(fs.readFileSync(db));
});

it('preserves a real alias to a valid installation key', () => {
  const first = publish(1);
  const key = path.join(workspace, '.carta-restore.key');
  const alias = path.join(workspace, 'outside.key');
  fs.linkSync(key, alias);
  const before = fs.readFileSync(key);
  expect(() => publish(2)).toThrow('Pre-restore copy failed before replacement.');
  expect(fs.lstatSync(alias).nlink).toBe(2);
  expect(fs.readFileSync(key).equals(before)).toBe(true);
  expect(fs.readFileSync(first.file)).toEqual(fs.readFileSync(db));
});

it('rejects a newer real alias reported only by its descriptor', async () => {
  const first = publish(1);
  for (let i = 2; i <= 9; i++) publish(i);
  const linked = publish(10);
  const alias = path.join(workspace, 'outside.db');
  fs.linkSync(linked.file, alias);
  const stat = fs.lstatSync;
  vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
    const info = stat(target, options);
    if (info && target === linked.file) Object.assign(info, { nlink: options?.bigint ? 1n : 1 });
    return info;
  });
  const current = publish(11);
  await retainRestoreCopies(current);
  expect(list()).toHaveLength(11);
  expect(fs.existsSync(first.file)).toBe(true);
  expect(fs.readFileSync(linked.file)).toEqual(fs.readFileSync(alias));
});

it.each(['payload', 'directory'])(
  'retains ten after an isolated %s time change without restarting',
  async (mode) => {
    for (let i = 1; i <= 10; i++) publish(i);
    const stat = fs.lstatSync;
    vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
      const value = stat(target, options);
      if (!value || !options?.bigint) return value;
      const suffix = mode === 'payload' ? '/copy.db' : '.v1.copy';
      if (String(target).endsWith(suffix)) {
        const info = value as fs.BigIntStats;
        info.mtimeNs += 100n;
      }
      return value;
    });
    for (let i = 11; i <= 12; i++) await retainRestoreCopies(publish(i));
    expect(list()).toEqual(
      Array.from({ length: 10 }, (_, i) => 'pre-restore-' + stamp(i + 3) + '.v1.copy'),
    );
  },
);

it('preserves visible aliases even when the reported link count is zero', async () => {
  const first = publish(1);
  const manual = path.join(dir, 'manual.db');
  fs.linkSync(first.file, manual);
  simulateVolume('zero count', () => 0n);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  for (let i = 2; i <= 11; i++) publish(i);
  const current = publish(12);
  const names = list();
  await retainRestoreCopies(current);
  expect(list()).toEqual(names);
  expect(warn.mock.calls).toEqual([['Pre-restore retention failed. Check the backups directory.']]);
  expect(fs.readFileSync(manual)).toEqual(fs.readFileSync(first.file));
});

it.each(['lost', 'recovered'])(
  'handles a %s ownership key without adopting unknown copies',
  async (mode) => {
    const first = publish(1);
    const key = path.join(workspace, '.carta-restore.key');
    expect(fs.statSync(key).mode & 0o777).toBe(0o600);
    const saved = path.join(workspace, 'saved.key');
    fs.renameSync(key, saved);
    if (mode === 'recovered') fs.copyFileSync(saved, key, fs.constants.COPYFILE_EXCL);
    vi.resetModules();
    const restarted = await import('./restoreCopies');
    for (let i = 2; i <= 12; i++)
      await restarted.retainRestoreCopies(restarted.publishRestoreCopy(db, stamp(i)));
    expect(fs.existsSync(first.file)).toBe(mode === 'lost');
    expect(list()).toHaveLength(mode === 'lost' ? 11 : 10);
    expect(fs.readFileSync(saved).equals(fs.readFileSync(key))).toBe(mode === 'recovered');
  },
);

it.each(['short', 'damaged', 'linked', 'symlink', 'occupied'])(
  'fails safely with a %s ownership key',
  (mode) => {
    const key = path.join(workspace, '.carta-restore.key');
    const other = path.join(workspace, 'other');
    fs.writeFileSync(other, Buffer.alloc(64));
    if (mode === 'symlink') fs.symlinkSync(other, key);
    if (mode === 'linked') fs.linkSync(other, key);
    if (mode === 'short') fs.writeFileSync(key, Buffer.alloc(4));
    if (mode === 'damaged') fs.writeFileSync(key, Buffer.alloc(64));
    if (mode === 'occupied') {
      const write = fs.writeFileSync;
      vi.spyOn(fs, 'writeFileSync').mockImplementationOnce((target, data, options) => {
        expect(target).toBe(key);
        write(key, Buffer.alloc(64), { flag: 'wx' });
        write(target, data, options);
      });
    }
    expect(() => publish(1)).toThrow(
      mode === 'linked'
        ? 'Pre-restore copy failed before replacement. Multiple links reported for the installation key.'
        : 'Pre-restore copy failed before replacement. Check the backups directory.',
    );
    expect(fs.readFileSync(key).equals(Buffer.alloc(mode === 'short' ? 4 : 64))).toBe(true);
    expect(fs.readdirSync(path.join(dir, list()[0]))).toEqual(['copy.db']);
  },
);

it('does not recreate a lost ownership key during retention', async () => {
  const key = path.join(workspace, '.carta-restore.key');
  for (let i = 0; i < 10; i++) publish(i);
  const current = publish(10);
  const original = list();
  fs.unlinkSync(key);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await retainRestoreCopies(current);
  expect(warn.mock.calls).toEqual([['Pre-restore retention failed. Check the backups directory.']]);
  expect(fs.existsSync(key)).toBe(false);
  expect(list()).toEqual(original);
});

it('protects a replacement introduced while withdrawing the marker', async () => {
  const first = publish(0);
  const marker = path.join(path.dirname(first.file), 'complete');
  for (let i = 1; i < 10; i++) publish(i);
  const current = publish(10);
  const original = list();
  const replacement = Buffer.alloc(fs.statSync(first.file).size, 1);
  const rmdir = fs.rmdirSync;
  vi.spyOn(fs, 'rmdirSync').mockImplementation((target) => {
    rmdir(target);
    if (target === marker) fs.writeFileSync(first.file, replacement);
  });
  await retainRestoreCopies(current);
  expect(list()).toEqual(original);
  expect(fs.existsSync(marker)).toBe(false);
  expect(fs.readFileSync(first.file).equals(replacement)).toBe(true);
});

it.each(['directory', 'receipt', 'next payload'])(
  'stops withdrawal on an unexpected change to the %s',
  async (part) => {
    const first = publish(1);
    const second = publish(2);
    for (let i = 3; i < 13; i++) publish(i);
    const current = publish(13);
    const folder = path.dirname(first.file);
    const receipt = path.join(folder, first.generation!.proof.name);
    const rmdir = fs.rmdirSync;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(fs, 'rmdirSync').mockImplementation((target) => {
      rmdir(target);
      if (target !== path.join(folder, 'complete')) return;
      if (part === 'directory')
        fs.writeFileSync(path.join(folder, 'manual'), 'preserve', { flag: 'wx' });
      if (part === 'receipt') {
        fs.renameSync(receipt, path.join(workspace, 'saved'));
        fs.mkdirSync(receipt);
      }
      if (part === 'next payload') fs.writeFileSync(second.file, 'preserve');
    });
    await retainRestoreCopies(current);
    expect(warn.mock.calls).toEqual([
      ['Pre-restore retention failed. Check the backups directory.'],
    ]);
    expect(list()).toHaveLength(part === 'next payload' ? 12 : 13);
    expect(fs.existsSync(path.join(path.dirname(second.file), 'complete'))).toBe(true);
    if (part === 'next payload') expect(fs.readFileSync(second.file, 'utf8')).toBe('preserve');
    else {
      expect(fs.readFileSync(first.file)).toEqual(fs.readFileSync(db));
      expect(fs.existsSync(receipt)).toBe(true);
    }
  },
);

it.each(['managed', 'flat'])(
  'remembers a transient link signal in the %s inventory',
  async (kind) => {
    const first = publish(1);
    const flat = path.join(dir, 'pre-restore-' + stamp(0) + '.db');
    if (kind === 'flat') {
      fs.copyFileSync(db, flat);
      fs.copyFileSync(db, path.join(dir, 'pre-restore-' + stamp(2) + '.db'));
    }
    for (let i = 3; i < 13; i++) publish(i);
    const current = publish(13);
    const target = kind === 'flat' ? flat : first.file;
    const stat = fs.lstatSync;
    let observed = false;
    vi.spyOn(fs, 'lstatSync').mockImplementation((name, options) => {
      const info = stat(name, options);
      if (info && name === target && options?.bigint && !observed) {
        observed = true;
        Object.assign(info, { nlink: 2n });
      }
      return info;
    });
    await retainRestoreCopies(current);
    expect(observed).toBe(true);
    expect(fs.readFileSync(target)).toEqual(fs.readFileSync(db));
  },
);

it('preserves a flat file with a late multiple link signal on its descriptor', async () => {
  fs.mkdirSync(dir);
  const flat = path.join(dir, 'pre-restore-' + stamp(0) + '.db');
  fs.copyFileSync(db, flat);
  const inode = fs.lstatSync(flat, { bigint: true }).ino;
  for (let i = 1; i <= 10; i++) publish(i);
  const current = publish(11);
  const fstat = fs.fstatSync;
  let reads = 0;
  vi.spyOn(fs, 'fstatSync').mockImplementation((fd, options) => {
    const info = fstat(fd, options);
    if (info.ino === inode && ++reads === 2) Object.assign(info, { nlink: 2n });
    return info;
  });
  await retainRestoreCopies(current);
  expect(reads).toBe(2);
  expect(list()).toHaveLength(12);
  expect(fs.readFileSync(flat)).toEqual(fs.readFileSync(db));
});

it('preserves unpublished forms without counting them or reusing their names', async () => {
  const first = publish(1);
  const old = path.join(dir, 'pre-restore-' + stamp(2) + '.copy');
  fs.mkdirSync(old);
  fs.mkdirSync(path.join(old, 'complete'));
  fs.copyFileSync(db, path.join(old, 'copy.db'));
  const suffixed = path.join(dir, 'pre-restore-' + stamp(3) + '-000002.db');
  fs.copyFileSync(db, suffixed);
  const next = publish(3);
  expect(next.file).toContain('-000003.v1.copy');
  for (let i = 4; i <= 13; i++) await retainRestoreCopies(publish(i));
  expect(fs.existsSync(first.file)).toBe(false);
  expect(list()).toHaveLength(12);
  expect(fs.readFileSync(suffixed)).toEqual(fs.readFileSync(db));
  expect(fs.readFileSync(path.join(old, 'copy.db'))).toEqual(fs.readFileSync(db));
});

it('stops only on a real tie between verified managed and flat copies', async () => {
  const first = publish(1);
  fs.copyFileSync(db, path.join(dir, 'pre-restore-' + stamp(1) + '.db'));
  for (let i = 2; i <= 10; i++) publish(i);
  const current = publish(11);
  const names = list();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await retainRestoreCopies(current);
  expect(list()).toEqual(names);
  expect(warn.mock.calls).toEqual([['Pre-restore retention failed. Check the backups directory.']]);
  expect(fs.readFileSync(first.file)).toEqual(fs.readFileSync(db));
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
  'replaced with preserved mtimes',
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
    'replaced with preserved mtimes': () => {
      damage.replaced();
      const stat = fs.lstatSync;
      vi.spyOn(fs, 'lstatSync').mockImplementation((target, options) => {
        const info = stat(target, options);
        if (info && options?.bigint) {
          if (target === first.file) Object.assign(info, { mtimeNs: first.stat.mtimeNs });
          if (target === folder) Object.assign(info, { mtimeNs: first.generation!.dir.mtimeNs });
        }
        return info;
      });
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
  expect(() => verifiedBytes(masked, masked.file)).toThrow('Unexpected restore link.');
  const fstat = fs.fstatSync;
  vi.spyOn(fs, 'fstatSync').mockImplementation((fd, options) => {
    const info = fstat(fd, options);
    if (info.ino === before.stat.ino)
      Object.assign(info, { nlink: 1n, ctimeNs: before.stat.ctimeNs });
    return info;
  });
  expect(verifiedBytes(masked, masked.file)).toBe(true);
  expect(fs.readFileSync(first.file)).toEqual(fs.readFileSync(db));
});
