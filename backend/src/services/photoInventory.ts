import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import type { PrismaClient } from '../generated/prisma/client';
import { derivedVariantNames } from './cocktail/imageVariants';

export const UPLOADS_STAGING_PREFIX = '.restore-';
export const UPLOADS_ASIDE_PREFIX = '.pre-restore-';

export function isRestoreFolder(name: string): boolean {
  return name.startsWith(UPLOADS_STAGING_PREFIX) || name.startsWith(UPLOADS_ASIDE_PREFIX);
}

/** Only the cocktail table is read: any client or transaction client fits. */
export type UploadsCheckDb = Pick<PrismaClient, 'cocktail'>;

/** One name per cocktail. Older backups can lack every column added since the first uploads. */
export async function referencedPhotos(db: UploadsCheckDb): Promise<string[]> {
  const cocktails = await db.cocktail.findMany({
    where: { imagePath: { not: null } },
    select: { imagePath: true },
  });
  return cocktails
    .map((cocktail) => cocktail.imagePath)
    .filter((imagePath): imagePath is string => Boolean(imagePath));
}

/** Backups check the archive or staging area, never photos on the live instance. */
export function countMissingPhotos(
  references: Iterable<string>,
  hasPhoto: (name: string) => boolean,
): number {
  let missing = 0;
  for (const name of references) {
    if (!hasPhoto(name)) missing++;
  }
  return missing;
}

const uuid = z.uuidv4();

function modernOriginal(name: string): boolean {
  return name.endsWith('.webp') && uuid.safeParse(name.slice(0, -5)).success;
}

/** Keep all references for cleanup, including copies of old and missing photos.
 * Export can omit only unreferenced copies of decodable modern originals. */
export function photoReferences(originals: ReadonlySet<string>) {
  const protectedNames = new Set(originals);
  const copies = new Map<string, string>();
  for (const original of originals) {
    const modern = modernOriginal(original);
    for (const name of derivedVariantNames(original)) {
      protectedNames.add(name);
      if (modern && !originals.has(name)) copies.set(name, original);
    }
  }
  return { protectedNames, copies, sources: new Set(copies.values()) };
}

/** A naming match only. The offline command must also inspect the contents. */
function candidateOriginal(name: string): string | undefined {
  const original = name.slice(0, 36) + '.webp';
  if (!modernOriginal(original) || name !== name.toLowerCase()) return;
  if (name === original || derivedVariantNames(original).includes(name)) return original;
}

function inspectCandidate(dir: string, name: string) {
  const original = candidateOriginal(name);
  if (!original) return;
  const stat = fs.lstatSync(path.join(dir, name));
  if (stat.isFile() && stat.nlink === 1) return { name, original, size: stat.size };
}

function ambiguousReference(name: string) {
  return (
    name.includes('/') ||
    name.includes('\\') ||
    name.includes('\0') ||
    name === '.' ||
    name === '..'
  );
}

function rootEntries(dir: string) {
  // Before the first upload the folder may not exist. Still report lost originals.
  if (!fs.statSync(dir, { throwIfNoEntry: false })) return [];
  return fs.readdirSync(dir, { withFileTypes: true });
}

export async function scanPhotos(db: UploadsCheckDb, dir: string) {
  const references = await referencedPhotos(db);
  const { protectedNames } = photoReferences(new Set(references));
  // A case-sensitive comparison could delete a live file on a case-insensitive volume.
  const used = new Set([...protectedNames].map((name) => name.toLowerCase()));
  const present = new Set<string>();
  const candidates = [];
  let unknown = 0;
  let unsafe = references.some(ambiguousReference);
  for (const entry of rootEntries(dir)) {
    const name = entry.name;
    const active = used.has(name.toLowerCase());
    if (entry.isFile()) present.add(name);
    if (!entry.isFile()) {
      if (active) unsafe = true;
      unknown++;
      continue;
    }
    if (active) continue;
    const candidate = inspectCandidate(dir, name);
    if (candidate) candidates.push(candidate);
    else unknown++;
  }
  const missingPhotos = countMissingPhotos(references, (name) => present.has(name));
  return { references, missingPhotos, candidates, unknown, unsafe };
}
