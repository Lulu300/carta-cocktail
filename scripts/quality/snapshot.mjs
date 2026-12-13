import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trimEnd();
}

export function snapshot(ref, pkg) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'carta.')));
  try {
    const input = execFileSync('git', ['archive', '--format=tar', ref, '--', pkg], {
      maxBuffer: 64 * 1024 * 1024,
    });
    execFileSync('tar', ['-xf', '-'], { cwd: dir, input });
    return {
      dir,
      [Symbol.dispose]() {
        rmSync(dir, { recursive: true });
      },
    };
  } catch (error) {
    rmSync(dir, { recursive: true });
    throw error;
  }
}
