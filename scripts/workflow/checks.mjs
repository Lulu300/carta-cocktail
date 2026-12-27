import { deltaArgs } from './delta.mjs';

const nodeSuites = [
  '.github/scripts/*.test.mjs',
  'docs/plan/build.test.mjs',
  'scripts/upgrade-test/test/*.test.mjs',
  'scripts/performance/test/*.test.mjs',
  'scripts/workflow/workflow.test.mjs',
  'scripts/workflow/guides.test.mjs',
  'scripts/workflow/issues.test.mjs',
  'scripts/workflow/dependency-watch.test.mjs',
  'scripts/test-stack/test/*.test.mjs',
];

function journeys(files, full) {
  const risks = [
    ['backend/prisma/', 'database migrations and restore'],
    ['backend/src/routes/', 'API contracts and their consumers'],
    ['frontend/src/pages/public/', 'guest navigation and mobile layout'],
    ['frontend/', 'browser behavior'],
    ['backend/', 'server behavior'],
    ['e2e/', 'journeys or Playwright isolation'],
    ['scripts/test-stack/', 'stack lifecycle'],
    ['scripts/smoke/', 'stack lifecycle'],
    ['scripts/upgrade-test/lib/docker.mjs', 'shared Docker client'],
    ['scripts/upgrade-test/lib/instance.mjs', 'shared service names'],
    ['.github/workflows/smoke.yml', 'Smoke workflow'],
    ['docker-compose', 'service wiring'],
    ['.github/workflows/e2e.yml', 'E2E workflow'],
    ['docs/releases/', 'in-app upgrade guide'],
  ];
  const runtime = files.filter(
    (file) => !file.endsWith('.md') || file.startsWith('docs/releases/'),
  );
  const reasons = risks
    .filter(([prefix]) => runtime.some((file) => file.startsWith(prefix)))
    .map(([, reason]) => reason);
  if (full) reasons.push('full PR checks');
  return {
    selection: reasons.length ? 'all Chromium and Pixel 7 journeys' : 'none',
    reason: reasons.length ? [...new Set(reasons)].join(', ') : 'no runtime or stack change',
  };
}

export function planChecks({ files, base, mergeBase }, full, frontendWorkers) {
  const commands = [];
  const exclusions = [];
  const add = (cwd, ...argv) => commands.push({ cwd, argv, status: 'pending' });
  const skip = (suite, reason) => exclusions.push({ suite, reason });
  const e2e = journeys(files, full);

  add('.', 'git', 'diff', '--check', '--no-ext-diff', mergeBase, '--');
  add('.', 'node', 'docs/plan/build.mjs', '--check');
  for (const suite of nodeSuites) add('.', 'node', '--test', suite);

  if (full) {
    add('.', 'npm', '--prefix', 'scripts/quality', 'ci', '--ignore-scripts');
    add('.', 'npm', '--prefix', 'scripts/quality', 'test');
  } else {
    skip('scripts/quality', 'locked install and tests run only in full mode');
  }

  for (const pkg of ['backend', 'frontend']) {
    if (!full && !files.some((file) => file.startsWith(`${pkg}/`) && !file.endsWith('.md'))) {
      skip(pkg, 'no package change');
      continue;
    }
    const run = (...args) => add(pkg, 'npm', 'run', ...args);
    add(pkg, 'npm', 'ci');
    if (full) add(pkg, 'npm', 'audit', '--omit=dev', '--audit-level=high');
    if (pkg === 'backend') {
      run('db:check');
      run('typecheck');
    } else {
      add(pkg, 'npx', 'tsc', '-b');
    }
    run('lint');
    run('format:check');
    const vitest =
      pkg === 'frontend' && frontendWorkers ? ['--', `--maxWorkers=${frontendWorkers}`] : [];
    if (!full) {
      add(pkg, 'npm', 'test', ...vitest);
      skip(`${pkg} audit, build, budgets and coverage`, 'targeted checks only');
      continue;
    }
    if (pkg === 'frontend') {
      run('build', '--', '--sourcemap', 'hidden');
      add(pkg, 'node', '../.github/scripts/bundle-budget.mjs', 'dist', '140');
      add(pkg, 'node', '../.github/scripts/css-media-ranges.mjs', 'dist');
    } else {
      run('build');
    }
    run('test:coverage', ...vitest);
    add(pkg, 'node', ...deltaArgs(pkg, base));
  }

  if (full) {
    const build = (...args) =>
      add('.', 'docker', 'buildx', 'build', '--output=type=cacheonly', ...args);
    build('--platform=linux/amd64', '--build-context=releases=./docs/releases', './backend');
    build('--platform=linux/amd64', './frontend');
    build('--platform=linux/arm64', '--target=prod-deps', './backend');
  } else {
    skip('cross-platform Docker builds', 'targeted checks only');
  }

  if (e2e.selection !== 'none') {
    add('.', 'node', 'scripts/test-stack/run.mjs', 'smoke');
    add('e2e', 'npm', 'ci');
    // The full browser too: the headless shell has no back/forward cache
    add('e2e', 'npx', 'playwright', 'install', 'chromium');
    add('e2e', 'npm', 'run', 'typecheck');
    add('e2e', 'npm', 'run', 'format:check');
    add('.', 'node', '--test', 'e2e/support/stack.test.mjs');
    add('.', 'node', 'scripts/test-stack/run.mjs', 'e2e');
  } else {
    skip('Smoke and Playwright', e2e.reason);
  }
  return { commands, exclusions, e2e };
}
