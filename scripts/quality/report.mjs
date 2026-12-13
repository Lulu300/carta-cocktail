import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from './inspect.mjs';

const packages = ['backend', 'frontend', 'e2e'];

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trimEnd();
}

function trees(ref) {
  return Object.fromEntries(
    git('ls-tree', '--format=%(path) %(objectname)', ref, '--', ...packages)
      .split('\n')
      .map((line) => line.split(' ')),
  );
}

function scan(ref, pkg) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'carta.')));
  try {
    const input = execFileSync('git', ['archive', '--format=tar', ref, '--', pkg], {
      maxBuffer: 64 * 1024 * 1024,
    });
    execFileSync('tar', ['-xf', '-'], { cwd: dir, input });
    return inspect(dir, pkg);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

function renamedFiles(base, head) {
  const renames = new Map();
  const paths = git(
    'diff',
    '--name-status',
    '--diff-filter=R',
    '--find-renames',
    '-z',
    base,
    head,
    '--',
    ...packages,
  ).split('\0');
  for (let i = 0; i < paths.length - 1; i += 3) renames.set(paths[i + 1], paths[i + 2]);
  return renames;
}

// Match a multiset: moving a declaration or swapping the sides of a clone is harmless.
// One additional copy with the same fingerprint still deserves a review.
export function additions(before, after, renames) {
  function key({ scope, kind, symbol, locations, content }, map) {
    const paths = locations.map(({ file }) => map?.get(file) ?? file).sort();
    return JSON.stringify([scope, kind, symbol, paths, content]);
  }
  const remaining = new Map();
  for (const finding of before) {
    const id = key(finding, renames);
    remaining.set(id, (remaining.get(id) ?? 0) + 1);
  }
  return after.filter((finding) => {
    const id = key(finding);
    const count = remaining.get(id);
    if (!count) return true;
    remaining.set(id, count - 1);
    return false;
  });
}

export function compare(ref) {
  const start = performance.now();
  const head = git('rev-parse', 'HEAD');
  const target = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}');
  const base = git('merge-base', target, head);
  const previous = trees(base);
  const current = trees(head);
  const before = [];
  const after = [];
  for (const pkg of packages) {
    const baseline = previous[pkg] ? scan(base, pkg) : [];
    before.push(...baseline);
    if (current[pkg]) after.push(...(current[pkg] === previous[pkg] ? baseline : scan(head, pkg)));
  }
  const changes = additions(before, after, renamedFiles(base, head));
  return {
    base,
    head,
    before,
    after,
    changes,
    seconds: ((performance.now() - start) / 1000).toFixed(1),
  };
}

function describe({ kind, symbol, locations }) {
  const paths = locations.map(
    ({ file, line, end }) => file + (line ? ':' + line : '') + (end ? '-' + end : ''),
  );
  const detail = [kind, symbol, paths.join(' ↔ ')].filter(Boolean).join(' · ');
  return '    ' + detail.replace(/[\r\n]/g, ' ');
}

export function markdown({ base, head, before, after, changes, seconds }) {
  const lines = [
    '## Maintainability review',
    '',
    'Compared `' + head + '` with merge base `' + base + '` in ' + seconds + ' s.',
    'Informational only. Verify each use and reason for sharing code before taking action.',
    '',
    '| Scope | Findings at base | At head | New or changed |',
    '| --- | ---: | ---: | ---: |',
  ];
  for (const scope of ['production', 'tests', 'tooling']) {
    const totals = [before, after, changes].map(
      (list) => list.filter((f) => f.scope === scope).length,
    );
    lines.push('| ' + scope + ' | ' + totals.join(' | ') + ' |');
  }
  lines.push(
    '',
    'Exact clones require 10 lines and 80 tokens. We flag changed functions scoring above 10.',
    'Generated types belong to their schemas. Declarations and known indirect consumers need manual review.',
    'See `docs/agents/quality.md` for consumers, thresholds and known limitations.',
  );
  for (const [scope, findings] of Object.entries(Object.groupBy(changes, (f) => f.scope))) {
    lines.push('', '### ' + scope, '', ...findings.map(describe).sort());
  }
  if (!changes.length) lines.push('', 'No new findings.');
  return lines.join('\n');
}

if (import.meta.main) console.log(markdown(compare(process.argv[2] ?? 'origin/develop')));
