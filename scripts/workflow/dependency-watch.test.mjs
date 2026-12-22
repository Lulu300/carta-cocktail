import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runWatch, watch } from './dependency-watch.mjs';
import { selectHistory } from './watch-history.mjs';

const adapter = '@prisma/adapter-better-sqlite3';
const config = '@prisma/config';
const sqlite = 'better-sqlite3';

function fixture() {
  const index = {};
  const add = (name, version, dependencies = {}) => {
    const data = (index[name] ??= { name, versions: {} });
    data['dist-tags'] = { latest: version };
    // Every Prisma release declares mysql2 unless a test removes it.
    const defaults = name === 'prisma' ? { mysql2: '3.24.4' } : {};
    data.versions[version] = { name, version, dependencies: { ...defaults, ...dependencies } };
    return data.versions[version];
  };
  add('archiver', '8.0.0', { 'readdir-glob': '^3.0.0' });
  add('readdir-glob', '3.0.0', { minimatch: '^10.2.2' });
  add('readdir-glob', '4.0.0', { minimatch: '^11.0.1' });
  add('minimatch', '11.0.8');
  add('workbox-build', '7.4.1', { glob: '^11.0.1' });
  add('glob', '14.0.6');
  add('prisma', '7.10.1', { [config]: '7.10.1' });
  add(config, '7.10.1', { effect: '3.20.0' });
  add('effect', '3.22.5');
  add('mysql2', '3.24.4');
  add('mysql2', '3.27.0');
  add('@prisma/client', '7.10.1');
  add(adapter, '7.10.1', { [sqlite]: '^12.6.0' });
  add(sqlite, '13.2.0');
  add('typescript', '7.0.2');
  add('typescript-eslint', '8.75.0').peerDependencies = { typescript: '>=4.8.4 <6.1.0' };

  const reads = [];
  const request = async (url) => {
    const path = decodeURIComponent(new URL(url).pathname.slice(1));
    reads.push(path);
    const value = path.startsWith('typescript/')
      ? index.typescript.versions[path.split('/')[1]]
      : index[path];
    if (value === undefined) throw new Error('Offline');
    return value instanceof Response ? value : Response.json(value);
  };
  const run = (previous) => watch(previous, request);
  return { add, index, reads, request, run };
}

test('the first observation compares with the blocked plan and ignores unstable latest tags', async () => {
  const { add, run, reads } = fixture();
  for (const pkg of ['prisma', '@prisma/client', adapter])
    add(pkg, '8.0.0-rc.43', { [config]: '8.0.0', [sqlite]: '13.x' });
  add(config, '8.0.0', { effect: '^3.22.1' });
  add('typescript', '7.1.0-beta').exports = { './sync': './sync.js' };
  add('typescript-eslint', '9.0.0-beta').peerDependencies = { typescript: '^7' };
  add('archiver', '9.0.0-beta', { 'readdir-glob': '4' });
  add('workbox-build', '7.4.2-rc.1', { glob: '^14.0.4' });
  const { messages, state } = await run();
  assert.deepEqual(messages, []);
  assert.deepEqual(state, {
    minimatch: false,
    glob: false,
    effect: false,
    mysql2: false,
    prisma: false,
    typescript: false,
  });
  assert.equal(reads.filter((name) => name === 'prisma').length, 1);
});

test('B-22 follows both archiver routes and reports only a change in compatibility', async () => {
  const { add, run, index } = fixture();
  add('readdir-glob', '3.1.0', { minimatch: '^11.0.1' });
  const first = await run();
  assert.equal(first.messages.length, 1);
  assert.match(first.messages[0], /B-22.*archiver@8.0.0.*readdir-glob@3.1.0.*minimatch@11.0.8.*backup/);
  assert.deepEqual(await run(first.state), { state: first.state, messages: [] });
  delete index['readdir-glob'].versions['3.1.0'];
  add('archiver', '8.1.0', { 'readdir-glob': '^3 || ^4' });
  const next = await run(first.state);
  assert.deepEqual(next.messages, []);
  assert.match(next.state.minimatch, /readdir-glob@4.0.0/);
  delete index.archiver.versions['8.1.0'];
  const lost = await run(next.state);
  assert.match(lost.messages[0], /B-22.*No longer confirmed.*archiver@8.1.0/);
  assert.equal(lost.state.minimatch, false);
});

test('B-22 checks independent floors and requires published, reachable stable dependencies', async () => {
  const { add, run } = fixture();
  add('readdir-glob', '3.0.1', { minimatch: '>=11.0.0' });
  add('workbox-build', '7.5.0', { glob: '^14.0.3 || ^15' });
  add('workbox-build', '7.5.1', { glob: '>=14.0.7' });
  add('glob', '14.0.8-rc.1');
  add(config, '7.10.2', { effect: '^3.22.1' });
  const first = await run();
  assert.deepEqual(first.messages, []);
  add('prisma', '7.10.2', { [config]: '7.10.2' });
  add('workbox-build', '7.5.2', { glob: '~14.0.4' });
  const next = await run(first.state);
  assert.equal(next.messages.length, 2);
  assert.match(next.messages[0], /B-22.*workbox-build@7.5.2.*glob@14.0.6.*precache/);
  assert.match(next.messages[1], /B-22 \(B-24\).*prisma@7.10.2.*config@7.10.2.*effect@3.22.5/);
  assert.equal(next.state.prisma, false);
});

test('D-47 requires the same stable Prisma 8 release and an accepted stable SQLite release', async () => {
  const { add, run } = fixture();
  add('prisma', '8.0.0', { [config]: '7.10.1' });
  add('@prisma/client', '8.0.0');
  add(adapter, '8.0.1', { [sqlite]: '^13.3.0' });
  assert.deepEqual((await run()).messages, []);
  add(adapter, '8.0.0', { [sqlite]: '^12.6' });
  add('prisma', '8.0.1', { [config]: '7.10.1' });
  add('@prisma/client', '8.0.1');
  add(sqlite, '13.3.0-rc.1');
  assert.deepEqual((await run()).messages, []);
  add(sqlite, '13.3.0');
  add('prisma', '8.0.2', { [config]: '7.10.1' });
  const { messages } = await run();
  assert.equal(messages.length, 1);
  assert.match(messages[0], /D-47.*8.0.1.*better-sqlite3@13.3.0.*human approval/);
});

test('F-07 requires an accepted compiler with a public API, even when newer releases exist', async () => {
  const { add, run, reads } = fixture();
  add('typescript', '7.1.0-rc.1').exports = { './sync': './sync.js' };
  const compiler = add('typescript', '7.1.0');
  compiler.exports = { './unstable/sync': './sync.js' };
  add('typescript-eslint', '8.76.0').peerDependencies = { typescript: '^6 || ~7.0.0' };
  assert.deepEqual((await run()).messages, []);
  assert.ok(!reads.some((path) => path.startsWith('typescript/')));
  add('typescript-eslint', '8.77.0').peerDependencies = { typescript: '^6 || >=7.1 <7.2' };
  assert.deepEqual((await run()).messages, []);
  compiler.exports = { './sync': './sync.js' };
  add('typescript', '7.2.0');
  const { messages } = await run();
  assert.equal(messages.length, 1);
  assert.match(messages[0], /F-07.*typescript@7.1.0.*typescript-eslint@8.77.0.*typed linting/);
});

test('errors preserve the last valid result per condition without masking unrelated changes', async () => {
  const { add, run, index } = fixture();
  add('workbox-build', '7.5.0', { glob: '^14.0.4' });
  const first = await run();
  const saved = index.glob;
  index.glob = new Response('', { status: 503 });
  add('archiver', '8.0.1', { 'readdir-glob': '4' });
  const partial = await run(first.state);
  assert.equal(partial.messages.length, 2);
  assert.match(partial.messages[0], /B-22.*Candidate found/);
  assert.match(partial.messages[1], /glob.*Verification unavailable.*Retry/);
  assert.equal(partial.state.glob, first.state.glob);
  index.glob = saved;
  assert.deepEqual((await run(partial.state)).messages, []);
});

test('network errors, malformed metadata and invalid ranges never confirm a candidate', async () => {
  const { add, run, index } = fixture();
  delete index.prisma;
  index.archiver = { versions: {} };
  index.typescript = new Response('bad json');
  add('workbox-build', '9.0.0', { glob: 'latest' });
  const { messages, state } = await run();
  assert.equal(messages.length, 6);
  for (const message of messages) assert.match(message, /Verification unavailable/);
  assert.ok(Object.values(state).every((value) => value === false));
});

test('successive invocations reuse a saved result and never replace damaged history', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'carta.'));
  t.after(() => rmSync(directory, { recursive: true }));
  const path = join(directory, 'dependency-watch.json');
  const { add, request } = fixture();
  assert.deepEqual(await runWatch(directory, request), []);
  add('workbox-build', '7.5.0', { glob: '^14.0.4' });
  assert.match((await runWatch(directory, request))[0], /B-22.*glob@14.0.6/);
  assert.deepEqual(await runWatch(directory, request), []);
  writeFileSync(path, '{}');
  await assert.rejects(runWatch(directory, request), /Invalid watch history/);
  assert.equal(readFileSync(path, 'utf8'), '{}');
});

test('incomplete newer releases cannot hide an older compatible chain', async () => {
  const { add, run } = fixture();
  add('archiver', '9.0.0');
  add('archiver', '9.1.0').name = 'wrong-package';
  add('readdir-glob', '3.2.0');
  add('readdir-glob', '3.1.0', { minimatch: '^11.0.1' });
  add('workbox-build', '9.0.0', { glob: 'latest' });
  add('workbox-build', '7.5.0', { glob: '^14.0.4' });
  add('prisma', '8.0.0');
  add('prisma', '7.10.2', { [config]: '7.10.2' });
  add(config, '7.10.2', { effect: '^3.22.1' });
  add('typescript', '7.2.0');
  add('typescript', '7.1.1').exports = { './sync': './sync.js' };
  add('typescript-eslint', '9.0.0');
  add('typescript-eslint', '8.76.0').peerDependencies = { typescript: '^7' };

  const { messages, state } = await run();
  assert.equal(messages.length, 4);
  for (const message of messages) assert.match(message, /Candidate found/);
  assert.match(state.minimatch, /readdir-glob@3.1.0/);
  assert.match(state.glob, /workbox-build@7.5.0/);
  assert.match(state.effect, /prisma@7.10.2.*config@7.10.2.*effect@3.22.5/);
  assert.match(state.typescript, /typescript@7.1.1.*typescript-eslint@8.76.0/);
});

test('D-47 follows the adapter range, including a stable SQLite 12 and a newer unknown range', async () => {
  const { add, run } = fixture();
  for (const version of ['8.0.0', '8.1.0']) {
    add('prisma', version, { [config]: '7.10.1' });
    add('@prisma/client', version);
  }
  add(adapter, '8.0.0', { [sqlite]: '^12.6.0' });
  add(sqlite, '12.11.1');
  const first = await run();
  assert.match(first.messages[0], /D-47.*8.0.0.*better-sqlite3@12.11.1.*human approval/);
  add(adapter, '8.1.0');
  assert.deepEqual((await run(first.state)).messages, []);
  add(adapter, '8.0.0', { [sqlite]: '^14' });
  const uncertain = await run(first.state);
  assert.match(uncertain.messages[0], /D-47.*Verification unavailable/);
  assert.equal(uncertain.state.prisma, first.state.prisma);
});

test('B-28 reports once when a stable Prisma accepts a fixed mysql2', async () => {
  const { add, run } = fixture();
  add('prisma', '7.11.0', { [config]: '7.10.1', mysql2: '^3.25.0' });
  const first = await run();
  assert.equal(first.messages.length, 1);
  assert.match(
    first.messages[0],
    /^B-28 · mysql2 — Candidate found — prisma@7\.11\.0 → mysql2@3\.27\.0\..*tree and audits.*CLI and migrations.*prisma:mysql2.*Dockerfile/,
  );
  assert.deepEqual(await run(first.state), { state: first.state, messages: [] });
  add('prisma', '7.12.0', { [config]: '7.10.1', mysql2: '3.27.0' });
  assert.deepEqual((await run(first.state)).messages, []);
});

test('B-28 reports a stable Prisma that no longer depends on mysql2, wherever it was listed', async () => {
  const { add, run } = fixture();
  const release = add('prisma', '7.11.0');
  release.dependencies = { [config]: '7.10.1' };
  for (const field of ['optionalDependencies', 'peerDependencies']) {
    release[field] = { mysql2: '^3.24.0' };
    assert.deepEqual((await run()).messages, []);
    delete release[field];
  }
  const first = await run();
  assert.equal(first.messages.length, 1);
  assert.match(first.messages[0], /B-28.*prisma@7\.11\.0 no longer depends on mysql2\..*Dockerfile/);
  assert.deepEqual(await run(first.state), { state: first.state, messages: [] });
});

test('B-28 reads the optional mysql2 range ahead of the regular one', async () => {
  for (const [optional, regular, reported] of [
    ['^3.25.0', '^3.24.0', true],
    ['^3.24.0', '^3.25.0', false],
  ]) {
    const { add, run } = fixture();
    add('prisma', '7.11.0', { [config]: '7.10.1', mysql2: regular }).optionalDependencies = {
      mysql2: optional,
    };
    const { state } = await run();
    assert.equal(Boolean(state.mysql2), reported, `optional ${optional}, regular ${regular}`);
  }
});

test('B-28 ignores prereleases, older releases and lower bounds under 3.25.0', async () => {
  const { add, run, index } = fixture();
  add('prisma', '7.10.0').dependencies = {};
  add('prisma', '8.0.0-rc.45').dependencies = {};
  add('prisma', '7.11.0-dev.1', { [config]: '7.10.1', mysql2: '^3.25.0' });
  add('prisma', '7.11.0', { [config]: '7.10.1', mysql2: '>=3.24.9' });
  add('prisma', '7.11.1', { [config]: '7.10.1', mysql2: '^3.25.0-beta.1' });
  add('prisma', '7.11.2', { [config]: '7.10.1', mysql2: '*' });
  assert.deepEqual((await run()).messages, []);
  // Only a prerelease answers the range: nothing to move to yet.
  delete index.mysql2.versions['3.27.0'];
  add('mysql2', '3.26.0-canary.1');
  add('prisma', '7.12.0', { [config]: '7.10.1', mysql2: '^3.25.0' });
  assert.deepEqual(await run(), {
    state: {
      minimatch: false,
      glob: false,
      effect: false,
      mysql2: false,
      prisma: false,
      typescript: false,
    },
    messages: [],
  });
});

test('B-28 never takes an outage or incomplete metadata for a removal', async () => {
  const { add, run, index } = fixture();
  add('prisma', '7.11.0', { [config]: '7.10.1', mysql2: '^3.25.0' });
  const { state } = await run();
  delete index.prisma.versions['7.11.0'];
  const broken = [
    (pkg) => delete pkg.dependencies,
    (pkg) => (pkg.dependencies = null),
    (pkg) => (pkg.dependencies = []),
    (pkg) => (pkg.dependencies = { mysql2: null }),
    (pkg) => (pkg.dependencies = { mysql2: 'latest' }),
    (pkg) => ((pkg.dependencies = {}), (pkg.peerDependencies = 'mysql2')),
    (pkg) => (pkg.name = 'wrong-package'),
  ];
  for (const damage of broken) {
    damage(add('prisma', '7.11.0'));
    for (const previous of [{}, state]) {
      const result = await run(previous);
      const message = result.messages.find((text) => text.startsWith('B-28'));
      assert.match(message, /Verification unavailable.*Retry/);
      assert.equal(result.state.mysql2, previous.mysql2 ?? false);
    }
  }
  // The same holds when either registry entry cannot be read.
  add('prisma', '7.11.0', { [config]: '7.10.1', mysql2: '^3.25.0' });
  for (const name of ['prisma', 'mysql2']) {
    const saved = index[name];
    index[name] = new Response('', { status: 503 });
    const result = await run(state);
    assert.ok(result.messages.some((text) => /B-28.*Verification unavailable/.test(text)));
    assert.equal(result.state.mysql2, state.mysql2);
    index[name] = saved;
  }
});

test('a history written before the mysql2 condition is resumed, then kept complete', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'carta.'));
  t.after(() => rmSync(directory, { recursive: true }));
  const path = join(directory, 'dependency-watch.json');
  const { add, request } = fixture();
  const old = { minimatch: false, glob: 'kept', effect: false, prisma: false, typescript: false };
  add('workbox-build', '7.5.0', { glob: '^14.0.4' });
  add('prisma', '7.11.0', { [config]: '7.10.1', mysql2: '^3.25.0' });
  writeFileSync(path, JSON.stringify(old));
  const messages = await runWatch(directory, request);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /B-28.*prisma@7\.11\.0/);
  assert.match(JSON.parse(readFileSync(path, 'utf8')).mysql2, /mysql2@3\.27\.0/);
  assert.deepEqual(await runWatch(directory, request), []);
  const damaged = JSON.stringify({ ...old, mysql2: null });
  writeFileSync(path, damaged);
  await assert.rejects(runWatch(directory, request), /Invalid watch history/);
  assert.equal(readFileSync(path, 'utf8'), damaged);
});

const scheduled = {
  headBranch: 'main',
  event: 'schedule',
  databaseId: 10,
  attempt: 1,
  conclusion: 'success',
  updatedAt: '2026-12-01T10:00:00Z',
};

test('a rerun restores its own last successful attempt even when the previous retry failed', () => {
  const current = {
    ...scheduled,
    event: 'workflow_dispatch',
    databaseId: 11,
    attempt: 3,
    conclusion: null,
    updatedAt: '2026-12-12T10:00:00Z',
  };
  const runs = [
    { ...current, databaseId: 12, headBranch: 'develop' },
    { ...current, databaseId: 13, event: 'pull_request' },
    scheduled,
    current,
  ];
  const responses = {
    '11/attempts/2': { conclusion: 'failure', updated_at: '2026-12-11T10:00:00Z' },
    '11/attempts/1': { conclusion: 'success', updated_at: '2026-12-10T10:00:00Z' },
    '11/artifacts?name=dependency-watch-1': {
      artifacts: [{ name: 'dependency-watch-1', expired: false }],
    },
  };
  const result = selectHistory(runs, 'main', (path) => responses[path]);
  assert.deepEqual(result, { id: 11, name: 'dependency-watch-1', missing: false });
});

test('missing or expired attempts fall back in completion order and signal lost history', () => {
  const retry = {
    ...scheduled,
    databaseId: 9,
    attempt: 2,
    updatedAt: '2026-12-11T10:00:00Z',
  };
  const runs = [scheduled, retry];
  const responses = {
    '9/attempts/1': { conclusion: 'success', updated_at: '2026-11-25T10:00:00Z' },
    '9/artifacts?name=dependency-watch-2': {
      artifacts: [{ name: 'dependency-watch-2', expired: true }],
    },
    '10/artifacts?name=dependency-watch-1': {
      artifacts: [{ name: 'dependency-watch-1', expired: false }],
    },
    '9/artifacts?name=dependency-watch-1': { artifacts: [] },
  };
  const api = (path) => responses[path];
  assert.deepEqual(selectHistory(runs, 'main', api), {
    id: 10, name: 'dependency-watch-1', missing: true,
  });
  responses['10/artifacts?name=dependency-watch-1'].artifacts = [];
  assert.deepEqual(selectHistory(runs, 'main', api), { missing: true });
  assert.deepEqual(selectHistory([], 'main', api), { missing: false });
  const offline = () => {
    throw new Error('HTTP error');
  };
  assert.throws(() => selectHistory(runs, 'main', offline), /HTTP error/);
});
