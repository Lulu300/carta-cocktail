import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import ts from 'typescript';
import { exclusion } from '../../.github/scripts/delta-coverage-lib.mjs';
import { deltaArgs } from '../workflow/delta.mjs';

// Read only literal options. Never load a package's plugins in this job.
function property(node, key) {
  return node?.properties?.find((p) => p.name?.text === key)?.initializer;
}

function vitestExcludes(text) {
  const source = ts.createSourceFile('vitest.config.ts', text, ts.ScriptTarget.Latest);
  const config = source.statements.find(ts.isExportAssignment)?.expression;
  const options = config?.arguments?.[0] ?? config;
  const coverage = property(property(options, 'test'), 'coverage');
  if (!coverage || !ts.isObjectLiteralExpression(coverage)) return null;
  const list = property(coverage, 'exclude');
  if (!list) return [];
  if (!ts.isArrayLiteralExpression(list) || !list.elements.every(ts.isStringLiteralLike))
    return null;
  return list.elements.map((element) => element.text);
}

export function differences(pkg, text, files, args = deltaArgs(pkg, 'HEAD')) {
  const vitest = vitestExcludes(text);
  if (!vitest) return ['Cannot compare dynamic coverage.exclude in ' + pkg + '/vitest.config.ts'];
  const ignore = args.filter((arg, index) => args[index - 1] === '--ignore');
  const patterns = vitest
    .filter((glob) => glob.startsWith('src/') || glob.startsWith('**/'))
    .filter((glob) => exclusion(glob.replace('.{ts,tsx}', '.ts'), []) !== 'test or declaration')
    .map((glob) => pkg + '/' + glob);
  const result = [];
  for (const glob of patterns) if (!ignore.includes(glob)) result.push('Vitest only: ' + glob);
  for (const glob of ignore) if (!patterns.includes(glob)) result.push('Delta only: ' + glob);

  // The actual paths also catch the delta's implicit skips and broad Vitest globs.
  for (const file of files) {
    if (!/\.tsx?$/.test(file)) continue;
    const excluded = vitest.some((glob) => posix.matchesGlob(file.slice(pkg.length + 1), glob));
    const delta = Boolean(exclusion(file, ignore));
    if (excluded !== delta) result.push((delta ? 'Delta only: ' : 'Vitest only: ') + file);
  }
  return [...new Set(result)];
}

if (import.meta.main) {
  console.log('## Coverage exclusions (informational)\n');
  for (const pkg of ['backend', 'frontend']) {
    const text = readFileSync(pkg + '/vitest.config.ts', 'utf8');
    const files = execFileSync('git', ['ls-files', '-z', '--', pkg + '/src/'], {
      encoding: 'utf8',
    });
    const findings = differences(pkg, text, files.split('\0'));
    console.log(
      '    ' + pkg + ': ' + (findings.length ? 'review patterns and tracked files' : 'aligned'),
    );
    for (const finding of findings) console.log('      ' + finding.replace(/[\r\n]/g, ' '));
  }
}
