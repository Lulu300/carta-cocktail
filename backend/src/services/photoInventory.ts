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

/** On a case-insensitive volume a second spelling can claim the same file.
 * Only defer a copy for export if exactly one modern original owns it. */
export function photoReferences(originals: ReadonlySet<string>) {
  const used = new Set([...originals].map((name) => name.toLowerCase()));
  const owners = new Map<string, [copy: string, original: string]>();
  for (const original of originals) {
    const modern = modernOriginal(original);
    for (const name of derivedVariantNames(original)) {
      const key = name.toLowerCase();
      // Different extensions share a stem. Once claimed, never allow a later
      // source to make the copy eligible again, regardless of SQLite row order.
      if (used.has(key)) owners.delete(key);
      else if (modern) owners.set(key, [name, original]);
      used.add(key);
    }
  }
  // Match exact archive names only. A case-sensitive host may hold both spellings.
  const exclusiveCopies = new Map(owners.values());
  return { used, exclusiveCopies, sources: new Set(exclusiveCopies.values()) };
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

/** The frontend interpolates imagePath into both src and srcset. URL parsing,
 * decoding and srcset separators can turn a literal name into another request.
 * Refuse cleanup only, leaving legacy names intact on backup and restore. */
export function ambiguousReference(name: string) {
  return name === '.' || name === '..' || /[/\\#?%,\s\p{Cc}]/u.test(name);
}

function rootEntries(dir: string) {
  // Before the first upload the folder may not exist. Still report lost originals.
  if (!fs.statSync(dir, { throwIfNoEntry: false })) return [];
  return fs.readdirSync(dir, { withFileTypes: true });
}

export async function scanPhotos(db: UploadsCheckDb, dir: string) {
  const references = await referencedPhotos(db);
  const { used } = photoReferences(new Set(references));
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
