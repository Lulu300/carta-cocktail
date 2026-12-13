import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export function repository(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'carta.')));
  t.after(() => rmSync(cwd, { recursive: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '--quiet');
  function write(file, text) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), text);
  }
  function commit() {
    git('add', '.');
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '--no-gpg-sign',
      '-qm',
      'fixture',
    );
    return git('rev-parse', 'HEAD');
  }
  function report(base) {
    return execFileSync(process.execPath, [join(import.meta.dirname, 'report.mjs'), base], {
      cwd,
      encoding: 'utf8',
    });
  }
  return { cwd, write, commit, report, git };
}
