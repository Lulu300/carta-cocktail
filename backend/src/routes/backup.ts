import { Router, Response } from 'express';
import { pipeline } from 'stream/promises';
import fs from 'fs';
import os from 'os';
import multer from 'multer';
import { beforeUpload, finishRequest } from '../middleware/maintenance';
import { AuthRequest } from '../middleware/auth';
import { BadRequestError, PayloadTooLargeError } from '../errors';
import {
  MAX_BACKUP_UPLOAD_BYTES,
  beginExport,
  removeRestoreArtifact,
  withBackupArchive,
  restoreBackup,
} from '../services/backupService';
import { apiDocs } from '../openapi/routeDoc';
import { BackupRestoreResult } from '../validation/backup';

const router = Router();
const doc = apiDocs('Backup');

const BACKUP_FIELD = 'backup';

// On disk rather than in memory: an archive can weigh hundreds of megabytes
const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: MAX_BACKUP_UPLOAD_BYTES, files: 1 },
});

const receiveBackup = upload.single(BACKUP_FIELD);

router.get(
  '/export',
  doc({
    operationId: 'exportBackup',
    summary: 'Download a backup',
    description:
      'A ZIP archive of the database and the photos, checked against the restore limits before download. Backups allow 10 requests in 15 minutes.',
    responses: {
      200: {
        description: 'The archive, `backup-<date>.zip`.',
        content: { 'application/zip': 'binary' },
        headers: { 'Content-Disposition': 'attachment; filename=backup-<yyyy-mm-dd>.zip' },
      },
    },
    errors: {
      400: 'A main photo is missing or the backup exceeds 5,000 entries or 500 MiB extracted.',
      409: 'A restore is running, an upload disappeared during export, or the photos folder contains a special file such as a named pipe.',
      413: 'The ZIP exceeds 200 MiB.',
    },
  }),
  async (_req: AuthRequest, res: Response) => {
    if (res.closed) return;
    const endExport = beginExport();
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    try {
      await withBackupArchive(controller.signal, async (zipPath) => {
        // Release immediately on close. The file reader can settle after a client
        // has already submitted the downloaded ZIP for restore.
        res.once('close', endExport);
        const date = new Date().toISOString().slice(0, 10);
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename=backup-${date}.zip`);
        // A cut download must also fail for clients such as curl used by cron.
        res.setHeader('Content-Length', fs.statSync(zipPath).size);
        await pipeline(fs.createReadStream(zipPath), res);
      });
    } catch (error) {
      if (!res.closed) throw error;
    } finally {
      endExport();
    }
  },
);

router.post(
  '/import',
  doc({
    operationId: 'restoreBackup',
    summary: 'Restore a backup',
    description:
      'Replaces the database and the photos with those of the archive, and ends every session, this one included.',
    upload: {
      field: BACKUP_FIELD,
      description: 'A ZIP archive made by `GET /api/backup/export`.',
      maxBytes: MAX_BACKUP_UPLOAD_BYTES,
    },
    responses: { 200: BackupRestoreResult },
    errors: {
      400: 'Missing, invalid or newer backup, foreign key violations (count in details.foreignKeyViolations), missing main photos, conflicting photo names, a photo of a sub-folder that cannot be put back there, more than 5,000 entries or over 500 MiB extracted.',
      409: 'Another restore or an export is running.',
    },
  }),
  beforeUpload,
  (req, res, next) => {
    receiveBackup(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        return next(new PayloadTooLargeError('errors.backupZipTooLarge'));
      }
      next(error);
    });
  },
  async (req: AuthRequest, res: Response) => {
    if (!req.file) throw new BadRequestError('errors.noFileUploaded');

    try {
      // Hand off from the authenticated upload to the exclusive restore in
      // the same turn. Otherwise the restore would wait for its own request.
      finishRequest(req);
      const { skippedFiles, restartRecommended } = await restoreBackup(req.file.path);
      res.json({ message: req.t('backup.restored'), skippedFiles, restartRecommended });
    } finally {
      removeRestoreArtifact(req.file.path, 'uploaded ZIP');
    }
  },
);

export default router;
