// node --test docs/plan/build.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { listFieldErrors, parseFrontmatter } from './build.mjs';

const header = (lines) => parseFrontmatter(`---\n${lines.join('\n')}\n---\n`).data;

test('accepts bracketed lists, empty lists and absent fields', () => {
  assert.deepEqual(listFieldErrors('T.md', header(['depends_on: [A-01]', 'touches: [a/, b.ts]', 'sources: []'])), []);
  assert.deepEqual(listFieldErrors('T.md', header(['id: T-01'])), []);
});

for (const [name, lines] of [
  ['scalar', ['touches: scripts/upgrade-test/']],
  ['scalar followed by a list', ['touches: scripts/upgrade-test/, [backend/]']],
  ['missing closing bracket', ['touches: [a, b']],
  ['empty value', ['touches:']],
  ['multi-line YAML list', ['touches:', '  - a', '  - b']],
]) {
  test(`refuses ${name}, naming the file and the field`, () => {
    const errors = listFieldErrors('T-01-x.md', header(lines));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /^T-01-x\.md : champ « touches » : liste attendue entre crochets/);
  });
}

test('checks depends_on and sources too', () => {
  const errors = listFieldErrors('T.md', header(['depends_on: A-01', 'sources: "01-report.md §x"']));
  assert.equal(errors.length, 2);
  assert.match(errors[0], /« depends_on »/);
  assert.match(errors[1], /« sources »/);
});

// Use the real entry point, including Git discovery, without relying on the current checkout's lot.
function fixture(t, tasks, refs = []) {
  const cwd = mkdtempSync(join(tmpdir(), 'carta.'));
  t.after(() => rmSync(cwd, { recursive: true }));
  const dir = join(cwd, 'docs/plan');
  mkdirSync(join(dir, 'tasks'), { recursive: true });
  for (const file of ['build.mjs', 'template.html']) {
    copyFileSync(new URL(file, import.meta.url), join(dir, file));
  }
  for (const [id, { body = `Task ${id}`, ...overrides }] of Object.entries(tasks)) {
    const fields = {
      id, title: `Task ${id}`, phase: id[0], lane: 'docs', criticite: 'haute', effort: 'S',
      status: 'todo', owner: 'agent', touches: `[docs/${id}.md]`, depends_on: '[]', ...overrides,
    };
    const lines = Object.entries(fields).filter(([, value]) => value !== null)
      .map(([key, value]) => `${key}: ${value}`);
    writeFileSync(join(dir, 'tasks', `${id}-test.md`), `---\n${lines.join('\n')}\n---\n${body}\n`);
  }
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  git('init', '-q', '-b', 'develop');
  if (refs.length) {
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--no-gpg-sign', '--allow-empty', '-m', 'test: fixture');
    for (const ref of refs) git('update-ref', ref, 'HEAD');
  }
  const run = (...args) => execFileSync(process.execPath, ['docs/plan/build.mjs', ...args], { cwd, encoding: 'utf8' });
  const json = JSON.parse(run('--json'));
  const cli = run('--ready');
  const output = run();
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const script = html.match(/<script>([\s\S]+)<\/script>/)[1];
  return { ...json, cwd, cli, output, render: (view) => render(script, view) };
}

// Run the generated page's router and templates. Only the rendered markup is needed.
function render(script, view) {
  const elements = {};
  const document = {
    documentElement: { dataset: {} },
    addEventListener() {},
    querySelector(selector) {
      return elements[selector] ??= { addEventListener() {}, querySelectorAll: () => [], showModal() {} };
    },
  };
  runInNewContext(script, {
    document, location: { hash: `#/${view}` }, window: { addEventListener() {}, scrollTo() {} },
  });
  return elements;
}

test('task details resolve file links as they do in the source Markdown', (t) => {
  const links = {
    guide: '../../operations.md#deux-photos-pour-une-même-copie-réduite',
    plan: '../README.md#auteur',
    root: '../../../README.md#running-tests',
    sibling: 'D-01-test.md',
    local: './D-01-test.md?view=full#section',
  };
  const body = Object.entries(links).map(([label, href]) => `- [${label}](${href})`).join('\n');
  const plan = fixture(t, { 'C-115': { body }, 'D-01': {} });
  const drawer = plan.render('tache/C-115')['#drawer'].innerHTML;
  const board = pathToFileURL(join(plan.cwd, 'docs/plan/index.html'));
  const source = pathToFileURL(join(plan.cwd, plan.tasks.find((task) => task.id === 'C-115').path));
  const rendered = new Map([...drawer.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map(([, href, label]) => [label, href]));
  for (const [label, href] of Object.entries(links)) {
    const actual = new URL(rendered.get(label), board);
    const expected = new URL(href, source);
    assert.equal(actual.href, expected.href, label);
  }
});

test('task details preserve external protections, dashboard navigation, escaping and link filtering', (t) => {
  const body = [
    '[web](https://example.test/guide?a=1&b=2#part)',
    '[plan](#/plan) [section](#points-dattention) D-01',
    '[root](/docs/guide.md) [escaped](./file.md?a="x"&b=2)',
    '[script](javascript:alert) [data](data:text/html,test) [file](file:///tmp/test.md)',
  ].join('\n');
  const plan = fixture(t, { 'C-115': { body }, 'D-01': {} });
  const drawer = plan.render('tache/C-115')['#drawer'].innerHTML;
  assert.ok(drawer.includes('<a href="https://example.test/guide?a=1&amp;b=2#part" target="_blank" rel="noopener noreferrer">web</a>'));
  assert.ok(drawer.includes('<a href="#/plan">plan</a> <a href="#points-dattention">section</a>'));
  assert.ok(drawer.includes('<a href="#/tache/D-01" class="tref">D-01</a>'));
  assert.ok(drawer.includes('<a href="/docs/guide.md">root</a>'));
  assert.ok(drawer.includes('file.md?a=&quot;x&quot;&amp;b=2">escaped</a>'));
  for (const label of ['script', 'data', 'file']) assert.ok(drawer.includes(`<a href="#">${label}</a>`));
});

function assertSelection(plan, expected) {
  assert.deepEqual(plan.lot.picked, expected);
  const lot = plan.cli.split('Lot recommandé')[1].split('\n\n')[0];
  assert.deepEqual([...lot.matchAll(/^  ([A-F]-\d+)/gm)].map((m) => m[1]), expected);
  const ready = plan.render('pretes')['#view'].innerHTML;
  assert.deepEqual([...ready.matchAll(/data-prompt="([^"]+)"/g)].map((m) => m[1]), expected);
}

function assertExclusions(plan, expected) {
  const waiting = plan.render('attente')['#view'].innerHTML;
  const cli = plan.cli.split('Hors lot autonome')[1];
  assert.deepEqual(plan.lot.excluded, Object.keys(expected));
  for (const [id, reason] of Object.entries(expected)) {
    const task = plan.tasks.find((t) => t.id === id);
    assert.equal(task.ready, false);
    assert.match(task.exclusion.reason, reason);
    assert.ok(task.exclusion.action);
    const detail = `${task.exclusion.reason} → ${task.exclusion.action}`;
    assert.ok(cli.split(`  ${id} `)[1].split('\n')[1].includes(detail), id);
    assert.ok(waiting.split(`href="#/tache/${id}"`)[1].split('</li>')[0].includes(detail), id);
  }
}

test('only explicit agent work with known paths and done prerequisites gets a launch prompt', (t) => {
  const plan = fixture(t, {
    'A-01': { status: 'done', owner: null, touches: null },
    'A-02': { status: 'dropped' },
    'A-03': { depends_on: '[A-01]' },
    'A-04': { depends_on: '[A-01, A-02]' },
    'A-05': { owner: 'human' },
    'A-06': { owner: 'mixed' },
    'A-07': { owner: null },
    'A-08': { touches: null },
    'A-09': { touches: '[]' },
    'A-10': { touches: '[?]' },
    'A-11': { touches: '[docs/, ../other]' },
    'A-12': { status: 'blocked' },
    'A-13': { depends_on: '[A-12]' },
    'A-14': { status: 'blocked', owner: 'mixed', depends_on: '[A-01]' },
  }, ['refs/heads/fix/A-12-old', 'refs/remotes/origin/docs/A-02-closed']);
  assertSelection(plan, ['A-03']);
  assertExclusions(plan, {
    'A-04': /prérequis abandonnés \(A-02\)/, 'A-05': /action humaine/, 'A-06': /mixte/,
    'A-07': /responsable absent/, 'A-08': /périmètre inconnu/, 'A-09': /périmètre inconnu/,
    'A-10': /périmètre inconnu/, 'A-11': /périmètre inconnu/, 'A-12': /blocage explicite/,
    'A-13': /non terminés \(A-12\)/, 'A-14': /blocage explicite, responsabilité mixte/,
  });
  const abandoned = plan.tasks.find((task) => task.id === 'A-04');
  assert.deepEqual(abandoned.blockedBy, ['A-02']);
  assert.match(abandoned.exclusion.action, /Requalifier/);
  assert.deepEqual(plan.lot.active, []);
  const blocked = plan.tasks.find((task) => task.id === 'A-12');
  assert.deepEqual(blocked.detectedBranches, ['fix/A-12-old']);
  assert.equal(blocked.effStatus, 'blocked');
  assert.deepEqual(plan.summary.phases.A, { total: 14, done: 1, dropped: 1, closed: 2 });
  assert.match(plan.cli, /1\/14 tâches terminées, 1 abandonnées/);
  assert.match(plan.output, /1 terminées, 1 abandonnées/);
  const overall = plan.render('plan')['#overall'].innerHTML;
  assert.match(overall, /1 \/ 14 tâches terminées/);
  assert.match(overall, /Abandonnée <b>1/);
  assert.match(plan.render('tache/A-01')['#drawer'].innerHTML, /Non renseigné/);
  assert.doesNotMatch(plan.render('tache/A-04')['#drawer'].innerHTML, /dr-prompt/);
  assert.match(plan.render('tache/A-03')['#drawer'].innerHTML, /dr-prompt/);
});

test('reserves active paths, package pairs and migrations across branches, reviews and the picked lot', (t) => {
  const plan = fixture(t, {
    'B-01': { touches: '[backend/package-lock.json, docs/guide/]' },
    'B-02': { touches: '[./backend/package.json]' },
    'B-03': { touches: '[frontend/package.json]' },
    'B-04': { touches: '[frontend/package-lock.json]' },
    'B-05': { touches: '[docs/guide/example.md]' },
    'B-06': { status: 'review', touches: '[frontend/src/**/*.ts]' },
    'B-07': { touches: '[frontend/src/lib/test.ts]' },
    'B-08': { touches: '[backend/prisma/migrations/one/migration.sql]' },
    'B-09': { touches: '[backend/prisma/migrations/two/migration.sql]' },
    'B-10': { touches: '[backend/prisma/schema.prisma]' },
    'B-11': { status: 'in-progress', touches: '[e2e/tests/example.ts]' },
    'B-12': { touches: '[e2e/tests/]' },
  }, ['refs/remotes/origin/chore/B-01-deps', 'refs/heads/docs/B-06-review']);
  assertSelection(plan, ['B-03', 'B-08']);
  assert.deepEqual(plan.lot.active, ['B-01', 'B-06', 'B-11']);
  assert.equal(plan.summary.status.review, 1);
  assertExclusions(plan, {
    'B-02': /conflit avec B-01/, 'B-05': /conflit avec B-01/,
    'B-07': /conflit avec B-06/, 'B-12': /conflit avec B-11/,
  });
  assert.deepEqual(plan.lot.others.map((row) => row.id), ['B-04', 'B-09', 'B-10']);
  const ready = plan.render('pretes')['#view'].innerHTML;
  for (const { id, reason } of plan.lot.others) {
    assert.ok(reason.includes(id === 'B-04' ? 'B-03' : 'B-08'));
    assert.ok(plan.cli.includes(reason));
    assert.ok(ready.includes(reason));
  }
});

test('a review with an unknown scope prevents unsafe parallel recommendations', (t) => {
  const plan = fixture(t, { 'C-01': { status: 'review', touches: '[]' }, 'C-02': {} });
  assertSelection(plan, []);
  assertExclusions(plan, { 'C-01': /périmètre inconnu/, 'C-02': /périmètre inconnu du travail en cours \(C-01\)/ });
});

test('reserves the schema during a migration and still prioritizes distinct lanes within the limit', (t) => {
  const plan = fixture(t, {
    'C-01': { status: 'review', touches: '[backend/prisma/migrations/run/migration.sql]' },
    'C-02': { touches: '[backend/prisma/schema.prisma]' },
    'C-03': {}, 'C-04': {}, 'C-05': {}, 'C-06': {}, 'C-07': { lane: 'backend' },
  });
  assertExclusions(plan, { 'C-02': /conflit avec C-01/ });
  assertSelection(plan, ['C-03', 'C-07', 'C-04', 'C-05']);
  assert.deepEqual(plan.lot.others, [{ id: 'C-06', reason: 'lot limité à 4 tâches' }]);
});

const literals = ['backend/package.json', 'backend/prisma/migrations/2026/migration.sql'];
const globs = ['backend/package-lock*.json', 'backend/prisma/schema.*'];
for (const [review, [manifest, schema]] of [[literals, globs], [globs, literals]]) {
  test(`serializes glob and literal paths while reviewing ${review.join(', ')}`, (t) => {
    const plan = fixture(t, {
      'D-01': { status: 'review', touches: `[${review.join(', ')}]` },
      'D-02': { touches: `[${manifest}]` },
      'D-03': { touches: `[${schema}]` },
      'D-04': { touches: '[frontend/package-lock*.json]' },
      'D-05': { touches: '[frontend/package.json]' },
      'D-06': { touches: '[backend/prisma/migra*/next/migration.sql]' },
    });
    assertSelection(plan, ['D-04']);
    assertExclusions(plan, {
      'D-02': /conflit avec D-01/, 'D-03': /conflit avec D-01/, 'D-06': /conflit avec D-01/,
    });
    assert.deepEqual(plan.lot.others, [{ id: 'D-05', reason: 'conflit avec D-04 (frontend/package.json)' }]);
  });
}

test('excludes placeholders even when a usable path is also listed', (t) => {
  const plan = fixture(t, {
    'E-01': { touches: '[TODO]' },
    'E-02': { touches: '[N/A]' },
    'E-03': { touches: '[(à définir)]' },
    'E-04': { touches: '[docs/new.md, TBD]' },
    'E-05': { touches: '[docs/TODO.md]' },
  });
  assertSelection(plan, ['E-05']);
  assertExclusions(plan, {
    'E-01': /périmètre inconnu/, 'E-02': /périmètre inconnu/,
    'E-03': /périmètre inconnu/, 'E-04': /périmètre inconnu/,
  });
});

test('a detected branch reserves files without hiding a human decision or an abandoned prerequisite', (t) => {
  const plan = fixture(t, {
    'F-01': { status: 'dropped' },
    'F-02': { owner: 'mixed', depends_on: '[F-01]', touches: '[docs/shared/]' },
    'F-03': { touches: '[docs/shared/file.md]' },
    'F-04': {},
  }, ['refs/heads/docs/F-02-leftover']);
  assertSelection(plan, ['F-04']);
  assert.deepEqual(plan.lot.active, ['F-02']);
  assertExclusions(plan, {
    'F-02': /responsabilité mixte, prérequis abandonnés \(F-01\)/,
    'F-03': /conflit avec F-02/,
  });
  assert.match(plan.render('tache/F-02')['#drawer'].innerHTML, /Requalifier/);
});
