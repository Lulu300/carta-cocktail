import assert from 'node:assert/strict';
import test from 'node:test';
import { additions } from './report.mjs';
import { repository } from './repository.mjs';

const block = [
  'export function calculate(value: number) {',
  ...Array.from({ length: 14 }, (_, i) => '  value += Math.min(value, ' + i + ');'),
  '  return value;',
  '}',
].join('\n');

test('compare commits including TypeScript, TSX, existing debt, test code and indirect entries', (t) => {
  const { write, commit, report, git } = repository(t);
  write('frontend/package.json', '{"name": "frontend"}');
  write('frontend/src/main.tsx', "import './math';\nimport './old';");
  write('frontend/src/math.ts', block);
  write('frontend/src/old.ts', 'export const stale = 0;');
  const base = commit();
  assert.match(report(base), /No new findings/);

  write('backend/package.json', '{"name":"backend"}');
  write('backend/src/index.ts', '');
  write('backend/src/scripts/migration-state.ts', '');
  write('backend/src/scripts/cleanup-photos.ts', '');
  write('backend/src/mcp/sandboxWorker.ts', "import './guest'");
  write('backend/src/mcp/guest.ts', '');
  write('backend/src/generated/prisma/client.ts', block);
  write(
    'frontend/package.json',
    JSON.stringify(
      { name: 'frontend', dependencies: { unused: '1.0.0' }, devDependencies: { other: '1.0.0' } },
      null,
      2,
    ),
  );
  write('frontend/public/sw-frame-navigations.js', 'self.addEventListener("fetch", () => {});');
  write(
    'frontend/src/main.tsx',
    [
      "import './math';",
      "import './old';",
      "import './copy';",
      "import { View } from './view';",
      "void import('./lazy');",
      'View();',
    ].join('\n'),
  );
  write(
    'frontend/src/view.tsx',
    [
      'export const greeting = "Hi";',
      'export const unusedValue = "unused";',
      'export function View() { return <div>{greeting}</div>; }',
    ].join('\n'),
  );
  write('frontend/src/lazy.ts', '');
  write('frontend/src/orphan.ts', 'export const forgotten = 1;');
  write('frontend/src/copy.tsx', block);
  write('frontend/src/test/fixture.ts', block);
  write(
    'frontend/src/view.test.tsx',
    "import './test/fixture';\n" + block + "\nit.only('focused', () => {});",
  );
  write('frontend/src/types/generated.ts', block);
  const added = commit();
  const result = report(base);
  assert.match(result, /unused export · unusedValue · frontend\/src\/view.tsx:2/);
  assert.match(result, /focused test · it.only · frontend\/src\/view.test.tsx/);
  assert.match(result, /export used internally · greeting · frontend\/src\/view.tsx:1/);
  assert.match(result, /unreachable file · frontend\/src\/orphan.ts/);
  assert.match(result, /unused dependency · unused · frontend\/package.json:\d+/);
  assert.match(result, /### tooling\s+unused development dependency · other/);
  assert.match(
    result,
    /### production[\s\S]*exact clone .*copy.tsx:1-\d+ ↔ frontend\/src\/math.ts:1-\d+/,
  );
  assert.match(
    result,
    /### tests[\s\S]*exact clone .*fixture.ts:1-\d+ ↔ frontend\/src\/view.test.tsx:2-\d+/,
  );
  assert.equal(result.match(/exact clone/g)?.length, 2);
  assert.doesNotMatch(
    result,
    /sandboxWorker|guest.ts|migration-state|cleanup-photos|sw-frame|generated|lazy.ts|stale|old.ts/,
  );
  assert.equal(git('status', '--porcelain'), '');
  git('mv', 'frontend/src/copy.tsx', 'frontend/src/z copy.tsx');
  write(
    'frontend/src/main.tsx',
    git('show', 'HEAD:frontend/src/main.tsx').replace('./copy', './z copy'),
  );
  git('mv', 'frontend/src/orphan.ts', 'frontend/src/renamed.ts');
  write('frontend/src/view.tsx', '\n' + git('show', 'HEAD:frontend/src/view.tsx'));
  commit();
  assert.match(report(added), /No new findings/);
});

test('removing an import can expose an unchanged export while a modified callback keeps its score', (t) => {
  const { write, commit, report } = repository(t);
  write('backend/package.json', '{"name":"backend"}');
  write('backend/src/values.ts', 'export const value = 2;');
  const complex = [
    'function outer() {',
    '  const inner = (v: number) => {',
    ...Array.from({ length: 10 }, (_, i) => '    if (v === ' + i + ') return ' + i + ';'),
    '    return -1;',
    '  };',
    '  return inner(2);',
    '}',
  ].join('\n');
  write(
    'backend/src/index.ts',
    "import { value } from './values';\nconsole.log(value);\n" + complex,
  );
  const base = commit();
  write('backend/src/index.ts', "import './values';\n" + complex.replace('-1', '-2'));
  commit();
  const result = report(base);
  assert.match(result, /unused export · value · backend\/src\/values.ts:1/);
  assert.match(result, /complex function · inner \(score 11\) · backend\/src\/index.ts:3/);
  assert.doesNotMatch(result, /outer/);
});

test('treat Playwright reporters as entries without hiding other unused code', (t) => {
  const { write, commit, report } = repository(t);
  write('README.md', '');
  const base = commit();
  const reporter = 'export default class { onEnd() {} }';
  write('e2e/package.json', '{"name":"e2e"}');
  write(
    'e2e/playwright.config.ts',
    "export default { reporter: [['./support/journeys.ts'], ['./support/summary.ts']] };",
  );
  write(
    'e2e/support/journeys.ts',
    "import { format } from './format';\nexport default class { onEnd() { format(); } }",
  );
  write('e2e/support/format.ts', 'export function format() {}\nexport default format;');
  write(
    'e2e/support/summary.ts',
    "export const TIMING = 'timing';\nexport const forgotten = 1;\n" + reporter,
  );
  write('e2e/support/orphan.ts', reporter);
  write('e2e/tests/visit.spec.ts', "import { TIMING } from '../support/summary';\nTIMING;");
  // Same relative path in another package: Playwright does not load this one.
  write('backend/package.json', '{"name":"backend"}');
  write('backend/support/journeys.ts', reporter);
  write('backend/src/index.ts', "import '../support/journeys';");
  commit();
  const result = report(base);
  assert.doesNotMatch(result, /e2e\/support\/journeys\.ts|default · e2e\/support\/summary\.ts/);
  assert.match(result, /unused export · default · backend\/support\/journeys\.ts:1/);
  assert.match(result, /unreachable file · e2e\/support\/orphan\.ts/);
  assert.match(result, /unused export · forgotten · e2e\/support\/summary\.ts:2/);
  assert.match(result, /unused export · default · e2e\/support\/format\.ts:2/);
});

test('compare against the fork point and leave uncommitted changes alone', (t) => {
  const { write, commit, git, report } = repository(t);
  write('e2e/package.json', '{"name":"e2e"}');
  write('e2e/tests/auth.setup.ts', "import '../support/auth';");
  write('e2e/support/auth.ts', '');
  const fork = commit();
  write('e2e/support/orphan.ts', '');
  const target = commit();
  git('switch', '--quiet', '--detach', fork);
  write('e2e/support/orphan.ts', '');
  write('e2e/tests/visit.spec.ts', '');
  write('e2e/support/stack.test.mjs', 'assert.rejects(failingOperation);');
  const head = commit();
  write('e2e/tests/visit.spec.ts', "import '../support/orphan';");
  const dirty = git('diff');
  const summary = report(target);
  assert.ok(summary.includes(head) && summary.includes(fork));
  assert.match(summary, /### tests[\s\S]*unreachable file · e2e\/support\/orphan.ts/);
  assert.match(
    summary,
    /unawaited async assertion · assert.rejects · e2e\/support\/stack.test.mjs/,
  );
  assert.doesNotMatch(summary, /auth.ts|setup.ts|visit.spec/);
  assert.equal(git('diff'), dirty);
});

test('changing the first of three jscpd copies preserves the existing matches', (t) => {
  const { write, commit, git, report } = repository(t);
  write('backend/package.json', '{"name":"backend"}');
  write('backend/src/b.test.ts', block);
  write('backend/src/c.test.ts', block);
  const twoCopies = commit();
  write('backend/src/a.test.ts', block);
  const threeCopies = commit();
  const added = report(twoCopies);
  assert.equal(added.match(/exact clone/g)?.length, 1, added);
  assert.match(added, /exact clone .*a.test.ts:1-\d+/);

  git('mv', 'backend/src/a.test.ts', 'backend/src/d.test.ts');
  commit();
  assert.match(report(threeCopies), /No new findings/);
});

test('a same-sized replacement clone and each extra occurrence are visible', () => {
  const pair = {
    kind: 'exact clone',
    locations: [
      { file: 'src/a', line: 1 },
      { file: 'src/b', line: 1 },
    ],
    symbol: '92 tokens',
    content: ['A', 'A'],
  };
  const replacement = { ...pair, content: ['B', 'B'] };
  assert.deepEqual(additions([pair], [replacement], new Map()), [replacement]);
  const repeated = { ...pair, locations: [pair.locations[0], { file: 'src/b', line: 16 }] };
  assert.deepEqual(additions([pair], [pair, repeated], new Map()), [repeated]);
});
