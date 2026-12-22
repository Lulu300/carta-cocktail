import fs from 'fs';
import os from 'os';
import path from 'path';

/** Compares normalized paths, so a redundant separator or a sibling name prefix cannot mislead. */
export function isDirectChild(parent: string, directory: string): boolean {
  return path.dirname(path.resolve(directory)) === path.resolve(parent);
}

/** Only the folder setup.ts created for this test file may receive uploads and be cleared. */
export function isSuiteUploadDir(directory: string, tmpDir = os.tmpdir()): boolean {
  const suiteDir = process.env.CARTA_TEST_UPLOAD_DIR;
  return (
    suiteDir !== undefined &&
    isDirectChild(tmpDir, directory) &&
    path.resolve(directory) === path.resolve(suiteDir)
  );
}

/** Removes the upload folder of this test file; throws for any other one, before touching it. */
export function removeSuiteUploadDir(
  directory: string,
  remove: typeof fs.rmSync = fs.rmSync,
): void {
  if (!isSuiteUploadDir(directory)) {
    throw new Error(`Refusing to clear ${directory}: not the upload folder of this test file`);
  }
  remove(directory, { recursive: true, force: true });
}
