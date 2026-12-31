import fs from 'fs';
import path from 'path';
import multer from 'multer';
import type { Cocktail } from '../../generated/prisma/client';
import { prisma } from '../../lib/prisma';
import { NotFoundError } from '../../errors';
import { describeError } from '../../utils/describeError';
import { ambiguousReference, referencedPhotos } from '../photoInventory';
import { derivedVariantNames, safeUploadPath, storeUploadedImage } from './imageVariants';

/** Accepted image extensions and the only MIME type each one may come with. */
const IMAGE_MIME_TYPES = new Map([
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
]);

/** Largest cocktail photo accepted, this size included (multer's fileSize, see backend/AGENTS.md). */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** The media types of the photos a cocktail accepts, each with its file extension. */
export const ACCEPTED_IMAGE_TYPES = [...new Set(IMAGE_MIME_TYPES.values())];

function extensionOf(file: Express.Multer.File): string {
  return path.extname(file.originalname).toLowerCase();
}

function isAcceptedImage(file: Express.Multer.File): boolean {
  return IMAGE_MIME_TYPES.get(extensionOf(file)) === file.mimetype;
}

/**
 * Multer middleware for a cocktail photo. A refused file leaves `req.file` empty.
 * The file stays in memory (MAX_IMAGE_BYTES at most): only its resized copies
 * reach the disk, never the upload itself with its EXIF metadata.
 */
export const imageUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => cb(null, isAcceptedImage(file)),
  limits: { fileSize: MAX_IMAGE_BYTES },
});

// Best effort: a file left behind costs some disk space, while failing here would
// report an error for a database change that already happened.
async function deleteFileQuietly(filePath: string): Promise<void> {
  try {
    await fs.promises.unlink(filePath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') console.warn(`[uploads] Could not delete ${filePath}: ${code ?? error}`);
  }
}

function pathsWithCopies(imagePath: string): string[] {
  // Checked first: `..` is no photo, but the names of its copies would pass
  const photo = safeUploadPath(imagePath);
  if (!photo) return [];
  const copies = derivedVariantNames(imagePath).map(safeUploadPath);
  return [photo, ...copies.filter((filePath) => filePath !== null)];
}

/** A literal filename may point to a different photo in a URL. Never try to resolve it here. */
async function referencedPaths(): Promise<Set<string>> {
  const paths = new Set<string>();
  for (const name of await referencedPhotos(prisma)) {
    if (ambiguousReference(name)) throw new Error('Ambiguous photo reference in an upload URL');
    const filePath = safeUploadPath(name);
    if (filePath) paths.add(filePath);
  }
  return paths;
}

/**
 * Identity of the file the volume finds under a path, or undefined when there is none.
 * Two spellings the volume takes for one name (case, Unicode) have the same identity.
 */
async function fileIdentity(filePath: string) {
  try {
    // bigint: a large inode number loses its last digits in a double
    const { dev, ino, nlink } = await fs.promises.stat(filePath, { bigint: true });
    return { key: `${dev}:${ino}`, linked: nlink > 1n };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * Files of a photo that no recipe uses as its own photo. While a recipe still has
 * this very photo, its copies stay too. Throws when the database or the volume cannot tell.
 */
async function unusedFiles(imagePath: string): Promise<string[]> {
  const filePaths = pathsWithCopies(imagePath);
  if (filePaths.length === 0) return [];
  const references = await referencedPaths();
  if (references.has(filePaths[0])) return [];
  // Never schedule a missing candidate. A backfill can publish it under a
  // referenced spelling between these two rounds of lookups.
  const identities = await Promise.all(filePaths.map(fileIdentity));
  const remaining = await Promise.all([...references].map(fileIdentity));
  const used = new Set(remaining.map((identity) => identity?.key));
  for (const identity of identities) {
    if (identity?.linked && used.has(identity.key)) {
      throw new Error('Shared file has multiple hard links');
    }
  }
  if (identities[0] && used.has(identities[0].key)) return [];
  // Keep exact references even if the two lookups disagree (e.g. backfill just wrote a copy).
  return filePaths.filter(
    (file, index) => !references.has(file) && identities[index] && !used.has(identities[index].key),
  );
}

/**
 * Deletes a photo that a recipe no longer has, and its smaller copies, except the files
 * another recipe uses as its own photo. Never throws, and deletes nothing when the check
 * fails: an extra file can be removed later, a lost photo cannot be brought back.
 *
 * Call it once the recipe is changed or deleted. No request gives a recipe the name of an
 * existing photo, and a restore waits for this work to end: a reference can disappear
 * during the check, never appear. The last of several recipes deletes the file they share.
 */
export async function removeImageFile(imagePath: string): Promise<void> {
  try {
    await Promise.all((await unusedFiles(imagePath)).map(deleteFileQuietly));
  } catch (error) {
    console.warn(
      `[uploads] Kept ${imagePath} and its copies, their use was not checked: ${describeError(error)}`,
    );
  }
}

/** The row without its version. */
type StoredCocktail = Omit<Cocktail, 'recipeVersion'>;

/**
 * Stores the uploaded photo and its copies, then deletes the previous photo.
 * If the cocktail does not exist or the update fails, the stored files are deleted.
 */
export async function setImage(id: number, file: Express.Multer.File): Promise<StoredCocktail> {
  const imagePath = await storeUploadedImage(file.buffer);
  let result: { cocktail: StoredCocktail; previousImagePath: string | null };
  try {
    result = await prisma.$transaction(async (tx) => {
      const existing = await tx.cocktail.findUnique({ where: { id }, select: { imagePath: true } });
      if (!existing) throw new NotFoundError();
      const cocktail = await tx.cocktail.update({
        where: { id },
        data: { imagePath },
        // The client did not read the recipe with this answer: it must not get its version
        omit: { recipeVersion: true },
      });
      return { cocktail, previousImagePath: existing.imagePath };
    });
  } catch (error) {
    // The name is new and no recipe got it: delete without a check that could fail as well
    await Promise.all(pathsWithCopies(imagePath).map(deleteFileQuietly));
    throw error;
  }
  if (result.previousImagePath) await removeImageFile(result.previousImagePath);
  return result.cocktail;
}
