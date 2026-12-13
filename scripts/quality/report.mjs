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

function fingerprint({ scope, kind, symbol, content, locations }) {
  const pkg = locations[0].file.split('/')[0];
  return JSON.stringify([pkg, scope, kind, symbol, content]);
}

// jscpd pairs each copy with a pivot selected by path order. Renaming or adding
// a file can change every pair. Count the pivot once within each snapshot.
function occurrences(group) {
  const locations = group.flatMap((finding) => finding.locations);
  if (group[0]?.kind !== 'exact clone') return locations;
  return new Map(locations.map((location) => [JSON.stringify(location), location])).values();
}

export function additions(before, after, renames) {
  const previous = Map.groupBy(before, fingerprint);
  const changes = [];
  for (const [id, group] of Map.groupBy(after, fingerprint)) {
    const remaining = new Map();
    for (const { file } of occurrences(previous.get(id) ?? [])) {
      const path = renames.get(file) ?? file;
      remaining.set(path, (remaining.get(path) ?? 0) + 1);
    }
    const added = [];
    let reference;
    for (const location of occurrences(group)) {
      const count = remaining.get(location.file);
      if (count) {
        reference ??= location;
        remaining.set(location.file, count - 1);
      } else added.push(location);
    }
    // With no surviving copy, one new occurrence is the reference for the others.
    const finding = group[0];
    const clone = finding.kind === 'exact clone';
    if (clone) reference ??= added.shift();
    for (const location of added) {
      changes.push({ ...finding, locations: clone ? [reference, location] : [location] });
    }
  }
  return changes;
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
