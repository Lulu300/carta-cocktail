import fs from 'node:fs';
import http from 'node:http';
import { expect, it, vi } from 'vitest';
import app from '../app';
import { config } from '../config';
import { restoreBackup, withBackupArchive } from '../services/backupService';
import { gate } from '../test/gate';
import { authHeader, listenOnLoopback, prisma, request } from '../test/helpers';
import { holdNextAuthentication, setupRestoreTests } from '../test/restore';

setupRestoreTests();

const uploads = [
  { path: '/api/backup/import', field: 'backup', file: 'backup.zip' },
  { path: '/api/cocktails/1/image', field: 'image', file: 'photo.jpg' },
  { path: '/api/bottles/import/preview', field: 'file', file: 'bottles.csv' },
];

async function startUpload({ path, field, file }: (typeof uploads)[number]) {
  const server = http.createServer(app);
  const listener = await listenOnLoopback(server);
  const incoming = new Promise<http.IncomingMessage>((resolve) => server.once('request', resolve));
  const client = http.request({
    method: 'POST',
    host: '127.0.0.1',
    port: listener.port,
    path,
    headers: { ...authHeader(), 'Content-Type': 'multipart/form-data; boundary=partial' },
  });
  client.on('error', () => {});
  client.write(
    '--partial\r\n' +
      `Content-Disposition: form-data; name="${field}"; filename="${file}"\r\n` +
      'Content-Type: image/jpeg\r\n\r\npartial bytes',
  );
  const req = await incoming;
  const closed = new Promise<void>((resolve) => req.once('close', resolve));
  const pipe = vi.spyOn(req, 'pipe');
  return {
    pipe,
    async abort() {
      client.destroy();
      await closed;
      expect(req.complete).toBe(false);
    },
    close() {
      client.destroy();
      listener.close();
    },
  };
}

async function expectRestore(restoring: ReturnType<typeof restoreBackup>) {
  const settled = vi.fn();
  void restoring.then(settled, settled);
  await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce(), { timeout: 2000 });
  await expect(restoring).resolves.toMatchObject({ skippedFiles: 0 });
  await request.get('/api/health').expect(200);
  expect(fs.readdirSync(config.uploadDir)).toEqual([]);
}

it.each(uploads)(
  'drains $field aborted before Multer subscribes',
  async (route) => {
    await withBackupArchive(new AbortController().signal, async (zipPath) => {
      const finished = vi.fn();
      const auth = holdNextAuthentication(finished);
      const upload = await startUpload(route);
      const write = vi.spyOn(fs, 'createWriteStream');
      try {
        await auth.held;
        await upload.abort();
        const checkpoint = vi.spyOn(prisma, '$queryRawUnsafe');
        const restoring = restoreBackup(zipPath);
        // A disconnected request is still in auth. The switch must wait for it.
        if (route.field === 'file') {
          await vi.waitFor(async () => {
            await request.get('/api/health').expect(503);
          });
        } else {
          await request.get('/api/public/settings').expect(200);
        }
        expect(checkpoint).not.toHaveBeenCalled();
        auth.release();
        await expectRestore(restoring);
        expect(finished).toHaveBeenCalledBefore(checkpoint);
        expect(upload.pipe).not.toHaveBeenCalled();
        expect(write).not.toHaveBeenCalled();
      } finally {
        auth.release();
        upload.close();
      }
    });
  },
  6000,
);

it.each(uploads)(
  'drains $field aborted during multipart parsing',
  async (route) => {
    await withBackupArchive(new AbortController().signal, async (zipPath) => {
      const auth = holdNextAuthentication();
      const upload = await startUpload(route);
      const write = vi.spyOn(fs, 'createWriteStream');
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const cleanup = gate();
      try {
        await auth.held;
        auth.release();
        await vi.waitFor(() => expect(upload.pipe).toHaveBeenCalled());
        const disk = route.field === 'backup';
        if (disk) await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
        const partial = write.mock.calls[0]?.[0];
        const removed = vi.fn();
        if (disk) {
          await vi.waitFor(() => expect(fs.existsSync(partial)).toBe(true));
          const unlink = fs.unlink;
          vi.spyOn(fs, 'unlink').mockImplementationOnce((name, done) => {
            void cleanup.wait().then(() =>
              unlink(name, (error) => {
                removed(name);
                done(error);
              }),
            );
          });
        }
        await upload.abort();
        if (disk) await cleanup.held;
        const checkpoint = vi.spyOn(prisma, '$queryRawUnsafe');
        const restoring = restoreBackup(zipPath);
        if (disk) await request.get('/api/public/settings').expect(200);
        cleanup.release();
        await expectRestore(restoring);
        if (disk) {
          expect(removed).toHaveBeenCalledWith(partial);
          expect(removed).toHaveBeenCalledBefore(checkpoint);
          expect(fs.existsSync(partial)).toBe(false);
        } else expect(write).not.toHaveBeenCalled();
      } finally {
        auth.release();
        cleanup.release();
        upload.close();
      }
    });
  },
  6000,
);
