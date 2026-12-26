import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { config } from '../config';
import { resolveDatabasePath } from '../lib/databasePath';
import { prisma } from '../lib/prisma';
import { MAX_IMAGE_BYTES } from './cocktail/cocktailImage';
import { matchesStoredVariant } from './cocktail/imageVariants';
import { isRestoreFolder, scanPhotos } from './photoInventory';

function identity(stat: fs.BigIntStats) {
  return `${stat.dev}:${stat.ino}`;
}

function installation() {
  const dir = config.uploadDir;
  const root = fs.lstatSync(dir, { bigint: true });
  const database = fs.lstatSync(resolveDatabasePath(), { bigint: true });
  if (
    !root.isDirectory() ||
    !database.isFile() ||
    fs.realpathSync(dir).split(path.sep).some(isRestoreFolder)
  ) {
    throw new Error('Unsafe database or upload directory');
  }
  return `${identity(database)}:${identity(root)}`;
}

function fingerprint(stat: fs.BigIntStats) {
  if (!stat.isFile() || stat.nlink !== 1n || stat.size > MAX_IMAGE_BYTES) {
    throw new Error('Unexpected photo file');
  }
  return `${identity(stat)}:${stat.size}:${stat.ctimeNs}:${stat.mtimeNs}`;
}

/** Bind the selection to this installation, directory entry and its actual bytes.
 * Never open a path supplied on the command line. */
function readCandidate(name: string, instance: string) {
  const file = path.join(config.uploadDir, name);
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
  );
  try {
    const before = fingerprint(fs.fstatSync(fd, { bigint: true }));
    const content = fs.readFileSync(fd);
    const digest = createHash('sha256')
      .update(`${instance}:${name}:${before}:`)
      .update(content)
      .digest('hex');
    if (fingerprint(fs.lstatSync(file, { bigint: true })) !== before) {
      throw new Error('Photo changed while reading');
    }
    return { content, selection: `${name}@${digest}` };
  } finally {
    fs.closeSync(fd);
  }
}

async function currentPhotos(instance: string) {
  if (installation() !== instance) throw new Error('Installation changed');
  const inventory = await scanPhotos(prisma, config.uploadDir);
  if (inventory.unsafe || installation() !== instance)
    throw new Error('Cannot verify photo references');
  return inventory;
}

export async function previewCleanup() {
  const instance = installation();
  const inventory = await currentPhotos(instance);
  const candidates = [];
  let unknown = inventory.unknown;
  for (const file of inventory.candidates) {
    if (file.size > MAX_IMAGE_BYTES) {
      unknown++;
      continue;
    }
    const { content, selection } = readCandidate(file.name, instance);
    if (await matchesStoredVariant(file.original, file.name, content)) {
      candidates.push({ ...file, selection });
    } else unknown++;
  }
  return { instance, candidates, unknown, missingPhotos: inventory.missingPhotos };
}

/** The process must have exclusive access. No portable atomic compare-and-unlink
 * exists. Leave no async gap between the last identity check and unlink. */
export async function removeSelectedPhotos(
  preview: Awaited<ReturnType<typeof previewCleanup>>,
  selections: string[],
  removed: string[],
) {
  const known = new Map(preview.candidates.map((file) => [file.selection, file.name]));
  if (!selections.length || new Set(selections).size !== selections.length) return false;
  if (!selections.every((key) => known.has(key))) return false;

  for (const selection of selections) {
    const name = known.get(selection)!;
    const { candidates } = await currentPhotos(preview.instance);
    if (!candidates.some((file) => file.name === name)) return false;
    if (readCandidate(name, preview.instance).selection !== selection) return false;
    fs.unlinkSync(path.join(config.uploadDir, name));
    removed.push(name);
  }
  return true;
}
