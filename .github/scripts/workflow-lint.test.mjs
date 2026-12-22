import assert from 'node:assert/strict';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { repository, skipWithout } from './repository-fixture.mjs';
import { classify } from './workflow-lint.mjs';

// The Workflow lint job installs both linters. Elsewhere they are optional.
const required = process.env.LINTERS_REQUIRED === 'true';
const skip = skipWithout('actionlint', required) || skipWithout('shellcheck', required);

const WORKFLOW = '.github/workflows/check.yml';

function workflow(run, { on = 'push', needs = '' } = {}) {
  return `on: ${on}
jobs:
  check:
    runs-on: ubuntu-latest${needs && `\n    needs: ${needs}`}
    steps:
      - run: ${run}
`;
}

/** Report sections as { errors, style, historical }, each a list of lines. */
function sections(result) {
  const [, errors, style, historical] = result.stdout.split(/^### .*$/m).map((section) =>
    section
      .split('\n')
      .filter((line) => line.startsWith('    '))
      .map((line) => line.trim()),
  );
  return { errors, style, historical };
}

const finding = (over = {}) => ({
  file: 'a.sh',
  line: 3,
  rule: 'SC2086',
  level: 'info',
  message: 'Double quote',
  source: 'echo $a',
  ...over,
});

test('a finding that only moved is historical, one more occurrence is new', () => {
  const moved = finding({ line: 9 });
  const copy = finding({ line: 12 });
  assert.deepEqual(classify([finding()], [moved, copy]), {
    errors: [],
    style: [copy],
    historical: [moved],
  });
});

test('a finding follows its renamed file, not a copy', () => {
  const renames = new Map([['a.sh', 'b.sh']]);
  const renamed = finding({ file: 'b.sh' });
  const copy = finding({ file: 'c.sh' });
  assert.deepEqual(classify([finding()], [renamed, copy], renames), {
    errors: [],
    style: [copy],
    historical: [renamed],
  });
});

test('positions quoted in a message do not make it new, another line does', () => {
  const before = finding({ level: 'error', message: 'defined at line:3,col:5' });
  const moved = { ...before, message: 'defined at line:8,col:5' };
  const edited = { ...before, source: 'echo $b' };
  assert.deepEqual(classify([before, before], [moved, edited]), {
    errors: [edited],
    style: [],
    historical: [moved],
  });
});

test(
  'an invalid workflow and an invalid script fail the check, without being run',
  { skip },
  (t) => {
    const repo = repository(t);
    const base = repo.commit();
    const marker = join(repo.cwd, 'executed');
    repo.write(WORKFLOW, workflow('echo ok', { needs: 'missing' }));
    repo.write('tools/broken.sh', `#!/bin/sh\ntouch '${marker}'\nif true; then\n`, 0o755);
    repo.commit();

    const result = repo.run('workflow-lint.mjs', [base]);
    assert.equal(result.status, 1, result.stdout);
    const { errors } = sections(result);
    assert.ok(
      errors.some((line) => line.startsWith(`${WORKFLOW}:`) && line.includes(' job-needs ')),
    );
    assert.ok(errors.some((line) => /^tools\/broken\.sh:\d+ SC1\d+ \(error\)/.test(line)));
    assert.match(result.stdout, /^::error file=tools\/broken\.sh,line=\d+,title=SC1\d+::/m);
    assert.equal(existsSync(marker), false);
  },
);

test('style diagnostics are informational, in scripts and in run blocks', { skip }, (t) => {
  const repo = repository(t);
  const base = repo.commit();
  repo.write(WORKFLOW, workflow('echo $HOME'));
  repo.write('style.sh', '#!/bin/sh\necho $1\n');
  repo.commit();

  const summary = join(repo.cwd, '.git/summary');
  const result = repo.run('workflow-lint.mjs', [base], { GITHUB_STEP_SUMMARY: summary });
  assert.equal(result.status, 0, result.stdout);
  const { errors, style } = sections(result);
  assert.deepEqual(errors, []);
  assert.equal(style.length, 2);
  assert.match(style[0], /^\.github\/workflows\/check\.yml:6 SC2086 \(info\) Double quote/);
  assert.match(style[1], /^style\.sh:2 SC2086 \(info\) Double quote/);
  assert.match(result.stdout, /^::notice file=style\.sh,line=2,title=SC2086::/m);
  assert.match(readFileSync(summary, 'utf8'), /style\.sh:2 SC2086/);
});

test('what the merge base already had is reported apart, even as an error', { skip }, (t) => {
  const repo = repository(t);
  repo.write('old.sh', '#!/bin/sh\necho $1\n');
  repo.write(WORKFLOW, workflow('echo ok', { needs: 'missing' }));
  const base = repo.commit();
  repo.git('mv', 'old.sh', 'renamed.sh');
  repo.write(WORKFLOW, `# moves every line\n${workflow('echo ok', { needs: 'missing' })}`);
  repo.commit();

  const result = repo.run('workflow-lint.mjs', [base]);
  assert.equal(result.status, 0, result.stdout);
  const { errors, style, historical } = sections(result);
  assert.deepEqual([errors, style], [[], []]);
  assert.equal(historical.length, 2);
  assert.doesNotMatch(result.stdout, /^::/m);
});

test('an unchanged workflow that a change breaks is a new error', { skip }, (t) => {
  const repo = repository(t);
  const caller = 'on: push\njobs:\n  call:\n    uses: ./.github/workflows/check.yml\n';
  repo.write('.github/workflows/caller.yml', caller);
  repo.write(WORKFLOW, workflow('echo ok', { on: 'workflow_call' }));
  const base = repo.commit();
  const inputs =
    '\n  workflow_call:\n    inputs:\n      name:\n        type: string\n        required: true';
  repo.write(WORKFLOW, workflow('echo ok', { on: inputs }));
  repo.commit();

  const result = repo.run('workflow-lint.mjs', [base]);
  assert.equal(result.status, 1, result.stdout);
  assert.match(
    sections(result).errors.join('\n'),
    /^\.github\/workflows\/caller\.yml:4 workflow-call/,
  );
});

test('unusual names are checked, links and .shellcheckrc are not followed', { skip }, (t) => {
  const repo = repository(t);
  const base = repo.commit();
  const style = '#!/bin/sh\necho $1\n';
  repo.write('-x.sh', style);
  repo.write('dir with space/é.bash', style);
  repo.write('new\n::error::forged.sh', style);
  repo.write('.shellcheckrc', 'disable=all\n');
  symlinkSync('/etc/hosts', join(repo.cwd, 'link.sh'));
  repo.commit();

  const result = repo.run('workflow-lint.mjs', [base]);
  assert.equal(result.status, 0, result.stdout);
  assert.equal(sections(result).style.length, 3);
  assert.doesNotMatch(result.stdout, /link\.sh/);
  assert.doesNotMatch(result.stdout, /^::error/m);
});

test('a linter that is missing, crashes or prints no report fails the check', (t) => {
  const repo = repository(t);
  repo.write('a.sh', '#!/bin/sh\n');
  const base = repo.commit();
  const version = '[ "$1" = --version ] && echo 1.0.0 && exit';
  repo.fakeTool('actionlint', 'echo 1.0.0');
  const failures = {
    'exit 127': /shellcheck is not available/,
    [`${version}\necho broken >&2; exit 2`]: /shellcheck failed \(2\): broken/,
    [`${version}\nkill -9 $$`]: /shellcheck failed/,
    [`${version}\necho oops`]: /shellcheck did not return JSON/,
  };
  for (const [body, message] of Object.entries(failures)) {
    repo.fakeTool('shellcheck', body);
    const result = repo.run('workflow-lint.mjs', [base]);
    assert.equal(result.status, 2, result.stdout);
    assert.match(result.stdout, message);
  }
});

test('a wrong base or usage fails the check', (t) => {
  const repo = repository(t);
  repo.commit();
  repo.fakeTool('actionlint', 'echo 1.0.0');
  repo.fakeTool('shellcheck', 'echo 1.0.0');
  for (const args of [[], ['missing-ref'], ['--all'], ['HEAD', 'HEAD']]) {
    assert.equal(repo.run('workflow-lint.mjs', args).status, 2, args.join(' '));
  }
});
