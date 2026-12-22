// Temporary Git repository for the script tests.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

export function repository(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'carta.')));
  t.after(() => rmSync(cwd, { recursive: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '--quiet');

  function write(file, text, mode) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), text, { mode });
  }

  function commit() {
    git('add', '--all');
    const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];
    git(...identity, 'commit', '--no-gpg-sign', '--allow-empty', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  }

  /** Puts a fake tool first on the PATH, outside the committed files. */
  function fakeTool(name, body) {
    write(`.git/tools/${name}`, `#!/bin/sh\n${body}\n`, 0o755);
  }

  /** Runs a script of this folder in the repository, without the runner's own variables. */
  function run(script, args, env = {}) {
    const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, ...inherited } = process.env;
    const PATH = join(cwd, '.git/tools') + delimiter + process.env.PATH;
    return spawnSync(process.execPath, [join(import.meta.dirname, script), ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...inherited, PATH, ...env },
    });
  }

  return { cwd, git, write, commit, fakeTool, run };
}

/** Skip reason when a tool is missing, false when it must be there. */
export function skipWithout(tool, required) {
  if (required || spawnSync(tool, ['--version']).error === undefined) return false;
  return `${tool} is not installed`;
}
