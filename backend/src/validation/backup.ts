import { z } from 'zod';
import { BadRequestError, PayloadTooLargeError } from '../errors';

// Responses of routes/backup.ts. The export answers a ZIP archive, not JSON.

export const BackupRestoreResult = z.strictObject({
  message: z.string(),
  /** Files of uploads/ that were not restored: not an image, or a file name already restored. */
  skippedFiles: z.number().int(),
  /** The backup has an older database schema: the backend applies the missing migrations when it restarts. */
  restartRecommended: z.boolean(),
});

/** Inclusive limits. The ZIP size includes its headers and central directory. */
export const BACKUP_LIMITS = {
  entries: 5000,
  extractedBytes: 500 * 1024 ** 2,
  zipBytes: 200 * 1024 ** 2,
};

/** Count every entry, including directories, metadata and the database, on both paths. */
export class BackupBudget {
  private entries = 0;
  private extractedBytes = 0;
  private zipBytes = 0;

  addEntry(size = 0): void {
    if (++this.entries > BACKUP_LIMITS.entries) {
      throw new BadRequestError('errors.backupTooManyEntries');
    }
    this.addExtractedBytes(size);
  }

  addExtractedBytes(bytes: number): void {
    this.extractedBytes += bytes;
    if (this.extractedBytes > BACKUP_LIMITS.extractedBytes) {
      throw new BadRequestError('errors.backupExtractedTooLarge');
    }
  }

  addZipBytes(bytes: number): void {
    this.zipBytes += bytes;
    if (this.zipBytes > BACKUP_LIMITS.zipBytes) {
      throw new PayloadTooLargeError('errors.backupZipTooLarge');
    }
  }
}
