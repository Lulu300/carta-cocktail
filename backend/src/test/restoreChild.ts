// Preloaded only by restoreInterruption.test.ts. Run the real startup and
// interrupt this child synchronously at the requested filesystem boundary.
import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import supertest from 'supertest';
import app from '../app';
import { config } from '../config';
import { resolveDatabasePath } from '../lib/databasePath';
import { prisma } from '../lib/prisma';
import { candidate, SQLITE_SIDE_FILE_SUFFIXES, verifiedBytes } from '../services/restoreCopyFiles';
import { MANAGED_SUFFIX } from '../services/restoreCopyProof';

export type RestoreState = 'A' | 'B';
export interface Publication {
  name: string;
  source: string;
  payload: string;
  key: string;
  receipt: string;
}

const db = resolveDatabasePath();
const root = path.dirname(db);
const point = process.env.RESTORE_TEST_POINT;
assert.equal(root, process.env.TMPDIR);
assert.equal(config.uploadDir, path.join(root, 'uploads'));
assert.equal(process.env.NODE_ENV, 'test');
const marker = db + '.restore-pending';
const failure = () => new Error('PRIVATE-SENTINEL');

function interrupt(name: string) {
  if (point === name) {
    fs.writeSync(1, 'interrupt ' + name + '\n');
    process.kill(process.pid, 'SIGKILL');
  }
}

// A is closed and the generation is published. Freeze the reference before
// even the earliest interruption, without opening either file with SQLite.
function recordPublication() {
  const backups = path.join(root, 'backups');
  const names = fs.readdirSync(backups).filter((name) => name.endsWith(MANAGED_SUFFIX));
  assert.equal(names.length, 1);
  const copy = candidate(path.join(backups, names[0]));
  assert(copy?.generation && verifiedBytes(copy, copy.file));
  for (const suffix of SQLITE_SIDE_FILE_SUFFIXES)
    assert(!fs.lstatSync(db + suffix, { throwIfNoEntry: false }));
  const reference: Publication = {
    name: names[0],
    source: hash('sha256', fs.readFileSync(db)),
    payload: hash('sha256', fs.readFileSync(copy.file)),
    key: hash('sha256', fs.readFileSync(path.join(root, '.carta-restore.key'))),
    receipt: hash('sha256', copy.generation.proof.name),
  };
  assert(reference.source === reference.payload);
  fs.writeFileSync(path.join(root, 'publication.json'), JSON.stringify(reference), {
    flag: 'wx',
    mode: 0o600,
  });
}

function interceptMoves() {
  const mkdir = fs.mkdirSync;
  fs.mkdirSync = ((file, options) => {
    const result = mkdir(file, options);
    if (file === marker && point === 'ambiguous creation') throw failure();
    return result;
  }) as typeof fs.mkdirSync;
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    const source = String(from);
    const target = String(to);
    if (target === db) {
      recordPublication();
      interrupt('before database');
    }
    rename(from, to);
    if (target === db) {
      interrupt('after database');
      if (point === 'ambiguous database') throw failure();
    }
    if (path.basename(path.dirname(target)).startsWith('.pre-restore-')) {
      interrupt('outgoing');
      if (point === 'ambiguous outgoing') throw failure();
    }
    if (path.basename(path.dirname(source)).startsWith('.restore-')) {
      interrupt('incoming');
      if (point === 'ambiguous incoming') throw failure();
    }
    if (path.basename(path.dirname(target)).startsWith('.restore-')) {
      interrupt('rollback');
      if (point === 'ambiguous rollback') throw failure();
    }
  };
  const connect = prisma.$connect.bind(prisma);
  const copy = fs.copyFileSync;
  fs.copyFileSync = (source, target, flags) => {
    copy(source, target, flags);
    if (target === db && point === 'rollback corruption') {
      const bytes = fs.readFileSync(db);
      bytes[bytes.length - 1] ^= 1;
      fs.writeFileSync(db, bytes);
    }
    if (target === db && point === 'rollback journal')
      fs.writeFileSync(db + '-journal', 'unexpected');
  };
  const attempts: string[] = [];
  prisma.$connect = async () => {
    interrupt('before reconnect');
    if (!attempts.length && point?.includes('rollback')) {
      attempts.push('refused');
      throw failure();
    }
    await connect();
    attempts.push('connected');
  };
  const remove = fs.rmdirSync;
  fs.rmdirSync = (file) => {
    if (file === marker) interrupt('before release');
    if (file === marker && point === 'release refused') throw failure();
    remove(file);
    if (file === marker) interrupt('after release');
    if (file === marker && point === 'ambiguous removal') throw failure();
  };
  return attempts;
}

async function checkPair(request: ReturnType<typeof supertest>, old: string) {
  const state = process.env.EXPECTED_STATE as RestoreState;
  const rows = await prisma.cocktail.findMany({
    select: { name: true, imagePath: true },
    orderBy: { id: 'asc' },
  });
  assert.deepEqual(rows, [
    { name: state, imagePath: 'same.jpg' },
    { name: 'Nested', imagePath: 'nested%2Fextra.jpg' },
  ]);
  const settings = await request.get('/api/public/settings').expect(200);
  assert.equal(settings.body.siteName, process.env.EXPECTED_NAME);
  for (const file of ['same.jpg', 'nested/extra.jpg', 'nested%252Fextra.jpg', state + '.jpg']) {
    const photo = await request.get('/uploads/' + file).expect(200);
    assert.deepEqual(photo.body, fs.readFileSync(path.join(root, state + '.jpeg')));
  }
  await request.get('/uploads/' + (state === 'A' ? 'B' : 'A') + '.jpg').expect(404);
  await request
    .get('/api/auth/me')
    .set('Authorization', old)
    .expect(process.env.OLD_STATUS === 'valid' ? 200 : 401);
}

async function probe(server: http.Server) {
  const request = supertest(server);
  const old = 'Bearer ' + process.env.OLD_SESSION;
  const current = 'Bearer ' + process.env.NEW_SESSION;
  const mode = process.env.SQLITE_WAL === 'false' ? 'delete' : 'wal';
  assert.deepEqual(await prisma.$queryRaw`PRAGMA main.journal_mode`, [{ journal_mode: mode }]);
  if (point === 'restart') return checkPair(request, old);
  const attempts = interceptMoves();
  if (point === 'retaining') {
    fs.promises.copyFile = async () => {
      assert(!fs.existsSync(marker));
      await request.get('/api/backup/export').expect(409);
      await request.post('/api/backup/import').expect(409);
      await request.get('/api/public/settings').expect(200);
      await request
        .put('/api/settings')
        .set('Authorization', current)
        .send({ siteName: 'Accepted' })
        .expect(200);
      interrupt('retaining');
    };
  }
  const french = process.env.SQLITE_WAL === 'false';
  const response = await request
    .post('/api/backup/import')
    .set('Authorization', old)
    .set('Accept-Language', french ? 'fr' : 'en')
    .attach('backup', path.join(root, 'input.zip'));
  if (point === 'success' || point === 'ambiguous removal') {
    assert.equal(response.status, 200);
    return;
  }
  assert.equal(response.status, 500);
  assert.deepEqual(response.body, {
    error: french ? 'Erreur interne du serveur' : 'Internal server error',
  });
  if (point === 'safe rollback') {
    assert.deepEqual(attempts, ['refused', 'connected']);
    await request.get('/api/health').expect(200);
    return;
  }
  assert(fs.existsSync(marker));
  await request.get('/api/health').expect(503);
  await request.get('/api/public/settings').expect(503);
  await request.get('/api/settings').set('Authorization', old).expect(503);
  await request.post('/api/mcp').expect(503);
  await request
    .put('/api/settings')
    .set('Authorization', old)
    .send({ siteName: 'Unsafe' })
    .expect(503);
  await request.get('/uploads/same.jpg').expect(503);
  await request.head('/uploads/B.jpg').expect(503);
  await request.get('/api/backup/export').expect(409);
}

// Bind only the child's ephemeral loopback port. Probe after startup and
// use the application's normal signal handler on non-interrupted paths.
Object.assign(app, {
  listen(_port: number, ready: () => void) {
    const server = http.createServer(app);
    return server.listen(0, '127.0.0.1', () => {
      ready();
      void probe(server).then(
        () => process.kill(process.pid, 'SIGTERM'),
        (error) => {
          console.error(error);
          process.exit(1);
        },
      );
    });
  },
});
