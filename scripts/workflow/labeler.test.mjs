import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import test from 'node:test';
import { root } from './changes.mjs';

// Comments are dropped so that they can name what the workflow must not do.
const read = (file) =>
  readFileSync(join(root, file), 'utf8')
    .replace(/^\s*#.*\n/gm, '')
    .replace(/ +#.*$/gm, '');

const workflow = read('.github/workflows/labeler.yml');

/** Only knows the two rule shapes in use, and fails on any other one. */
function parseRules(text) {
  const rules = [];
  const rest = text
    .replace(/^(\S+):\n {2}- head-branch: \['(.+)'\]\n/gm, (_, label, pattern) => {
      const regexp = new RegExp(pattern);
      rules.push({ label, matches: ({ branch }) => regexp.test(branch) });
      return '';
    })
    .replace(
      /^(\S+):\n {2}- changed-files:\n {6}- any-glob-to-any-file: \['(.+)'\]\n/gm,
      (_, label, glob) => {
        rules.push({
          label,
          matches: ({ files }) => files.some((file) => posix.matchesGlob(file, glob)),
        });
        return '';
      },
    );
  assert.equal(rest.trim(), '', 'unknown rule shape: extend parseRules');
  return rules;
}

const rules = parseRules(read('.github/labeler.yml'));

for (const [branch, files, expected] of [
  ['fix/C-74-import-zero-stock', ['backend/src/routes/imports.ts'], ['fix']],
  ['feature/F-24-shopping-list', ['frontend/src/App.tsx'], ['feature']],
  ['docs/D-54-short-agent-guides', ['AGENTS.md'], ['docs']],
  ['chore/D-66-labeler-startup', ['.github/workflows/labeler.yml'], ['ci']],
  ['fix/D-48-rate-limit', ['.github/workflows/ci.yml', 'README.md'], ['fix', 'ci']],
  ['chore/D-70-mysql2-override-watch', ['backend/package.json'], []],
  ['chore/fix/nested', ['.github/labeler.yml', 'docs/workflows/ci.yml'], []],
]) {
  test(`${branch} gets ${expected.join(' and ') || 'no label'}`, () => {
    const labels = rules.filter(({ matches }) => matches({ branch, files })).map((r) => r.label);
    assert.deepEqual(labels, expected);
  });
}

test('every automatic label has a category in the release notes', () => {
  const categories = [...read('.github/release.yml').matchAll(/^ +labels: \[(.+)\]$/gm)];
  const known = categories.flatMap(([, labels]) => labels.split(', '));
  for (const { label } of rules) assert.ok(known.includes(label), label);
});

test('the workflow starts on an event that GitHub allows by default', () => {
  assert.match(workflow, /^on:\n {2}pull_request:\n {4}types: \[opened, reopened\]\n\n/m);
  assert.doesNotMatch(workflow, /pull_request_target/);
});

test('the workflow never removes a label set by hand', () => {
  assert.match(workflow, /^ +sync-labels: false$/m);
});

test('the workflow keeps minimal rights and only runs the pinned action', () => {
  assert.match(workflow, /^permissions: \{\}$/m);
  assert.match(
    workflow,
    /^ {4}permissions:\n {6}contents: read\n {6}pull-requests: write\n {4}steps:$/m,
  );
  assert.match(workflow, /^ {4}if: .+head\.repo\.full_name == github\.repository$/m);
  const uses = [...workflow.matchAll(/\buses: *(.+)$/gm)].map(([, action]) => action);
  assert.equal(uses.length, 1);
  assert.match(uses[0], /^actions\/labeler@[0-9a-f]{40}$/);
  assert.doesNotMatch(workflow, /\brun:|secrets\./);
});
