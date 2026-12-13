import { execFileSync } from 'node:child_process';
import { posix, resolve } from 'node:path';

export const root = resolve(import.meta.dirname, '../..');

function git(...args) {
  return execFileSync('git', ['--no-optional-locks', ...args], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

// Keep both sides of renames. Never split filenames on whitespace or rely on Git's quoting.
function diff(layer, ...refs) {
  const output = git(
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--name-status',
    '--find-renames',
    '-z',
    ...refs,
    '--',
  );
  const fields = output.split('\0');
  const changes = [];
  for (let i = 0; i < fields.length - 1;) {
    const status = fields[i++];
    const paths = [fields[i++]];
    if (/^[RC]/.test(status)) paths.push(fields[i++]);
    changes.push({ layer, status, paths });
  }
  return changes;
}

function inScope(file, task) {
  if (file === task.path) return true;
  return task.touches.some((entry) => {
    const path = entry.replace(/^\.\//, '');
    if (path.endsWith('/')) return file.startsWith(path);
    return path.includes('*') ? posix.matchesGlob(file, path) : file === path;
  });
}

export function snapshot(task) {
  const sha = git('rev-parse', 'HEAD').trim();
  const base = git('rev-parse', '--verify', 'refs/remotes/origin/develop^{commit}').trim();
  const mergeBase = git('merge-base', base, sha).trim();
  const local = [
    ...diff('staged', '--cached', sha),
    ...diff('unstaged'),
    ...git('ls-files', '--others', '--exclude-standard', '-z')
      .split('\0')
      .filter(Boolean)
      .map((file) => ({ layer: 'untracked', status: '?', paths: [file] })),
  ];
  const changes = [...diff('committed', mergeBase, sha), ...local];
  const files = [...new Set(changes.flatMap(({ paths }) => paths))];
  const outside = files.filter((file) => !inScope(file, task));
  return { sha, base, mergeBase, dirty: local.length > 0, changes, files, outside };
}
