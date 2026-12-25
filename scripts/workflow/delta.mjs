// Keep the CI and local delta exclusions aligned with coverage.exclude in each vitest.config.ts.
import { spawnSync } from 'node:child_process';

const ignored = {
  backend: [
    'test/**',
    'index.ts',
    'scripts/seed.ts',
    'scripts/check-integrity.ts',
    'scripts/migration-state.ts',
    'mcp/sandboxWorker.ts',
  ],
  frontend: ['test/**', 'main.tsx', 'i18n/**', 'types/**'],
};

export function deltaArgs(pkg, base) {
  const scope = `${pkg}/src/`;
  return [
    '../.github/scripts/delta-coverage.mjs',
    '--coverage',
    'coverage/coverage-final.json',
    '--threshold',
    '80',
    '--base',
    base,
    '--scope',
    scope,
    ...ignored[pkg].flatMap((file) => ['--ignore', scope + file]),
  ];
}

if (import.meta.main) {
  const [, , pkg, base] = process.argv;
  if (!Object.hasOwn(ignored, pkg) || !base)
    throw new Error('Expected backend|frontend and base ref');
  const result = spawnSync(process.execPath, deltaArgs(pkg, base), { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
