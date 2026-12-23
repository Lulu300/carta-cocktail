import assert from 'node:assert/strict';
import { readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { repository, skipWithout } from './repository-fixture.mjs';

const FILE = 'docs/releases/v1.5.0.md';
const RC_FILE = 'docs/releases/v1.5.0-rc.2.md';

// The runner image has yq: a missing one must fail there, not skip the rules
const skip = skipWithout('yq', process.env.GITHUB_ACTIONS === 'true');

function notes({ version = '1.5.0', breaking = 'false', actions = '[]' } = {}) {
  return `---
version: ${version}
date: 2026-12-22
breaking: ${breaking}
required_actions: ${actions}
---

## Summary
`;
}

/** Notes whose closing line is replaced, or removed when `closing` is null. */
function closedBy(closing, text = '') {
  return notes().replace('\n---\n', closing === null ? '\n' : `\n${closing}\n`) + text;
}

const LATER_SEPARATOR = '\nOrdinary text.\n\n---\n\nMore text.\n';

const VALID_ACTIONS = `
  - when: before
    action: "Back up the database."
  - when: after
    action: "Sign in again."`;

function rules(result) {
  return [...result.stdout.matchAll(/^::error file=([^,]+),title=release-notes\/([\w-]+)::/gm)].map(
    ([, file, rule]) => `${file} ${rule}`,
  );
}

/** Runs `tag` and also returns what it wrote to $GITHUB_OUTPUT. */
function tag(repo, version) {
  repo.write('output', '');
  const GITHUB_OUTPUT = join(repo.cwd, 'output');
  const result = repo.run('release-notes.mjs', ['tag', version], { GITHUB_OUTPUT });
  return { ...result, output: readFileSync(GITHUB_OUTPUT, 'utf8') };
}

test('a tag gets the path of its valid notes', { skip }, (t) => {
  const repo = repository(t);
  repo.write(FILE, notes({ actions: VALID_ACTIONS }));
  const result = tag(repo, '1.5.0');
  assert.equal(result.status, 0, result.stdout);
  assert.equal(result.output, `path=${FILE}\n`);
});

const valid = {
  'comments and an unknown key in the front matter': notes().replace(
    'date:',
    '# Reviewed twice\nnote: safe\ndate:',
  ),
  'a separator in the text': notes() + LATER_SEPARATOR,
  'a longer separator in the text': `${notes()}\n----\n`,
  'nothing after the closing line': notes().replace(/\n---\n[^]*/, '\n---'),
};

for (const [name, content] of Object.entries(valid)) {
  test(`the pull request and the tag accept ${name}`, { skip }, (t) => {
    const repo = repository(t);
    const base = repo.commit();
    repo.write(FILE, content);
    repo.commit();
    for (const args of [
      ['changed', base],
      ['tag', '1.5.0'],
    ]) {
      const result = repo.run('release-notes.mjs', args);
      assert.equal(result.status, 0, result.stdout);
    }
  });
}

test('a pre-release uses the notes of its target version, unless it has its own', { skip }, (t) => {
  const repo = repository(t);
  repo.write(FILE, notes());
  assert.equal(tag(repo, '1.5.0-rc.2').output, `path=${FILE}\n`);

  repo.write(RC_FILE, notes({ version: '1.5.0-rc.2' }));
  assert.equal(tag(repo, '1.5.0-rc.2').output, `path=${RC_FILE}\n`);

  // No fallback for a file that exists but is invalid
  repo.write(RC_FILE, notes());
  const result = tag(repo, '1.5.0-rc.2');
  assert.equal(result.status, 1);
  assert.deepEqual(rules(result), [`${RC_FILE} version`]);
  assert.equal(result.output, '');
});

test(
  'a tag without notes is refused, and a final one ignores the pre-release file',
  { skip },
  (t) => {
    const repo = repository(t);
    const missing = tag(repo, '1.5.0-rc.2');
    assert.equal(missing.status, 1);
    assert.match(missing.stdout, /missing::.*v1\.5\.0-rc\.2\.md or docs\/releases\/v1\.5\.0\.md/);

    repo.write(RC_FILE, notes({ version: '1.5.0-rc.2' }));
    const final = tag(repo, '1.5.0');
    assert.equal(final.status, 1);
    assert.deepEqual(rules(final), [`${FILE} missing`]);
  },
);

const invalid = {
  'another version': [notes({ version: '1.5.1' }), ['version']],
  'a version with its v': [notes({ version: 'v1.5.0' }), ['version']],
  'CRLF line endings': [notes().replaceAll('\n', '\r\n'), ['line-endings']],
  'one CR in the text': [`${notes()}a\rb\n`, ['line-endings']],
  'no opening line': [notes().slice(4), ['front-matter']],
  'an empty file': ['', ['front-matter']],
  'no closing line': [closedBy(null), ['front-matter']],
  'no closing line before key-value text': [
    closedBy(null, 'Note: this release is safe.\n'),
    ['front-matter'],
  ],
  'a closing line written as ...': [closedBy('...'), ['front-matter']],
  ...Object.fromEntries(
    ['----', '--- # text', '--- ', '---\t'].flatMap((closing) => [
      [
        `a closing line written as ${JSON.stringify(closing)}`,
        [closedBy(closing), ['front-matter']],
      ],
      [
        `${JSON.stringify(closing)} before a later separator`,
        [closedBy(closing, LATER_SEPARATOR), ['front-matter']],
      ],
    ]),
  ),
  'invalid YAML': [notes({ version: '[1.5.0' }), ['yaml']],
  'breaking as text': [notes({ breaking: '"false"' }), ['breaking']],
  'no list of actions': [notes({ actions: '' }), ['required-actions']],
  'an action without its timing': [notes({ actions: '[{ action: x }]' }), ['required-actions']],
  'an unknown timing': [notes({ actions: '[{ when: during, action: x }]' }), ['required-actions']],
  'one bad action after a good one': [
    notes({ actions: `${VALID_ACTIONS}\n  - action: "Restart."` }),
    ['required-actions'],
  ],
  'an empty action': [notes({ actions: '[{ when: after, action: "" }]' }), ['required-actions']],
  'an action that is a list': [notes({ actions: '[[x]]' }), ['required-actions']],
  'several broken rules': [
    notes({ version: '1.5.1', breaking: 'no', actions: 'none' }),
    ['version', 'breaking', 'required-actions'],
  ],
};

for (const [name, [content, expected]] of Object.entries(invalid)) {
  test(`the pull request and the tag refuse ${name}`, { skip }, (t) => {
    const repo = repository(t);
    const base = repo.commit();
    repo.write(FILE, content);
    repo.commit();
    for (const result of [
      repo.run('release-notes.mjs', ['changed', base]),
      repo.run('release-notes.mjs', ['tag', '1.5.0']),
    ]) {
      assert.equal(result.status, 1, result.stdout);
      assert.deepEqual(
        rules(result),
        expected.map((rule) => `${FILE} ${rule}`),
      );
    }
  });
}

test('the message for an open front matter asks for the closing line', { skip }, (t) => {
  const repo = repository(t);
  repo.write(FILE, closedBy('--- '));
  const result = repo.run('release-notes.mjs', ['tag', '1.5.0']);
  assert.match(
    result.stdout,
    /front-matter::Close the front matter with a line that is exactly ---$/m,
  );
});

test('a pull request only answers for the notes it changes', { skip }, (t) => {
  const repo = repository(t);
  repo.write('docs/releases/v1.4.0.md', 'old and invalid');
  repo.write('docs/releases/v1.3.0.md', 'deleted below');
  const base = repo.commit();
  // The base moves on: its own changes are not those of the pull request
  repo.write('docs/releases/v1.4.1.md', 'invalid on the base');
  const target = repo.commit();
  repo.git('checkout', '-q', '--detach', base);

  repo.git('rm', '-q', 'docs/releases/v1.3.0.md');
  repo.write('docs/releases/TEMPLATE.md', 'not notes');
  repo.write('docs/releases/README.md', 'not notes');
  repo.write('docs/other/v1.6.0.md', 'not notes');
  repo.commit();
  const none = repo.run('release-notes.mjs', ['changed', target]);
  assert.equal(none.status, 0, none.stdout);
  assert.match(none.stdout, /No release notes changed/);

  repo.write(FILE, notes());
  repo.write(RC_FILE, notes({ version: '1.5.0-rc.2' }));
  repo.commit();
  const valid = repo.run('release-notes.mjs', ['changed', target]);
  assert.equal(valid.status, 0, valid.stdout);
  assert.match(valid.stdout, /v1\.5\.0\.md: valid/);
  assert.match(valid.stdout, /v1\.5\.0-rc\.2\.md: valid/);

  // Not committed yet: the author sees the error first
  repo.write(FILE, notes({ version: '1.5.1' }));
  assert.deepEqual(rules(repo.run('release-notes.mjs', ['changed', target])), [`${FILE} version`]);
});

test('a new note is validated before git add, and only once after it', { skip }, (t) => {
  const repo = repository(t);
  repo.write('.gitignore', 'docs/releases/v1.7.0.md\n');
  const base = repo.commit();
  // Copied from the template, as the README asks, and not added yet
  repo.write(FILE, notes({ version: '9.9.9' }).replaceAll('\n', '\r\n'));
  repo.write(RC_FILE, notes({ version: '1.5.0-rc.2' }));
  repo.write('docs/releases/v1.6.md', notes());
  repo.write('docs/releases/v1.7.0.md', 'ignored and invalid');
  repo.write('docs/releases/draft.md', 'not notes');

  const expected = [`${FILE} line-endings`, 'docs/releases/v1.6.md file-name'];
  const check = () => {
    const result = repo.run('release-notes.mjs', ['changed', base]);
    assert.equal(result.status, 1, result.stdout);
    assert.deepEqual(rules(result).sort(), expected);
    assert.equal(result.stdout.match(/v1\.5\.0-rc\.2\.md: valid/g)?.length, 1);
    assert.doesNotMatch(result.stdout, /v1\.7\.0|draft/);
  };

  const index = readFileSync(join(repo.cwd, '.git/index'));
  check();
  assert.deepEqual(readFileSync(join(repo.cwd, '.git/index')), index);
  repo.git('add', '--intent-to-add', 'docs/releases');
  check();
  repo.git('add', 'docs/releases');
  check();
  repo.commit();
  check();

  // Out of the index but still on disk, and known to the base
  const head = repo.git('rev-parse', 'HEAD');
  repo.git('rm', '-q', '--cached', RC_FILE);
  const removed = repo.run('release-notes.mjs', ['changed', head]);
  assert.equal(removed.status, 0, removed.stdout);
  assert.equal(removed.stdout.match(/v1\.5\.0-rc\.2\.md: valid/g)?.length, 1);
});

test('a renamed file is validated under its new name', { skip }, (t) => {
  const repo = repository(t);
  repo.write(FILE, notes());
  const base = repo.commit();
  repo.git('mv', FILE, 'docs/releases/v1.6.0.md');
  repo.commit();
  const result = repo.run('release-notes.mjs', ['changed', base]);
  assert.deepEqual(rules(result), ['docs/releases/v1.6.0.md version']);
});

test('a file name that no tag reads is refused, and cannot forge an annotation', { skip }, (t) => {
  const repo = repository(t);
  const base = repo.commit();
  const names = [
    '1.5.0.md',
    'V1.5.0.md',
    'old/v1.5.0.md',
    'v1.05.0.md',
    'v1.5.0-beta.1.md',
    'v1.5.0.MD',
    'v1.5.md',
    'v9\n::warning::forged.md',
  ];
  for (const name of names) {
    // One at a time: a file system may ignore the case of the names
    repo.write(`docs/releases/${name}`, notes());
    repo.commit();
    const result = repo.run('release-notes.mjs', ['changed', base]);
    assert.equal(result.status, 1, name);
    assert.equal(rules(result).length, 1, name);
    assert.match(rules(result)[0], / file-name$/);
    assert.doesNotMatch(result.stdout, /^::warning/m);
    repo.git('rm', '-q', '--', `docs/releases/${name}`);
    repo.commit();
  }
});

test('a check that cannot run is not reported as invalid notes', (t) => {
  const repo = repository(t);
  repo.write(FILE, notes());
  const base = repo.commit();
  // The other yq, a jq wrapper, does not read front matter
  repo.fakeTool('yq', 'echo "yq 3.4.3"');
  const other = repo.run('release-notes.mjs', ['tag', '1.5.0']);
  assert.equal(other.status, 2);
  assert.match(other.stdout, /^::error title=release-notes::yq 4 .* is required/m);

  repo.fakeTool('yq', '[ "$1" = --version ] && echo mikefarah/yq && exit\nkill -9 $$');
  const killed = repo.run('release-notes.mjs', ['tag', '1.5.0']);
  assert.equal(killed.status, 2);
  assert.match(killed.stdout, /yq did not finish/);

  repo.fakeTool('yq', 'echo mikefarah/yq');
  assert.equal(repo.run('release-notes.mjs', ['changed', 'missing-ref']).status, 2);
  for (const args of [[], ['tag'], ['tag', '../1.5.0'], ['tag', '1.5.0', 'x'], ['other', base]]) {
    assert.equal(repo.run('release-notes.mjs', args).status, 2, args.join(' '));
  }
});

test('a link to a missing file is reported as missing notes', { skip }, (t) => {
  const repo = repository(t);
  repo.write('docs/releases/README.md', '');
  const base = repo.commit();
  symlinkSync('nowhere', join(repo.cwd, FILE));
  repo.commit();
  const result = repo.run('release-notes.mjs', ['changed', base]);
  assert.equal(result.status, 1, result.stdout);
  assert.deepEqual(rules(result), [`${FILE} missing`]);
});
