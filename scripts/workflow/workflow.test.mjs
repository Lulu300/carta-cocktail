import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { root } from './changes.mjs';
import { planChecks } from './checks.mjs';
import { coverageCheck } from './verify.mjs';
// Runs with this suite, which CI and verify already select.
import './labeler.test.mjs';

const task = 'docs/plan/tasks/C-01-sample.md';
const ticket = `---
id: C-01
title: Sample $(touch marker)
phase: C
lane: backend
criticite: haute
effort: S
status: todo
owner: agent
touches: [backend/src/routes/, docs/guide.md, frontend/src/**/*.tsx]
sources: ["10-workflow.md §Contexte"]
---
## Critères d'acceptation

- [ ] Le menu est lisible.

## Journal
`;

function workspace(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'carta.')));
  t.after(() => rmSync(dir, { recursive: true }));
  const cwd = join(dir, 'repo');
  const write = (file, content = '') => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), content);
  };
  return { dir, cwd, write };
}

function fixture(t) {
  const { dir, cwd, write } = workspace(t);
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  for (const name of ['npm', 'npx', 'docker', 'gh']) {
    writeFileSync(join(bin, name), '#!/bin/sh\necho "$0 $*" >> calls\nexit 42\n', { mode: 0o755 });
  }
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const commit = () => {
    git('add', '.');
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '--no-gpg-sign',
      '-qm',
      'test: fixture',
    );
  };
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  // This child manages its own node --test processes outside the parent test runner.
  delete env.NODE_TEST_CONTEXT;
  delete env.CI;
  const run = (script, ...args) => {
    const result = spawnSync(process.execPath, [script, ...args], {
      cwd,
      env,
      encoding: 'utf8',
    });
    assert.ifError(result.error);
    return result;
  };
  const verify = (expected, ...options) => {
    const result = run('scripts/workflow/verify.mjs', 'C-01', '--json', ...options);
    assert.equal(result.status, expected, result.stdout + result.stderr);
    return JSON.parse(result.stdout);
  };
  for (const file of [
    'docs/plan/build.mjs',
    'docs/plan/template.html',
    ...['changes', 'checks', 'delta', 'verify', 'task'].map(
      (name) => `scripts/workflow/${name}.mjs`,
    ),
  ]) {
    write(file);
    copyFileSync(join(root, file), join(cwd, file));
  }
  write('.github/scripts/fixture.test.mjs');
  write('docs/plan/build.test.mjs');
  write('scripts/upgrade-test/test/fixture.test.mjs');
  write('scripts/performance/test/fixture.test.mjs');
  write('scripts/workflow/workflow.test.mjs');
  write('scripts/workflow/guides.test.mjs');
  write('scripts/workflow/issues.test.mjs');
  write('scripts/workflow/dependency-watch.test.mjs');
  write('scripts/test-stack/test/fixture.test.mjs');
  write(task, ticket);
  write('docs/review/2026-12-13/10-workflow.md', '# Review\n## Contexte\n');
  write('docs/guide.md', 'original\n');
  write('docs/old.md', 'to delete\n');
  git('init', '-q', '-b', 'develop');
  commit();
  git('update-ref', 'refs/remotes/origin/develop', 'HEAD');
  return { cwd, bin, env, git, write, commit, run, verify };
}

test('the dashboard and CLI share the same brief and refuse a blocked ticket', (t) => {
  const { cwd, write, run } = fixture(t);
  const prompt = () => run('scripts/workflow/task.mjs', 'C-01');
  function dashboard() {
    const result = run('docs/plan/build.mjs');
    assert.equal(result.status, 0, result.stderr);
    const html = readFileSync(join(cwd, 'docs/plan/index.html'), 'utf8');
    return JSON.parse(html.match(/^const D = (.+);$/m)[1]).tasks[0].prompt;
  }
  const ready = prompt();
  assert.equal(ready.status, 0, ready.stderr);
  assert.equal(ready.stdout.trim(), dashboard());
  assert.match(ready.stdout, /feature\/C-01-sample depuis origin\/develop/);
  assert.match(ready.stdout, /backend\/AGENTS.md/);
  assert.match(ready.stdout, /docs\/plan\/README.md §Auteur/);
  assert.match(ready.stdout, /manuellement les points d’attention/);
  assert.match(ready.stdout, /verify.mjs C-01 --full --json/);
  assert.match(ready.stdout, /docs\/review\/2026-12-13\/10-workflow.md §Contexte/);
  assert.match(ready.stdout, /Le menu est lisible/);
  assert.match(ready.stdout, /backend\/src\/routes/);
  assert.equal(existsSync(join(cwd, 'marker')), false);
  write(task, ticket.replace('owner: agent', 'owner: mixed'));
  const blocked = prompt();
  assert.equal(blocked.status, 1);
  assert.match(blocked.stdout, /responsabilité mixte/);
  assert.doesNotMatch(blocked.stdout, /origin\/develop|verify|worktree/);
  assert.equal(dashboard(), null);
  write(task, ticket.replace('id: C-01', 'id: C-01$(touch marker)'));
  assert.equal(prompt().status, 1);
});

test('read-only simulation includes committed, staged, unstaged and untracked paths', (t) => {
  const { cwd, git, write, commit, run, verify } = fixture(t);
  git('switch', '-qc', 'feature/C-01-sample');
  assert.equal(run('scripts/workflow/task.mjs', 'C-01').status, 1);
  write('backend/src/routes/new.ts');
  commit();
  git('mv', 'docs/guide.md', 'docs/guide.md.bak');
  rmSync(join(cwd, 'docs/old.md'));
  const unusual = "frontend/src/pages/it's\na file.tsx";
  write(unusual);
  const index = readFileSync(join(cwd, '.git/index'));
  const state = verify(0, '--full', '--dry-run');
  assert.equal(state.sha, git('rev-parse', 'HEAD'));
  assert.equal(state.dirty, true);
  assert.equal(state.complete, false);
  assert.equal(state.status, 'dry-run');
  assert.deepEqual(state.changes, [
    { layer: 'committed', status: 'A', paths: ['backend/src/routes/new.ts'] },
    { layer: 'staged', status: 'R100', paths: ['docs/guide.md', 'docs/guide.md.bak'] },
    { layer: 'unstaged', status: 'D', paths: ['docs/old.md'] },
    { layer: 'untracked', status: '?', paths: [unusual] },
  ]);
  assert.deepEqual(state.outside, ['docs/guide.md.bak', 'docs/old.md']);
  assert.ok(state.commands.some(({ argv }) => argv[0] === 'docker'));
  assert.ok(state.commands.every(({ status }) => status === 'pending'));
  assert.deepEqual(readFileSync(join(cwd, '.git/index')), index);
  for (const file of ['calls', 'marker', 'docs/plan/index.html'])
    assert.equal(existsSync(join(cwd, file)), false);
  assert.match(verify(1, '--full').error, /local changes/);
  write(task, ticket.replace('status: todo', 'status: done'));
  commit();
  const done = verify(0, '--dry-run');
  assert.equal(done.dirty, false);
  assert.ok(!done.outside.includes(task));
  git('update-ref', '-d', 'refs/remotes/origin/develop');
  assert.match(verify(1, '--full').error, /origin\/develop/);
});

for (const [file, pkg, risk, usesStack = true] of [
  ['docs/guide.md', null, /no runtime/, false],
  ['scripts/upgrade-test/lib/docker.mjs', null, /Docker client/],
  ['scripts/upgrade-test/lib/instance.mjs', null, /service names/],
  ['.github/workflows/smoke.yml', null, /Smoke workflow/],
  ['backend/src/routes/menu.ts', 'backend', /API contracts/],
  ['frontend/src/pages/public/Menu.tsx', 'frontend', /guest navigation/],
  ['backend/prisma/migrations/next/migration.sql', 'backend', /database migrations/],
]) {
  test(`targeted selection for ${file}`, () => {
    const { commands, exclusions, e2e } = planChecks({ files: [file] }, false);
    assert.match(e2e.reason, risk);
    assert.ok(commands.some(({ argv }) => argv[2] === 'scripts/workflow/guides.test.mjs'));
    assert.deepEqual(
      commands.filter(({ argv }) => argv[1] === 'test').map(({ cwd }) => cwd),
      pkg ? [pkg] : [],
    );
    const stacks = commands.filter(({ argv }) => argv[1] === 'scripts/test-stack/run.mjs');
    assert.deepEqual(
      stacks.map(({ argv }) => argv[2]),
      usesStack ? ['smoke', 'e2e'] : [],
    );
    assert.ok(exclusions.every(({ reason }) => reason));
  });
}

test('full checks run the complete PR matrix and each package coverage exactly once', () => {
  const { commands, exclusions } = planChecks({ files: ['docs/guide.md'], base: 'base' }, true);
  const lines = commands.map(({ cwd, argv }) => `${cwd} ${argv.join(' ')}`);
  assert.deepEqual(exclusions, []);
  assert.ok(lines.includes('. node --test scripts/workflow/guides.test.mjs'));
  assert.ok(lines.includes('. node --test scripts/workflow/issues.test.mjs'));
  assert.ok(lines.includes('. node --test scripts/workflow/dependency-watch.test.mjs'));
  assert.ok(lines.includes('. node --test scripts/performance/test/*.test.mjs'));
  assert.ok(lines.includes('backend npm run typecheck'));
  assert.ok(lines.includes('frontend npx tsc -b'));
  assert.deepEqual(
    lines.filter((line) => /npm (run test:coverage|test)/.test(line)),
    ['backend npm run test:coverage', 'frontend npm run test:coverage'],
  );
  assert.equal(
    lines.filter((line) => /delta-coverage.mjs .*--threshold 80 --base base/.test(line)).length,
    2,
  );
  assert.equal(lines.filter((line) => line.includes('docker buildx build')).length, 3);
  assert.equal(lines.filter((line) => line.includes('test-stack/run.mjs')).length, 2);
  for (const { argv } of commands) {
    if (argv[1] === '--test') assert.ok(globSync(argv[2], { cwd: root }).length, argv[2]);
  }
});

test('missing suites, failing tests and targeted success never grant full validation', (t) => {
  const { cwd, write, verify } = fixture(t);
  const suite = '.github/scripts/fixture.test.mjs';
  rmSync(join(cwd, suite));
  const missing = verify(1);
  assert.match(missing.error, /Required suite not found/);
  write(suite, 'throw new Error("failed check");');
  const failed = verify(1);
  assert.equal(failed.commands.find(({ status }) => status === 'failed').code, 1);
  assert.equal(failed.complete, false);
  write(suite);
  write('docs/guide.md', 'changed');
  const targeted = verify(0, '--targeted');
  assert.equal(targeted.status, 'passed');
  assert.equal(targeted.complete, false);
  assert.ok(targeted.exclusions.length > 0);
});

test('a successful npm process with no coverage report fails full verification', (t) => {
  const { bin, write, commit, verify } = fixture(t);
  write('backend/package.json', '{}');
  writeFileSync(join(bin, 'npm'), '#!/bin/sh\nexit 0\n');
  commit();
  const result = verify(1, '--full');
  assert.match(result.error, /coverage-final.json/);
  assert.equal(result.complete, false);
  assert.equal(result.commands.find(({ status }) => status === 'failed').argv[2], 'test:coverage');
});

const floors = { lines: 90, branches: 85, functions: 60, statements: 60 };

function summary(percentages) {
  const total = Object.fromEntries(
    Object.entries(percentages).map(([metric, pct]) => [metric, { pct }]),
  );
  return JSON.stringify({ total });
}

for (const report of ['coverage-final.json', 'coverage-summary.json']) {
  for (const state of ['missing', 'stale', 'removed']) {
    test(`rejects a ${state} ${report} even when the other report is fresh`, (t) => {
      const files = { 'coverage-final.json': '{}', 'coverage-summary.json': summary(floors) };
      const { cwd, write } = workspace(t);
      const path = join(cwd, 'coverage', report);
      if (state !== 'missing') write(`coverage/${report}`, files[report]);
      const check = coverageCheck(cwd);
      if (state === 'removed') rmSync(path);
      for (const [file, content] of Object.entries(files)) {
        if (file !== report) write(`coverage/${file}`, content);
      }
      assert.throws(check, { message: `Missing or stale coverage report: ${path}` });
    });
  }
}

for (const [pkg, other] of [
  ['backend', 'frontend'],
  ['frontend', 'backend'],
]) {
  test(`${pkg} Vitest enforces the global floors used by full verification`, () => {
    // The CI workflow runs these tests before installing either package.
    const config = readFileSync(join(root, pkg, 'vitest.config.ts'), 'utf8');
    const thresholds = config.match(/thresholds:\s*\{([^}]+)\}/)?.[1];
    assert.ok(thresholds, 'expected literal Vitest thresholds');
    for (const [metric, minimum] of Object.entries(floors)) {
      assert.match(thresholds, new RegExp(`\\b${metric}:\\s*${minimum}\\s*(?:,|$)`));
    }
  });

  for (const [metric, minimum] of Object.entries(floors)) {
    test(`${pkg} below ${minimum}% ${metric} fails even with 100% in ${other}`, (t) => {
      const { cwd, write } = workspace(t);
      function report(name, pct) {
        const check = coverageCheck(join(cwd, name));
        write(`${name}/coverage/coverage-final.json`, '{}');
        write(`${name}/coverage/coverage-summary.json`, summary({ ...floors, [metric]: pct }));
        return check;
      }
      const pct = minimum - 0.01;
      const below = report(pkg, pct);
      const above = report(other, 100);
      assert.equal(above()[metric].pct, 100);
      assert.throws(below, {
        message: `${metric} coverage: expected at least ${minimum}%, got ${pct}`,
      });
    });
  }

  test(`${pkg} delta rejects 399/499 even with 100% in ${other}`, (t) => {
    const repo = fixture(t);
    passingChecks(repo, '');
    writeDelta(repo, pkg, 399, 499);
    writeDelta(repo, other, 5, 5);
    repo.commit();
    const result = repo.verify(1, '--full');
    const failed = result.commands.find(({ status }) => status === 'failed');
    assert.equal(failed.cwd, pkg);
    assert.equal(failed.argv[1], '../.github/scripts/delta-coverage.mjs');
    assert.equal(result.complete, false);
  });
}

function writeDelta({ cwd, write }, pkg, covered, changed) {
  const file = `${pkg}/src/example.ts`;
  write(file, 'run();\n'.repeat(changed));
  const statementMap = Array.from({ length: changed }, (_, i) => ({ start: { line: i + 1 } }));
  const s = Array.from({ length: changed }, (_, i) => Number(i < covered));
  write(`${pkg}/coverage-final.json`, JSON.stringify({ [join(cwd, file)]: { statementMap, s } }));
}

/** Both packages meet every floor exactly, including the 4/5 changed lines. */
function passingChecks({ cwd, bin, write }, launcher) {
  for (const name of ['delta-coverage', 'delta-coverage-lib']) {
    const file = `.github/scripts/${name}.mjs`;
    copyFileSync(join(root, file), join(cwd, file));
  }
  write('.gitignore', 'coverage/\n');
  write('.github/scripts/bundle-budget.mjs');
  write('.github/scripts/css-media-ranges.mjs');
  write('e2e/tests/example.public.spec.ts');
  write('e2e/support/stack.test.mjs');
  write('scripts/test-stack/run.mjs', launcher);
  for (const pkg of ['frontend', 'backend']) {
    write(`${pkg}/package.json`, '{}');
    writeDelta({ cwd, write }, pkg, 4, 5);
  }
  for (const name of ['npx', 'docker']) writeFileSync(join(bin, name), '#!/bin/sh\nexit 0\n');
  writeFileSync(
    join(bin, 'npm'),
    `#!/bin/sh
set -eu
if [ "$*" = "run test:coverage" ]; then
  mkdir -p coverage
  cp coverage-final.json coverage/
  echo '${summary(floors)}' > coverage/coverage-summary.json
fi
`,
  );
}

test('full runs enforce CI for Vitest and Playwright even without a CI parent', (t) => {
  const repo = fixture(t);
  passingChecks(repo, 'if (process.env.CI !== "true") process.exit(1);');
  const npm = join(repo.bin, 'npm');
  writeFileSync(npm, readFileSync(npm, 'utf8').replace('set -eu', 'set -eu\n[ "$CI" = true ]'));
  repo.commit();
  const result = repo.verify(0, '--full');
  assert.equal(result.complete, true);
  assert.ok(result.commands.every(({ status }) => status === 'passed'));
});

test('a profile or a browser left in the shell never narrows the verified journeys', (t) => {
  const repo = fixture(t);
  passingChecks(
    repo,
    `import { appendFileSync } from 'node:fs';
const { E2E_PROFILE, E2E_BROWSER } = process.env;
appendFileSync(process.env.LAUNCHES, JSON.stringify({ suite: process.argv[2], E2E_PROFILE, E2E_BROWSER }) + '\\n');`,
  );
  repo.commit();
  const launches = join(repo.bin, 'launches');
  Object.assign(repo.env, { LAUNCHES: launches, E2E_PROFILE: 'mobile', E2E_BROWSER: 'firefox' });
  for (const mode of ['--targeted', '--full']) {
    writeFileSync(launches, '');
    assert.equal(repo.verify(0, mode).complete, mode === '--full');
    // Neither variable reaches the launcher, which then runs both profiles
    assert.deepEqual(readFileSync(launches, 'utf8').trim().split('\n').map(JSON.parse), [
      { suite: 'smoke' },
      { suite: 'e2e' },
    ]);
  }
});

test('an inherited browser cache never reaches the Playwright install or launch', (t) => {
  const repo = fixture(t);
  passingChecks(
    repo,
    `import { appendFileSync } from 'node:fs';
const { PLAYWRIGHT_BROWSERS_PATH: path, PLAYWRIGHT_SKIP_BROWSER_GC: gc } = process.env;
appendFileSync(process.env.LAUNCHES, \`\${process.argv[2]} \${path} \${gc}\\n\`);`,
  );
  writeFileSync(
    join(repo.bin, 'npx'),
    '#!/bin/sh\nif [ "$1" = playwright ]; then echo "$2 $PLAYWRIGHT_BROWSERS_PATH $PLAYWRIGHT_SKIP_BROWSER_GC" >> "$LAUNCHES"; fi\n',
  );
  repo.commit();
  const launches = join(repo.bin, 'launches');
  repo.env.LAUNCHES = launches;
  // A cache that does not exist: the stubs only record what Playwright would receive
  const inherited = {
    PLAYWRIGHT_BROWSERS_PATH: join(repo.bin, 'shared-cache'),
    PLAYWRIGHT_SKIP_BROWSER_GC: '0',
  };
  for (const variables of [inherited, {}]) {
    for (const name of Object.keys(inherited)) delete repo.env[name];
    Object.assign(repo.env, variables);
    for (const mode of ['--targeted', '--full']) {
      writeFileSync(launches, '');
      repo.verify(0, mode);
      assert.deepEqual(readFileSync(launches, 'utf8').trim().split('\n'), [
        'smoke 0 1',
        'install 0 1',
        'e2e 0 1',
      ]);
    }
  }
});

test('the optional worker limit only changes the frontend Vitest command', (t) => {
  const { write, verify } = fixture(t);
  write('frontend/src/pages/public/Menu.tsx');
  for (const mode of ['--targeted', '--full']) {
    const report = verify(0, mode, '--dry-run', '--frontend-workers', '4');
    assert.equal(report.frontendWorkers, 4);
    const limited = report.commands.filter(({ argv }) => argv.includes('--maxWorkers=4'));
    assert.equal(limited.length, 1);
    assert.equal(limited[0].cwd, 'frontend');
    const tests = mode === '--full' ? ['run', 'test:coverage'] : ['test'];
    assert.deepEqual(limited[0].argv, ['npm', ...tests, '--', '--maxWorkers=4']);
  }
  for (const value of ['0', '1.5', '4 --testNamePattern filter']) {
    assert.match(verify(1, '--dry-run', '--frontend-workers', value).error, /positive integer/);
  }
});
