import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const ENTRYPOINT = path.resolve(import.meta.dirname, '../../../backend/docker-entrypoint.sh');
const stamp = (i) => '20260201-' + String(i).padStart(6, '0');
const name = (i) => `pre-migrate-${stamp(i)}.db`;
const pendingName = (i) => `.pre-migrate-${stamp(i)}`;
const failedMigration = { STATE: 'unapplied test\nfailed earlier', ERROR: 'P3009' };
const files = { '': 'active database', '-wal': 'active WAL', '-shm': 'active SHM' };

// Run the actual shell script. Only the clock, application and selected I/O failures are simulated.
function setup(t, count = 3) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'carta.')));
  t.after(() => fs.rmSync(root, { recursive: true }));
  // The entrypoint changes to its own directory. Keep relative writes in the sandbox.
  const script = path.join(root, 'docker-entrypoint.sh');
  fs.copyFileSync(ENTRYPOINT, script);
  const db = path.join(root, 'test data.db');
  const backups = path.join(root, 'backups');
  const uploads = path.join(root, 'uploads');
  fs.mkdirSync(backups);
  fs.mkdirSync(uploads);
  for (const [suffix, content] of Object.entries(files)) fs.writeFileSync(db + suffix, content);
  const put = (file, content) => fs.writeFileSync(path.join(backups, file), content);
  for (const suffix of Object.keys(files)) put('pre-restore-20260101-000000.db' + suffix, 'untouched' + suffix);
  for (let i = 1; i <= count; i++) {
    for (const suffix of Object.keys(files)) put(name(i) + suffix, 'old ' + i + suffix);
  }
  function inventory() {
    return Object.fromEntries(fs.readdirSync(backups, { recursive: true }).sort().map(file => {
      const full = path.join(backups, file);
      const stat = fs.lstatSync(full);
      if (stat.isSymbolicLink()) return [file, fs.readlinkSync(full)];
      return [file, stat.isDirectory() ? null : fs.readFileSync(full, 'utf8')];
    }));
  }
  function command(tool, body) {
    fs.writeFileSync(path.join(root, tool), `#!/bin/sh\nset -eu\n${body}\n`, { mode: 0o700 });
  }
  command('node', `
    if [ "$1" = dist/scripts/migration-state.js ]; then
      if [ "\${2:-}" = --check-restore ]; then
        if [ -e "$ROOT/test data.db.restore-pending" ]; then echo BLOCKED; exit 2; fi
      else
        echo HISTORY >&2
        echo "$STATE"
      fi
    else
      echo "START $1"
    fi`);
  command('npx', 'echo "DEPLOY $*"; if [ -n "$ERROR" ]; then echo "$ERROR"; exit 1; fi');
  command('date', 'if [ -f "$ROOT/waited" ]; then echo "$NEXT"; else echo "$STAMP"; fi');
  // Block the helper on stdin until the test signals its direct child, the entrypoint shell.
  // EOF after SIGKILL releases the helper without any more writes.
  const pause = 'echo PAUSED; read -r resume || exit 0';
  command('sleep', `
    if [ "$PAUSE" = wait ]; then ${pause}; fi
    [ ! -f "$ROOT/waited" ] || exit 43
    touch "$ROOT/waited"`);
  command('cp', `
    case "$3" in "$ROOT"/backups/*) ;; *) exit 44 ;; esac
    if [ "$FAIL" = late ] && [ "$2" = "$ROOT/test data.db" ]; then
      printf reserved > "$ROOT/backups/pre-migrate-$STAMP.db-shm"
    fi
    if [ "$FAIL" = "cp:\${2##*.}" ]; then printf partial > "$3"; exit 42; fi
    if [ "$PAUSE" = "cp:\${2##*.}" ]; then printf partial > "$3"; ${pause}; fi
    exec /bin/cp "$@"`);
  command('mv', `
    case "$2" in "$ROOT"/backups/*) ;; *) exit 44 ;; esac
    if [ "$PAUSE" = "mv:\${2##*.}" ]; then ${pause}; fi
    echo "MOVE \${2##*.}"
    if [ "$FAIL" = "mv:\${2##*.}" ]; then exit 42; fi
    if [ "$FAIL" = "after:\${2##*.}" ]; then /bin/mv "$@"; exit 42; fi
    exec /bin/mv "$@"`);

  function env(i, options) {
    fs.rmSync(path.join(root, 'waited'), { force: true });
    return {
      PATH: root + ':/usr/bin:/bin', ROOT: root, TMPDIR: root, DATABASE_URL: 'file:' + db, UPLOAD_DIR: uploads,
      STAMP: stamp(i), NEXT: stamp(i + 1), STATE: 'unapplied test', FAIL: '', PAUSE: '', ERROR: '', ...options,
    };
  }

  async function interrupt(i, PAUSE, signal, status = null) {
    const child = spawn('/bin/sh', [script], {
      cwd: root, env: env(i, { PAUSE }), timeout: 10000, killSignal: 'SIGKILL',
    });
    child.once('exit', () => child.stdin.end());
    let log = '';
    let sent = false;
    child.stderr.setEncoding('utf8').on('data', chunk => { log += chunk; });
    child.stdout.setEncoding('utf8').on('data', chunk => {
      log += chunk;
      if (!sent && log.includes('PAUSED\n') && child.exitCode === null && child.signalCode === null) {
        sent = child.kill(signal);
        if (signal !== 'SIGKILL') child.stdin.end('resume\n');
      }
    });
    // Wait for inherited streams to close too, so no helper can race the restart.
    const result = await once(child, 'close');
    assert.ok(sent, log);
    assert.deepEqual(result, [status, status === null ? signal : null], log);
    assert.doesNotMatch(log, /Database backed up|DEPLOY|START/);
    if (status !== null) assert.match(log, /Stop requested/);
  }

  function start(i, status = 0, options = {}) {
    const run = spawnSync('/bin/sh', [script], {
      cwd: root, env: env(i, options), encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL',
    });
    if (run.error) throw run.error;
    assert.equal(run.status, status, run.stderr + run.stdout);
    if (status === 2) {
      assert.equal(run.stderr, '');
      assert.equal(run.stdout, 'BLOCKED\n');
    }
    if (options.ERROR) {
      assert.match(run.stdout, /DEPLOY prisma migrate deploy/);
      assert.doesNotMatch(run.stdout, /START/);
      assert.match(run.stderr, /The backend will not start/);
      return run.stderr;
    }
    if (status) assert.doesNotMatch(run.stdout, /Database backed up|DEPLOY|START/);
    else assert.match(run.stdout, /DEPLOY prisma migrate deploy\nSTART dist\/scripts\/seed.js\nSTART dist\/index.js/);
    return run.stdout;
  }
  return { db, backups, put, inventory, start, interrupt };
}

function copy(i, contents = files) {
  return Object.fromEntries(Object.entries(contents).map(([suffix, content]) => [name(i) + suffix, content]));
}

test('pending restore precedes history, backup rotation, migration, seed and server on every start', t => {
  const { db, inventory, start } = setup(t, 10);
  const marker = db + '.restore-pending';
  fs.mkdirSync(marker);
  const before = inventory();
  for (let i = 0; i < 2; i++) {
    start(11, 2);
    checkActive(db, files);
    assert.deepEqual(inventory(), before);
  }
  fs.renameSync(db, db + '.offline');
  start(11, 2);
  assert.deepEqual(inventory(), before);
  fs.renameSync(db + '.offline', db);
  fs.rmdirSync(marker);
  assert.match(start(11), /Database backed up/);
  const expected = { ...before, ...copy(11) };
  for (const file of Object.keys(copy(1))) delete expected[file];
  assert.deepEqual(inventory(), expected);
});

test('twelve interrupted backups and a successful retry preserve all three earlier copies', t => {
  const { db, inventory, start } = setup(t);
  const before = inventory();
  for (let i = 4; i <= 15; i++) {
    start(i, 42, { FAIL: 'cp:db' });
    assert.deepEqual(inventory(), before);
  }
  assert.match(start(16), /MOVE db-wal\nMOVE db-shm\nMOVE db\nDatabase backed up/);
  assert.deepEqual(inventory(), { ...before, ...copy(16) });
  checkActive(db, files);
});

for (const FAIL of ['cp:db', 'cp:db-wal', 'cp:db-shm', 'mv:db-wal', 'mv:db-shm', 'mv:db']) {
  test(`${FAIL} failure leaves no new files and skips rotation even above the limit`, t => {
    const { db, inventory, start } = setup(t, 11);
    const before = inventory();
    start(12, 42, { FAIL });
    checkActive(db, files);
    assert.deepEqual(inventory(), before);
    start(12);
    const expected = { ...before, ...copy(12) };
    for (const i of [1, 2]) for (const file of Object.keys(copy(i))) delete expected[file];
    assert.deepEqual(inventory(), expected);
  });
}

for (const suffix of Object.keys(files)) {
  test(`an occupied .db${suffix} name is never reused`, t => {
    const { put, inventory, start } = setup(t);
    put(name(4) + suffix, 'reserved');
    const before = inventory();
    start(4);
    assert.deepEqual(inventory(), { ...before, ...copy(5) });
  });
}

for (const [signal, status, point] of [
  ['SIGTERM', 143, 'cp:db'], ['SIGINT', 130, 'cp:db'], ['SIGTERM', 143, 'wait'],
  ['SIGTERM', 143, 'mv:db-wal'], ['SIGINT', 130, 'mv:db-shm'],
]) {
  test(`${signal} at ${point} stops before publication and migration`, async t => {
    const { inventory, interrupt } = setup(t);
    const before = inventory();
    await interrupt(point === 'wait' ? 3 : 4, point, signal, status);
    assert.deepEqual(inventory(), before);
  });
}

test('skip the backup when no migration is pending', t => {
  const { inventory, start } = setup(t);
  const before = inventory();
  assert.doesNotMatch(start(4, 0, { STATE: '' }), /MOVE|Database backed up/);
  assert.deepEqual(inventory(), before);
});

test('skip unchanged data, copy a changed WAL and support a database without sidecars', t => {
  const { db, inventory, start } = setup(t, 0);
  start(1);
  const before = inventory();
  fs.writeFileSync(db + '-shm', 'new SHM');
  assert.match(start(2), /Database unchanged/);
  assert.deepEqual(inventory(), before);
  fs.writeFileSync(db + '-wal', 'new WAL');
  start(3);
  assert.deepEqual(inventory(), { ...before, ...copy(3), [name(3) + '-wal']: 'new WAL', [name(3) + '-shm']: 'new SHM' });
  fs.unlinkSync(db + '-wal');
  fs.unlinkSync(db + '-shm');
  const previous = inventory();
  start(4);
  assert.deepEqual(inventory(), { ...previous, [name(4)]: files[''] });
});

function writeGeneration(db, i) {
  const contents = {};
  for (const suffix of Object.keys(files)) {
    contents[suffix] = 'generation ' + i + suffix;
    fs.writeFileSync(db + suffix, contents[suffix]);
  }
  return contents;
}

function checkActive(db, contents) {
  for (const [suffix, content] of Object.entries(contents)) assert.equal(fs.readFileSync(db + suffix, 'utf8'), content);
}

test('twelve successful starts retain the ten most recent complete generations', t => {
  const { db, inventory, start } = setup(t, 0);
  const expected = inventory();
  for (let i = 1; i <= 12; i++) {
    const current = writeGeneration(db, i);
    start(i);
    checkActive(db, current);
    Object.assign(expected, copy(i, current));
    if (i > 10) for (const file of Object.keys(copy(i - 10))) delete expected[file];
    assert.deepEqual(inventory(), expected);
  }
});

for (const point of ['cp:db', 'mv:db-shm', 'mv:db']) {
  test(`SIGKILL at ${point} leaves no selectable backup and a same-second restart is safe`, async t => {
    const { db, backups, put, inventory, interrupt, start } = setup(t);
    // A previous attempt's files cannot be assumed safe to delete.
    fs.mkdirSync(path.join(backups, pendingName(2)));
    put(pendingName(2) + '/db', 'other attempt');
    const before = inventory();
    await interrupt(4, point, 'SIGKILL');
    checkActive(db, files);
    const after = inventory();
    const pending = pendingName(4);
    const debris = { [pending]: null, [pending + '/db']: point === 'cp:db' ? 'partial' : files[''] };
    if (point !== 'cp:db') {
      debris[name(4) + '-wal'] = files['-wal'];
      debris[point === 'mv:db' ? name(4) + '-shm' : pending + '/db-shm'] = files['-shm'];
    }
    assert.deepEqual(after, { ...before, ...debris });

    // A restart with different data exposes any cross-generation pairing.
    const current = writeGeneration(db, 2);
    const target = 5;
    const log = start(4);
    assert.ok(log.includes('Database backed up to ' + path.join(backups, name(target))));
    const expected = { ...after, ...copy(target, current) };
    assert.deepEqual(inventory(), expected);
    checkActive(db, current);
    assert.match(start(6), /Database unchanged/);
    const error = start(7, 1, failedMigration);
    assert.ok(error.includes('Newest copy made before a migration: ' + path.join(backups, name(target)) + ' '));
    assert.deepEqual(inventory(), expected);
    checkActive(db, current);
  });
}

test('first restart after SIGKILL recommends only the last complete copy on P3009', async t => {
  const { backups, db, inventory, interrupt, start } = setup(t);
  await interrupt(4, 'mv:db-shm', 'SIGKILL');
  const after = inventory();
  assert.equal(after[name(4) + '-wal'], files['-wal']);
  assert.ok(!(name(4) in after));
  const error = start(4, 1, failedMigration);
  assert.ok(error.includes('Newest copy made before a migration: ' + path.join(backups, name(3)) + ' '));
  assert.deepEqual(inventory(), after);
  checkActive(db, files);
});

test('retry unchanged active data after SIGKILL with no WAL, then refuse P3018 with a complete copy', async t => {
  const { db, backups, inventory, start, interrupt } = setup(t);
  fs.unlinkSync(db + '-wal');
  const before = inventory();
  await interrupt(4, 'mv:db', 'SIGKILL');
  const after = inventory();
  assert.equal(after[name(4) + '-shm'], files['-shm']);
  assert.ok(!(name(4) in after));
  for (const [file, content] of Object.entries(before)) assert.equal(after[file], content);
  const error = start(4, 1, { ERROR: 'P3018' });
  assert.ok(error.includes('Newest copy made before a migration: ' + path.join(backups, name(5)) + ' '));
  assert.deepEqual(inventory(), { ...after, [name(5)]: files[''], [name(5) + '-shm']: files['-shm'] });
  assert.equal(fs.existsSync(db + '-wal'), false);
  checkActive(db, { '': files[''], '-shm': files['-shm'] });
});

test('a late collision aborts publication without removing the conflicting file', t => {
  const { inventory, start } = setup(t);
  const before = inventory();
  start(4, 1, { FAIL: 'late' });
  assert.deepEqual(inventory(), { ...before, [name(4) + '-shm']: 'reserved' });
});

test('an ambiguous sidecar rename leaves no selectable copy and its name stays reserved', t => {
  const { inventory, start } = setup(t);
  const before = inventory();
  start(4, 42, { FAIL: 'after:db-wal' });
  const after = { ...before, [name(4) + '-wal']: files['-wal'] };
  assert.deepEqual(inventory(), after);
  start(4);
  assert.deepEqual(inventory(), { ...after, ...copy(5) });
});

test('a failed command after the final rename preserves the entire published generation', t => {
  const { inventory, start } = setup(t, 10);
  const before = inventory();
  start(11, 42, { FAIL: 'after:db' });
  const expected = { ...before, ...copy(11) };
  assert.deepEqual(inventory(), expected);
  assert.match(start(12), /Database unchanged/);
  assert.deepEqual(inventory(), expected);
});

test('a dangling link, a directory and an unrelated file never enter rotation', t => {
  const { backups, put, inventory, start } = setup(t, 9);
  fs.symlinkSync('missing', path.join(backups, name(10)));
  fs.mkdirSync(path.join(backups, name(12)));
  put(name(12) + '/unrelated', 'leave alone');
  put('pre-migrate-personal-backup.db', 'also unrelated');
  put('pre-migrate-20260201---0000.db', 'malformed stamp');
  const before = inventory();
  start(10);
  const expected = { ...before, ...copy(11) };
  assert.deepEqual(inventory(), expected);
  const error = start(12, 1, failedMigration);
  assert.ok(error.includes(path.join(backups, name(11))));
  assert.deepEqual(inventory(), expected);
});

test('P3009 can still name a truncated legacy file without certifying it or restoring it', t => {
  const { backups, db, put, inventory, start } = setup(t);
  put(name(4), 'truncated');
  const before = inventory();
  const error = start(5, 1, failedMigration);
  assert.ok(error.includes(path.join(backups, name(4))));
  assert.match(error, /Selected by filename only/);
  assert.match(error, /Nothing was restored/);
  assert.deepEqual(inventory(), before);
  checkActive(db, files);
});
