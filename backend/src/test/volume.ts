import fs from 'fs';
import os from 'os';
import path from 'path';
import { vi } from 'vitest';

/** Whether the volume of the test folders takes both names for one file (case, Unicode). */
export function volumeFolds(spelling: string, name: string): boolean {
  // In a folder of its own: either name may already be in uploads/
  const probe = fs.mkdtempSync(path.join(os.tmpdir(), 'carta-fold-'));
  try {
    fs.writeFileSync(path.join(probe, name), '');
    return fs.existsSync(path.join(probe, spelling));
  } finally {
    fs.rmSync(probe, { recursive: true });
  }
}

/**
 * On a volume that tells two spellings apart, makes it find a file or folder
 * written under one through the other, as a case or Unicode insensitive one does:
 * what is written keeps its spelling. Returns false when the volume already does.
 * Handles one pair until `vi.restoreAllMocks()`, for the calls listed below only.
 */
export function foldSpelling(spelling: string, name: string): boolean {
  if (volumeFolds(spelling, name)) return false;
  const exists = fs.existsSync;
  const fold = (file: unknown) => {
    if (typeof file !== 'string') return file;
    return file.split(path.sep).reduce((folder, part) => {
      const asWritten = `${folder}${path.sep}${part}`;
      if (part !== spelling && part !== name) return asWritten;
      const other = `${folder}${path.sep}${part === spelling ? name : spelling}`;
      return !exists(asWritten) && exists(other) ? other : asWritten;
    });
  };
  const simulate = <Target extends object>(target: Target, methods: (keyof Target)[]) => {
    for (const method of methods) {
      const real = target[method] as (...args: unknown[]) => unknown;
      vi.spyOn(target, method as never).mockImplementation(((file: unknown, ...rest: unknown[]) =>
        real.call(target, fold(file), ...rest)) as never);
    }
  };
  simulate(fs, ['existsSync', 'readFileSync', 'writeFileSync', 'mkdirSync', 'statSync']);
  simulate(fs.promises, ['stat', 'unlink']);
  return true;
}
