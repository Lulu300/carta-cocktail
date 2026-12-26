import { execFileSync } from 'node:child_process';
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { runJscpd } from 'jscpd';
import ts from 'typescript';
import { assertionFindings } from './assertions.mjs';

// playwright.config.ts names these reporters, and Playwright instantiates their default export.
const reporters = ['support/journeys.ts', 'support/summary.ts'];

// Package snapshots have no node_modules. Follow literal imports (including import())
// and read tool configs as source instead of evaluating them with their plugins.
const entries = {
  backend: [
    'src/index.ts',
    'src/scripts/{seed,migration-state,check-integrity,cleanup-photos}.ts',
    'src/contracts/generateFrontendTypes.ts',
    'src/mcp/sandboxWorker.ts',
    'docker/{prisma.config.js,prune-unused-deps.mjs}',
    'src/test/globalSetup.ts',
  ],
  frontend: [
    'src/main.tsx',
    'public/{theme-init,sw-frame-navigations}.js',
    'src/test/pwaRegister.ts',
  ],
  e2e: ['tests/**/*.{spec,setup}.ts', 'support/*.test.mjs', ...reporters],
};

// See docs/agents/quality.md for the indirect consumer of each dependency.
const indirect = {
  backend: ['@prisma/client', 'better-sqlite3', 'tsx'],
  frontend: ['prettier', 'tailwindcss', '@testing-library/dom', 'jsdom'],
  e2e: ['prettier'],
};

const generated = ['src/generated/**', 'src/types/generated.ts', '**/*.d.ts'];
const labels = {
  files: 'unreachable file',
  exports: 'unused export',
  types: 'unused type export',
  dependencies: 'unused dependency',
  devDependencies: 'unused development dependency',
};

function scopeOf(pkg, file, kind) {
  if (pkg === 'e2e' || /(^src\/test\/|\.(test|spec)\.tsx?$)/.test(file)) return 'tests';
  if (kind === 'devDependencies') return 'tooling';
  return 'production';
}

// Knip reports unused exports of entries too. Only the reporter itself has an implicit consumer.
function loadedByPlaywright(pkg, file, kind, name) {
  return pkg === 'e2e' && kind === 'exports' && name === 'default' && reporters.includes(file);
}

function knip(dir, pkg, ignoreExportsUsedInFile) {
  const config = join(dir, 'knip.json');
  writeFileSync(
    config,
    JSON.stringify({
      entry: [...entries[pkg], '*.config.{ts,js}', 'src/test/setup.ts', 'src/**/*.test.{ts,tsx}'],
      project: ['src/**/*.{ts,tsx}', 'public/*.js', 'support/**/*.{ts,mjs}', 'tests/**/*.ts'],
      ignore: generated,
      ignoreDependencies: indirect[pkg],
      includeEntryExports: true,
      ignoreIssues: {
        '**/*.config.{ts,js}': ['exports'],
        'src/test/{globalSetup,pwaRegister}.ts': ['exports'],
      },
      ignoreExportsUsedInFile,
      vite: false,
      vitest: false,
      playwright: false,
      eslint: false,
      prisma: false,
    }),
  );
  const result = execFileSync(
    process.execPath,
    [
      join(import.meta.dirname, 'node_modules/knip/bin/knip.js'),
      '--config',
      config,
      '--no-progress',
      '--no-config-hints',
      '--no-suppressions',
      '--include',
      'files,exports,types,dependencies',
      '--reporter',
      'json',
      '--no-exit-code',
    ],
    { cwd: join(dir, pkg), encoding: 'utf8' },
  );
  return JSON.parse(result).issues;
}

function unused(dir, pkg) {
  // With local references enabled, Knip omits exports used inside their own file.
  const unreferenced = new Set(
    knip(dir, pkg, true).flatMap(({ file, exports, types }) =>
      [...exports, ...types].map(({ name }) => JSON.stringify([file, name])),
    ),
  );
  const findings = [];
  for (const row of knip(dir, pkg, false)) {
    const file = row.file;
    for (const [kind, label] of Object.entries(labels)) {
      for (const { name, line } of row[kind]) {
        if (loadedByPlaywright(pkg, file, kind, name)) continue;
        const local =
          ['exports', 'types'].includes(kind) && !unreferenced.has(JSON.stringify([file, name]));
        findings.push({
          scope: scopeOf(pkg, file, kind),
          kind: local ? 'export used internally' : label,
          symbol: kind === 'files' ? '' : name,
          locations: [{ file: pkg + '/' + file, line }],
        });
      }
    }
  }
  return findings;
}

function clones(dir, pkg, files, scope) {
  const cwd = join(dir, pkg);
  const result = runJscpd(
    [
      '--reporters',
      'json',
      '--output',
      dir,
      '--absolute',
      '--workers',
      '2',
      '--kind',
      'exact',
      '--min-lines',
      '10',
      '--min-tokens',
      '80',
      '--cross-formats',
      'typescript,tsx',
      ...files,
    ],
    { cwd, encoding: 'utf8' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('jscpd failed: ' + result.stderr);
  const report = JSON.parse(readFileSync(join(dir, 'jscpd-report.json'), 'utf8'));
  return report.duplicates.map(({ firstFile, secondFile, tokens }) => {
    const pair = [firstFile, secondFile].sort(
      (a, b) => a.name.localeCompare(b.name) || a.start - b.start,
    );
    return {
      scope,
      kind: 'exact clone',
      symbol: tokens + ' tokens',
      locations: pair.map(({ name, start, end }) => ({
        file: relative(dir, name),
        line: start,
        end,
      })),
      // jscpd's fragment includes text outside the matched columns. Its offsets are bytes.
      content: pair
        .map(({ name, startLoc, endLoc }) =>
          readFileSync(name)
            .subarray(startLoc.position, endLoc.position)
            .toString()
            .replace(/\s+/g, ' '),
        )
        .sort(),
    };
  });
}

function decision(node) {
  return (
    ts.isIfStatement(node) ||
    ts.isConditionalExpression(node) ||
    ts.isIterationStatement(node, false) ||
    ts.isCaseClause(node) ||
    ts.isCatchClause(node) ||
    (ts.isBinaryExpression(node) &&
      [
        ts.SyntaxKind.AmpersandAmpersandToken,
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.QuestionQuestionToken,
      ].includes(node.operatorToken.kind))
  );
}

function inspectSource(dir, file, scope) {
  const source = ts.createSourceFile(
    file,
    readFileSync(join(dir, file), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const findings = scope === 'tests' ? assertionFindings(source) : [];
  function visit(node, current) {
    // Each callback has its own score, independent of the enclosing function.
    if (ts.isFunctionLike(node) && node.body) {
      const score = { value: 1 };
      ts.forEachChild(node, (child) => visit(child, score));
      if (score.value > 10) {
        const name = node.name ?? node.parent.name;
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        findings.push({
          scope,
          kind: 'complex function',
          symbol: (name?.getText() ?? '<anonymous>') + ' (score ' + score.value + ')',
          locations: [{ file, line }],
          content: node.getText(),
        });
      }
      return;
    }
    if (current && decision(node)) current.value++;
    ts.forEachChild(node, (child) => visit(child, current));
  }
  visit(source);
  return findings;
}

export function inspect(dir, pkg) {
  const findings = unused(dir, pkg);
  const files = globSync(pkg === 'e2e' ? '{support,tests}/**/*.ts' : 'src/**/*.{ts,tsx}', {
    cwd: join(dir, pkg),
    exclude: generated,
  }).sort();
  const scopes = Object.groupBy(files, (file) => scopeOf(pkg, file));
  for (const [scope, paths] of Object.entries(scopes)) {
    findings.push(...clones(dir, pkg, paths, scope));
    for (const file of paths) findings.push(...inspectSource(dir, pkg + '/' + file, scope));
  }
  if (pkg === 'e2e') {
    // The launcher tests use node:test outside the TypeScript clone scan.
    for (const file of globSync('e2e/support/*.test.mjs', { cwd: dir }))
      findings.push(...inspectSource(dir, file, 'tests'));
  }
  return findings;
}
