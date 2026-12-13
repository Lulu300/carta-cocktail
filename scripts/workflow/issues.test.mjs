import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseFrontmatter } from '../../docs/plan/build.mjs';
import { root } from './changes.mjs';
import { exportCards, simulate } from './issues.mjs';

const directory = join(root, 'docs/plan/github');
const read = (file) => JSON.parse(readFileSync(join(directory, file), 'utf8'));
const snapshot = () => read('exemple.json');
const task = (result, id) => result.tasks.find((t) => t.id === id);
const refs = ['#9002', 'D-91', 'https://github.com/Lulu300/carta-cocktail/issues/9002'];

function approve(review, changes) {
  Object.assign(review, changes);
  const { id, status, owner, touches, depends_on } = review;
  review.approved = structuredClone({ revision: 1, id, status, owner, touches, depends_on });
}

function close(input, i, status = 'done') {
  input.pages.flatMap((p) => p.issues)[i].state = 'closed';
  approve(input.triage[i], { status });
  for (const criterion of input.triage[i].criteria) criterion.done = status === 'done';
}

test('the offline forms collect public facts and leave triage to maintainers', () => {
  for (const [file, ids] of [
    ['01-bug.yml', ['version', 'steps', 'expected', 'actual']],
    ['02-enhancement.yml', ['audience', 'need', 'outcome', 'alternatives']],
  ]) {
    const { name, description, body } = read(file);
    assert.ok(name && description);
    assert.equal(body[0].type, 'markdown');
    assert.match(body[0].attributes.value, /private/);
    const fields = body.slice(1);
    assert.deepEqual(
      fields.map((f) => f.id),
      ids,
    );
    for (const field of fields) {
      assert.ok(field.attributes.label);
      if (field.id !== 'alternatives') assert.equal(field.validations.required, true);
    }
  }
});

test('the CLI needs no token, network, child process or filesystem write permission', () => {
  const run = (...args) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--permission',
          '--allow-fs-read=.',
          'scripts/workflow/issues.mjs',
          'docs/plan/github/exemple.json',
          ...args,
        ],
        { cwd: root, env: {}, encoding: 'utf8' },
      ),
    );
  const result = run();
  assert.deepEqual(result.lot.picked, ['D-90', 'D-91']);
  assert.match(result.lot.others[0].reason, /conflit avec D-90/);
  assert.match(task(result, 'D-94').exclusion.reason, /décision/);
  assert.ok(task(result, 'D-90').decisions[0].endsWith('#décisions-validées'));
  assert.equal(run('--export').length, 5);
});

// Load the restored files with the real Markdown reader, independent of local plan and branches.
function reader(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'carta.'));
  t.after(() => rmSync(cwd, { recursive: true }));
  const dir = join(cwd, 'docs/plan');
  mkdirSync(join(dir, 'tasks'), { recursive: true });
  copyFileSync(join(root, 'docs/plan/build.mjs'), join(dir, 'build.mjs'));
  return (cards) => {
    for (const { id, markdown } of cards)
      writeFileSync(join(dir, 'tasks', `${id}-test.md`), markdown);
    return JSON.parse(
      execFileSync(process.execPath, ['docs/plan/build.mjs', '--json', '--max', '2'], {
        cwd,
        encoding: 'utf8',
      }),
    );
  };
}

test('equivalent Markdown and issue snapshots select the same successive lots', (t) => {
  const input = snapshot();
  const readPlan = reader(t);
  for (const expected of [['D-90', 'D-91'], ['D-92', 'D-93'], []]) {
    const result = simulate(input);
    const plan = readPlan(exportCards(result));
    assert.deepEqual(result.lot.picked, expected);
    assert.deepEqual(plan.lot.picked, result.lot.picked);
    assert.deepEqual(plan.lot.others, result.lot.others);
    assert.deepEqual(plan.lot.excluded, result.lot.excluded);
    for (const id of expected)
      close(
        input,
        input.triage.findIndex((t) => t.id === id),
      );
  }
});

test('public fields cannot qualify or override a task and malformed triage cannot unlock dependents', () => {
  const input = snapshot();
  const [untrusted] = input.triage.splice(1, 1);
  Object.assign(input.pages[0].issues[1], untrusted, {
    body: '$(touch marker)',
    triage: untrusted,
  });
  const result = simulate(input);
  assert.match(task(result, '#9002').exclusion.reason, /non qualifié/);
  assert.match(task(result, 'D-93').exclusion.reason, /dépendance inconnue/);
  assert.doesNotMatch(JSON.stringify(result), /marker/);
  assert.throws(() => exportCards(result), /Requalifier/);
  for (const changes of [
    { owner: 'human' },
    { owner: 'mixed' },
    { owner: null },
    { lane: 'constructor' },
    { approved: null },
    { criteria: [] },
    { criteria: [{ text: 'a\n## Journal', done: false }] },
    { title: '' },
    { effort: 'XXL' },
    { depends_on: ['D-91'] },
    { touches: ['docs/'] },
    { hold: 'Wait' },
  ]) {
    const data = snapshot();
    Object.assign(data.triage[0], changes);
    assert.ok(task(simulate(data), 'D-90').exclusion, JSON.stringify(changes));
  }
});

test('switching a human task to an agent or moving paths requires a new qualification', () => {
  const input = snapshot();
  const review = input.triage[0];
  approve(review, { owner: 'human' });
  assert.match(task(simulate(input), 'D-90').exclusion.reason, /action humaine/);
  review.owner = 'agent';
  assert.match(task(simulate(input), 'D-90').exclusion.reason, /périmée/);
  approve(review, {});
  assert.equal(task(simulate(input), 'D-90').ready, true);
  review.touches.push('scripts/new/');
  assert.match(task(simulate(input), 'D-90').exclusion.reason, /périmée/);
  approve(review, { status: 'review' });
  review.status = 'todo';
  assert.throws(() => simulate(input), /périmée/);
});

test('approved fields still require valid scope, a known prerequisite and a completed review', () => {
  const input = snapshot();
  for (const path of [
    '../other',
    'docs/../../outside',
    '/tmp/log',
    'C:\\file',
    '.git/config',
    'N/A',
    'x\ny',
    null,
  ]) {
    approve(input.triage[0], { touches: [path] });
    assert.match(task(simulate(input), 'D-90').exclusion.reason, /périmètre invalide/);
  }
  approve(input.triage[0], { touches: ['docs/'], depends_on: ['#9999'] });
  assert.match(task(simulate(input), 'D-90').exclusion.reason, /dépendance inconnue/);
  approve(input.triage[0], {
    depends_on: [],
    status: 'blocked',
    hold: 'Veille en attente de compatibilité',
  });
  assert.match(task(simulate(input), 'D-90').exclusion.reason, /Veille/);
  close(input, 1, 'dropped');
  assert.match(task(simulate(input), 'D-93').exclusion.reason, /abandonnés/);
});

test('a reopening, stale revision, or contradictory close prevents dependent work', () => {
  const input = snapshot();
  close(input, 1);
  assert.equal(task(simulate(input), 'D-93').ready, true);
  input.triage[1].criteria[0].done = false;
  assert.equal(task(simulate(input), 'D-93').ready, false);
  const issue = input.pages[0].issues[1];
  issue.state = 'reopened';
  assert.match(task(simulate(input), 'D-91').exclusion.reason, /réouverture/);
  assert.equal(task(simulate(input), 'D-93').ready, false);
  issue.state = 'open';
  assert.match(task(simulate(input), 'D-91').exclusion.reason, /contradictoires/);
  issue.revision++;
  approve(input.triage[1], { status: 'todo' });
  assert.match(task(simulate(input), 'D-91').exclusion.reason, /périmée/);
  input.triage[1].approved.revision = issue.revision;
  assert.equal(task(simulate(input), 'D-91').ready, true);
});

test('page replays coalesce, but contradictory records, partial pages and cycles stop selection', () => {
  const input = snapshot();
  const [first, second] = input.pages;
  second.issues.push(structuredClone(first.issues[0]));
  input.triage.push(structuredClone(input.triage[0]));
  assert.deepEqual(simulate(input).lot, simulate(snapshot()).lot);
  second.issues.at(-1).state = 'closed';
  assert.throws(() => simulate(input), /contradictoire/);
  for (const mutate of [
    (s) => s.pages.pop(),
    (s) => s.pages[1].page++,
    (s) => (s.pages[1].openPRs = null),
    (s) => (s.repo = 'other/repo'),
    (s) => (s.triage[0].id = 'D-91'),
    (s) => approve(s.triage[1], { depends_on: ['D-93'] }),
    (s) => (s.pages[1].openPRs[0].refs = ['#9002', 'D-93']),
    (s) => (s.pages[1].openPRs[0].touches = ['../outside']),
  ]) {
    const data = snapshot();
    mutate(data);
    assert.throws(() => simulate(data));
  }
});

test('aliases coalesce across pages and linked PRs reserve declared and actual files once', () => {
  const input = snapshot();
  approve(input.triage[3], { depends_on: refs });
  const pr = input.pages[1].openPRs[0];
  Object.assign(pr, { refs, touches: ['scripts/smoke/README.md'] });
  const result = simulate(input);
  assert.deepEqual(task(result, 'D-93').depends_on, ['D-91']);
  assert.deepEqual(result.lot.active, ['D-91']);
  assert.match(task(result, 'D-90').exclusion.reason, /conflit avec D-91/);
  const restored = parseFrontmatter(exportCards(result)[1].markdown).data;
  assert.equal(restored.pr, '9006');
  assert.equal(restored.status, 'review');
  assert.deepEqual(restored.touches, input.triage[1].touches);
  input.pages[0].openPRs.push({ ...pr, number: 9007 });
  assert.throws(() => simulate(input), /réservation/);
});

test('unrelated open PRs block package changes and overlapping migrations serialize', () => {
  const input = snapshot();
  approve(input.triage[0], { touches: ['backend/package-lock.json'] });
  approve(input.triage[1], { touches: ['backend/prisma/migrations/a/migration.sql'] });
  approve(input.triage[2], { touches: ['backend/prisma/migrations/b/migration.sql'] });
  const result = simulate(input);
  assert.deepEqual(result.lot.picked, ['D-91']);
  assert.match(task(result, 'D-90').exclusion.reason, /PR #9006/);
  assert.match(result.lot.others[0].reason, /D-91/);
});

function localPlan(cards) {
  return {
    errors: [],
    tasks: cards.map(({ markdown }) => {
      const { body, data } = parseFrontmatter(markdown);
      return { ...data, body };
    }),
  };
}

test('expired triage cannot release a branch claimed by the current or approved ID', () => {
  const input = snapshot();
  const plan = { errors: [], tasks: [], branches: ['docs/D-90-reservation'] };
  assert.deepEqual(simulate(input, plan).lot.picked, ['D-91']);
  const review = input.triage[0];
  review.owner = 'mixed';
  assert.throws(() => simulate(input, plan), /périmée/);
  review.owner = 'agent';
  review.id = 'D-96';
  assert.throws(() => simulate(input, plan), /périmée/);
  plan.branches = ['origin/docs/d-96-new'];
  assert.throws(() => simulate(input, plan), /périmée/);
  plan.branches = ['docs/D-960-unrelated'];
  assert.match(task(simulate(input, plan), 'D-96').exclusion.reason, /périmée/);
});

test('open PRs must agree with local card claims, including historical PR syntax', () => {
  const input = snapshot();
  const plan = localPlan(exportCards(simulate(input)));
  const pr = input.pages[1].openPRs[0];
  const card = task(plan, 'D-90');
  for (const claim of [
    '9006',
    '#9006',
    'https://github.com/Lulu300/carta-cocktail/pull/9006',
    '#123, #9006',
  ]) {
    card.pr = claim;
    pr.refs = [];
    assert.throws(() => simulate(input, plan), /PR #9006/);
    pr.refs = ['D-91'];
    assert.throws(() => simulate(input, plan), /PR #9006/);
    pr.refs = ['#9001', 'D-90'];
    const result = simulate(input, plan);
    assert.deepEqual(result.lot.active, ['D-90']);
    assert.deepEqual(result.lot.picked, ['D-91']);
    assert.equal(task(result, 'D-90').pr, claim);
  }
  task(plan, 'D-91').pr = '9006';
  assert.throws(() => simulate(input, plan), /PR #9006/);
  task(plan, 'D-91').pr = '';
  card.pr = '9007';
  assert.throws(() => simulate(input, plan), /PR #9006/);
});

test('decision links must stay inside the repository after URL normalization', () => {
  const input = snapshot();
  for (const path of [
    '../../elsewhere/repo',
    '%2e%2e/%2E%2E/elsewhere/repo',
    '../carta-cocktail-fork/issues/12',
  ]) {
    input.triage[0].decisions = [`https://github.com/Lulu300/carta-cocktail/${path}`];
    const result = simulate(input);
    assert.match(task(result, 'D-90').exclusion.reason, /liens de décision/);
    assert.deepEqual(task(result, 'D-90').decisions, []);
    assert.throws(() => exportCards(result), /Requalifier/);
  }
});

test('export preserves checks, links, blockers and canonical dependencies through the local plan', () => {
  const input = snapshot();
  input.triage[4].criteria.push({
    text: 'Vérification "locale" avec virgule, testée.',
    done: true,
  });
  const cards = exportCards(simulate(input));
  const plan = localPlan(cards);
  const merged = simulate(input, plan);
  assert.deepEqual(merged.lot.picked, ['D-90', 'D-91']);
  assert.equal(merged.tasks.filter((t) => t.id === 'D-94').length, 1);
  const { data, body } = parseFrontmatter(exportCards(merged)[4].markdown);
  assert.equal(data.owner, 'mixed');
  assert.equal(data.status, 'blocked');
  assert.deepEqual(data.depends_on, ['D-91']);
  assert.ok(body.includes(input.triage[4].hold));
  assert.ok(body.includes(input.triage[4].decisions[0]));
  assert.ok(body.includes('- [ ] Le propriétaire'));
  assert.ok(body.includes('- [x] Vérification "locale" avec virgule, testée.'));
  assert.deepEqual(exportCards(merged), cards);
  plan.branches = ['docs/D-90-reserved'];
  assert.equal(task(simulate(input, plan), 'D-90').ready, false);
  const issueOnly = simulate(input, { ...plan, tasks: [] });
  assert.match(task(issueOnly, 'D-92').exclusion.reason, /conflit avec D-90/);
  plan.tasks[0].owner = 'human';
  assert.throws(() => simulate(input, plan), /divergence/);
});
