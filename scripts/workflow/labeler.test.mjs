// Offline simulation of the Labeler condition and rules. It never runs
// actions/labeler: only a pull request opened on GitHub proves the whole chain.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { root } from './changes.mjs';

// Comments are dropped so that they can name what the workflow must not do.
const read = (file) =>
  readFileSync(join(root, file), 'utf8')
    .replace(/^\s*#.*\n/gm, '')
    .replace(/ +#.*$/gm, '');

const workflow = read('.github/workflows/labeler.yml');

/** The whole top-level block of a key, up to the next top-level key. */
const block = (text, key) =>
  text.match(new RegExp(`^${key}:.*\\n(?:(?: .*)?\\n)*`, 'm'))?.[0].trimEnd();

/** Only knows the two rule shapes in use, and fails on any other one. */
function parseRules(text) {
  const rules = [];
  const rest = text
    .replace(/^(\S+):\n {2}- head-branch: \['(.+)'\]\n/gm, (_, label, pattern) => {
      const regexp = new RegExp(pattern);
      rules.push({ label, matches: ({ branch }) => regexp.test(branch) });
      return '';
    })
    // The action matches hidden files (`dot` is true by default), which
    // path.matchesGlob does not. A folder followed by `/**` is a plain prefix.
    .replace(
      /^(\S+):\n {2}- changed-files:\n {6}- any-glob-to-any-file: \['([\w./-]+\/)\*\*'\]\n/gm,
      (_, label, folder) => {
        rules.push({
          label,
          matches: ({ files }) => files.some((file) => file.startsWith(folder)),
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
  ['chore/hidden-file', ['.github/workflows/.hidden.yml'], ['ci']],
  ['fix/D-48-rate-limit', ['.github/workflows/ci.yml', 'README.md'], ['fix', 'ci']],
  ['chore/D-70-mysql2-override-watch', ['backend/package.json'], []],
  ['chore/fix/nested', ['.github/labeler.yml', 'docs/workflows/ci.yml'], []],
]) {
  test(`simulated rules: ${branch} gets ${expected.join(' and ') || 'no label'}`, () => {
    const labels = rules.filter(({ matches }) => matches({ branch, files })).map((r) => r.label);
    assert.deepEqual(labels, expected);
  });
}

test('every automatic label has a category in the release notes', () => {
  const categories = [...read('.github/release.yml').matchAll(/^ +labels: \[(.+)\]$/gm)];
  const known = categories.flatMap(([, labels]) => labels.split(', '));
  for (const { label } of rules) assert.ok(known.includes(label), label);
});

const sameRepository = 'github.event.pull_request.head.repo.full_name == github.repository';
const notDependabot = "github.event.pull_request.user.login != 'dependabot[bot]'";
const condition = `${sameRepository} && ${notDependabot}`;

const pullRequests = [
  { name: 'owner', author: 'owner', runs: true },
  { name: 'owner, reopened by Dependabot', author: 'owner', actor: 'dependabot[bot]', runs: true },
  { name: 'fork', author: 'guest', repo: 'guest/carta', runs: false },
  { name: 'fork, reopened by the owner', author: 'guest', actor: 'owner', repo: 'guest/carta' },
  { name: 'deleted fork', author: 'guest', repo: null },
  { name: 'Dependabot', author: 'dependabot[bot]' },
  { name: 'Dependabot, reopened by the owner', author: 'dependabot[bot]', actor: 'owner' },
];

/** Pull requests for which a condition gives the wrong answer. */
function mistakes(expression) {
  // These operators mean the same in JavaScript. GitHub reads a property of
  // null as null, hence the optional chaining.
  const evaluate = new Function('github', 'always', `return ${expression.replaceAll('.', '?.')}`);
  return pullRequests
    .filter(({ author, actor = author, repo = 'owner/carta', runs = false }) => {
      const head = { repo: repo && { full_name: repo } };
      const event = { pull_request: { user: { login: author }, head } };
      const github = { repository: 'owner/carta', actor, event };
      return evaluate(github, () => true) !== runs;
    })
    .map(({ name }) => name);
}

test('the job condition is exactly the expected one', () => {
  const conditions = [...workflow.matchAll(/^.*\bif:.*$/gm)].map(([line]) => line);
  assert.deepEqual(conditions, [`    if: ${condition}`]);
});

test('simulated condition: runs for branches of this repository, except by Dependabot', () => {
  assert.deepEqual(mistakes(condition), []);
});

const forks = ['fork', 'fork, reopened by the owner', 'deleted fork'];
const dependabot = ['Dependabot', 'Dependabot, reopened by the owner'];
for (const [name, expression, expected] of [
  ['always()', `always() || ${condition}`, [...forks, ...dependabot]],
  ['no author check', sameRepository, dependabot],
  ['no repository check', notDependabot, forks],
  [
    'the actor instead of the author',
    `${sameRepository} && github.actor != 'dependabot[bot]'`,
    ['owner, reopened by Dependabot', 'Dependabot, reopened by the owner'],
  ],
]) {
  test(`simulated condition: ${name} is wrong`, () => {
    assert.deepEqual(mistakes(expression), expected);
  });
}

test('the workflow only starts when a pull request is opened or reopened', () => {
  // GitHub blocks pull_request_target by default in public repositories.
  assert.equal(block(workflow, 'on'), 'on:\n  pull_request:\n    types: [opened, reopened]');
});

test('the workflow never removes a label set by hand', () => {
  assert.match(workflow, /^ +sync-labels: false$/m);
});

test('the workflow keeps minimal rights and only runs the pinned action', () => {
  assert.equal(block(workflow, 'permissions'), 'permissions: {}');
  assert.deepEqual(
    [...workflow.matchAll(/^ +permissions:\n((?: {6}.+\n)+)/gm)].map(([, rights]) => rights),
    ['      contents: read\n      pull-requests: write\n'],
  );
  const uses = [...workflow.matchAll(/\buses: *(.+)$/gm)].map(([, action]) => action);
  assert.equal(uses.length, 1);
  assert.match(uses[0], /^actions\/labeler@[0-9a-f]{40}$/);
  assert.doesNotMatch(workflow, /\brun:|secrets\./);
});
