import fs from 'fs';
import path from 'path';
import { describeError } from '../utils/describeError';
import { scanPhotos, type UploadsCheckDb } from './photoInventory';

/**
 * Startup check of the folder that holds the cocktail photos.
 *
 * Since v1.5.0 the image reads and writes photos in /app/uploads, while v1.4.0
 * used /uploads. An instance that still mounts its photos on /uploads starts
 * without error, serves no photo, and loses every new upload at the next
 * container recreation. This check finds both symptoms so the admin is warned.
 */

export interface UploadsCheckOptions {
  uploadDir: string;
  /** Mount table of the current process (Linux only). */
  mountInfoPath?: string;
  /** Files that only exist inside a container: Docker, then Podman. */
  containerMarkers?: string[];
}

interface UploadMount {
  uploadDir: string;
  inContainer: boolean;
  /**
   * True when the folder, or one of its parents other than `/`, is a mount
   * (volume or bind mount), so its files survive a container recreation.
   * Null when the mount table cannot be read (not Linux).
   */
  onMount: boolean | null;
}

export interface UploadsCheckResult extends UploadMount {
  /** Cocktails that reference a photo. */
  referencedPhotos: number;
  /** Referenced photos whose file is not in the folder. */
  missingPhotos: number;
  possibleOrphans: number;
  orphanBytes: number;
}

const DEFAULT_MOUNT_INFO_PATH = '/proc/self/mountinfo';
const DEFAULT_CONTAINER_MARKERS = ['/.dockerenv', '/run/.containerenv'];
const UPGRADING_GUIDE = 'https://github.com/Lulu300/carta-cocktail/blob/main/UPGRADING.md';
// Moving photos from another mount to the upload folder
const MOVE_MOUNT_GUIDE = `${UPGRADING_GUIDE}#v150`;
// Rescuing photos stored inside the container, then mounting the folder
const RESCUE_PHOTOS_GUIDE = `${UPGRADING_GUIDE}#v160`;

/** The kernel escapes spaces, tabs, newlines and backslashes as octal (`\040`). */
function unescapeMountPath(field: string): string {
  return field.replace(/\\([0-7]{3})/g, (_, octal: string) =>
    String.fromCharCode(parseInt(octal, 8)),
  );
}

/** Mount points listed in a /proc/<pid>/mountinfo file (5th field of each line). */
export function parseMountPoints(mountInfo: string): string[] {
  return mountInfo
    .split('\n')
    .map((line) => line.split(' ')[4])
    .filter((field): field is string => Boolean(field))
    .map(unescapeMountPath);
}

function isInside(folder: string, parent: string): boolean {
  const relative = path.relative(parent, folder);
  const outside =
    relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
  return !outside;
}

/** Whether a mount other than the root file system holds the folder. */
export function isOnMount(folder: string, mountPoints: string[]): boolean {
  return mountPoints.some((mountPoint) => mountPoint !== '/' && isInside(folder, mountPoint));
}

/** Follows symbolic links, so the path matches the one in the mount table. */
function realPathOrSelf(folder: string): string {
  try {
    return fs.realpathSync(folder);
  } catch {
    return folder;
  }
}

function readMountPoints(mountInfoPath: string): string[] | null {
  try {
    return parseMountPoints(fs.readFileSync(mountInfoPath, 'utf8'));
  } catch {
    return null;
  }
}

function checkMount(options: UploadsCheckOptions): UploadMount {
  const {
    uploadDir,
    mountInfoPath = DEFAULT_MOUNT_INFO_PATH,
    containerMarkers = DEFAULT_CONTAINER_MARKERS,
  } = options;
  const inContainer = containerMarkers.some((marker) => fs.existsSync(marker));
  const mountPoints = readMountPoints(mountInfoPath);
  const onMount = mountPoints === null ? null : isOnMount(realPathOrSelf(uploadDir), mountPoints);
  return { uploadDir, inContainer, onMount };
}

/** Read-only. Callers never get file or cocktail names. */
async function withPhotoCounts(
  db: UploadsCheckDb,
  mount: UploadMount,
): Promise<UploadsCheckResult> {
  const { references, missingPhotos, candidates } = await scanPhotos(db, mount.uploadDir);
  return {
    ...mount,
    referencedPhotos: references.length,
    missingPhotos,
    possibleOrphans: candidates.length,
    orphanBytes: candidates.reduce((sum, file) => sum + file.size, 0),
  };
}

export function checkUploads(db: UploadsCheckDb, options: UploadsCheckOptions) {
  return withPhotoCounts(db, checkMount(options));
}

function mountWarnings(result: UploadMount): string[] {
  const warnings: string[] = [];
  if (result.inContainer && result.onMount === false) {
    warnings.push(
      `[uploads] WARNING: the upload folder ${result.uploadDir} is not a mounted volume or host folder. ` +
        'Photos stored there are lost when the container is recreated (at the next update at the latest). ' +
        `Before recreating it, copy them out with \`docker cp <backend container>:${result.uploadDir}/. ./uploads-rescue/\`, ` +
        `then mount a volume or host folder on ${result.uploadDir} and copy the photos back: ` +
        `see ${RESCUE_PHOTOS_GUIDE} ("Check that the photos are on a mount", then "After upgrading").`,
    );
  }
  return warnings;
}

/**
 * Warnings for the server log, in English. Empty when everything is fine.
 * Outside a container (local development) the folder is not expected to be a mount.
 */
export function formatUploadsWarnings(result: UploadsCheckResult): string[] {
  const warnings = mountWarnings(result);
  if (result.missingPhotos > 0) {
    warnings.push(
      `[uploads] WARNING: ${result.missingPhotos} of ${result.referencedPhotos} cocktail photos are missing from ${result.uploadDir}. ` +
        `If they are in another folder or volume, mount it on ${result.uploadDir}: see ${MOVE_MOUNT_GUIDE}.`,
    );
  }
  if (result.possibleOrphans) {
    warnings.push(
      `[uploads] WARNING: ${result.possibleOrphans} possible orphan photo files (${result.orphanBytes} bytes). ` +
        'Check with cleanup-photos.js offline before considering removal. See docs/operations.md.',
    );
  }
  return warnings;
}

/**
 * Runs the check at startup and logs its warnings. Never throws: a failing
 * check must not keep the server from starting.
 */
export async function reportUploadsCheck(
  db: UploadsCheckDb,
  options: UploadsCheckOptions,
  logger: Pick<Console, 'warn'> = console,
): Promise<UploadsCheckResult | null> {
  // A failed directory read must not suppress the warning about losing uploads
  // on the next container recreation. Do not invent counts for a failed scan.
  let mount: UploadMount | undefined;
  try {
    mount = checkMount(options);
    const result = await withPhotoCounts(db, mount);
    formatUploadsWarnings(result).forEach((warning) => logger.warn(warning));
    return result;
  } catch (error) {
    if (mount) mountWarnings(mount).forEach((warning) => logger.warn(warning));
    logger.warn(`[uploads] Startup check of ${options.uploadDir} skipped: ${describeError(error)}`);
    return null;
  }
}
