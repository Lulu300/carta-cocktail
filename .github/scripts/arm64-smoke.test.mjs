import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempDisposableSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { smoke } from '../../scripts/smoke/arm64.mjs';
import { skipWithout } from './repository-fixture.mjs';

const api = 'carta-cocktail-backend';
const web = 'carta-cocktail-frontend';
const hash = (c) => 'sha256:' + c.repeat(64);
const input = {
  VERSION: '1.24.0',
  REVISION: 'a'.repeat(40),
  BACKEND: hash('b'),
  FRONTEND: hash('f'),
  arch: 'arm64',
  machine: 'aarch64',
  RUNNER_ARCH: 'ARM64',
  pull: true,
};
const backend = 'ghcr.io/lulu300/carta-cocktail/backend@' + input.BACKEND;
const frontend = 'ghcr.io/lulu300/carta-cocktail/frontend@' + input.FRONTEND;

function model(project) {
  return {
    name: project,
    networks: { default: { name: project + '_default' } },
    volumes: { 'db-data': { name: project + '_db-data' }, uploads: { name: project + '_uploads' } },
    services: {
      [api]: {
        image: backend,
        volumes: [
          { type: 'volume', source: 'db-data', target: '/app/data' },
          { type: 'volume', source: 'uploads', target: '/app/uploads' },
        ],
      },
      [web]: {
        image: frontend,
        ports: [{ mode: 'ingress', host_ip: '127.0.0.1', target: 8080, protocol: 'tcp' }],
      },
    },
  };
}

function image(ref) {
  return {
    Os: 'linux',
    Architecture: 'arm64',
    Id: ref === backend ? hash('1') : hash('2'),
    RepoDigests: [ref],
    Config: {
      Labels: {
        'org.opencontainers.image.revision': input.REVISION,
        'org.opencontainers.image.version': input.VERSION,
      },
    },
  };
}

function container({ project, port }, name) {
  const service = name.includes(api) ? api : web;
  const ref = service === api ? backend : frontend;
  const published = { '8080/tcp': [{ HostIp: '127.0.0.1', HostPort: port }] };
  return {
    Id: 'container-' + service,
    Image: image(ref).Id,
    RestartCount: 0,
    Config: { Image: ref, Labels: { 'com.docker.compose.service': service } },
    State: { Status: 'running', Health: { Status: 'healthy' } },
    NetworkSettings: { Ports: service === api ? { '3001/tcp': null } : published },
    Mounts: model(project).services[api].volumes.map(({ source, target }) => ({
      Type: 'volume',
      Name: project + '_' + source,
      Destination: target,
    })),
  };
}

function listing({ project, active, volumes }, kind) {
  const items = {
    volume: volumes ? ['_db-data', '_uploads'] : [],
    network: active ? ['_default'] : [],
    container: active ? ['-' + api + '-1', '-' + web + '-1'] : [],
  };
  return ['other|other', ...items[kind].map((suffix) => project + suffix + '|' + project)].join(
    '\n',
  );
}

function compose(state, args) {
  state.project = args[2];
  switch (args[3]) {
    case 'version':
      return '5.8.1';
    case 'config':
      return model(state.project);
    case 'up':
      state.active = state.volumes = true;
      state.port = String(40000 + state.starts++);
      return '';
    case 'down':
      state.active = false;
      if (args.includes('--volumes')) state.volumes = false;
      return '';
    case 'exec':
      return '\n';
    case 'port':
      return '127.0.0.1:' + state.port;
    default:
      throw new Error('unexpected command');
  }
}

function answer(state, args) {
  if (args[0] === 'context') return 'unix:///test';
  if (args[0] === 'version') return 'linux/arm64 29.10.2';
  if (args[0] === 'pull') return '';
  if (args[0] === 'compose') return compose(state, args);
  if (args[0] === 'exec') return 'aarch64';
  if (args[1] === 'ls') return listing(state, args[0]);
  if (args[0] === 'image') return [image(args.at(-1))];
  if (args[0] === 'container') return [container(state, args.at(-1))];
  throw new Error('unexpected command');
}

function http(state, url, options) {
  const { pathname } = new URL(url);
  if (pathname === '/api/health') return Response.json({ status: 'ok', version: input.VERSION });
  if (pathname === '/api/auth/login') return Response.json({ token: 'private-token' });
  if (pathname === '/api/menus') {
    state.menu = JSON.parse(options.body);
    return Response.json(state.menu, { status: 201 });
  }
  if (pathname === '/api/public/menus/' + state.project) return Response.json(state.menu);
  if (pathname === '/menu/' + state.project)
    return new Response('<script src="/assets/app.js">', {
      headers: { 'Content-Type': 'text/html' },
    });
  throw new Error('unexpected request');
}

async function simulate(t, { change, respond = http, settings } = {}) {
  const controller = new AbortController();
  const state = { calls: [], requests: [], starts: 0, controller };
  async function command(tool, args, { env }) {
    state.calls.push([tool, ...args].join(' '));
    state.env = env;
    state.file = env.COMPOSE_FILE.split(':')[1];
    state.override = readFileSync(state.file, 'utf8');
    const data = answer(state, args);
    const value = change?.(args.join(' '), data, state) ?? data;
    return { stdout: typeof value === 'string' ? value : JSON.stringify(value) };
  }
  function request(url, options) {
    state.requests.push([url, options]);
    return respond(state, url, options);
  }
  function execute(tool, args, options) {
    const task = command(tool, args, options);
    if (args[0] === 'pull') {
      const stdout = new EventEmitter();
      task.child = { stdout };
      queueMicrotask(() =>
        stdout.emit('data', 'Pulling fs layer\nAlready exists\nDownload complete\nleaked'),
      );
    }
    return task;
  }
  const report = await smoke(
    { ...input, signal: controller.signal, ...settings },
    execute,
    request,
  );
  if (report.recovery) {
    assert.equal(report.recovery + '/override.yml', state.file);
    t.after(() => rmSync(report.recovery, { recursive: true }));
  } else if (state.file) assert(!existsSync(state.file));
  assert.doesNotMatch(JSON.stringify(report), /private-token|leaked/);
  if (state.env) {
    assert(!JSON.stringify(report).includes(state.env.ADMIN_PASSWORD));
    assert(!JSON.stringify(report).includes(state.env.JWT_SECRET));
  }
  return { ...state, report };
}

test('two exact native starts, production plus one override, only a loopback frontend', async (t) => {
  const { report, calls, env, override, requests, project } = await simulate(t);
  assert.equal(report.verdict, 'Passed');
  assert.equal(report.cleanup, 'verified');
  assert.deepEqual(
    report.starts.map((s) => s.menu),
    ['created and read', 'read after recreation'],
  );
  assert.deepEqual(
    report.starts.map((s) => s.frontend),
    ['http://127.0.0.1:40000', 'http://127.0.0.1:40001'],
  );
  assert.equal(report.engine, 'linux/arm64 29.10.2');
  assert.equal(report.compose, '5.8.1');
  assert.match(project, /^carta-arm64-[a-f0-9]{24}$/);
  assert.equal(env.COMPOSE_DISABLE_ENV_FILE, '1');
  assert.match(env.COMPOSE_FILE, /\/docker-compose.prod.yml:.*\/override.yml$/);
  assert.deepEqual(Object.keys(env).sort(), [
    'ADMIN_EMAIL',
    'ADMIN_PASSWORD',
    'BUILDX_CONFIG',
    'COMPOSE_DISABLE_ENV_FILE',
    'COMPOSE_FILE',
    'DOCKER_CONFIG',
    'DOCKER_HOST',
    'JWT_SECRET',
    'PATH',
  ]);
  assert.equal(
    override,
    `services:
  ${api}:
    image: ${backend}
  ${web}:
    image: ${frontend}
    ports: !override
      - "127.0.0.1::8080"
`,
  );
  assert.deepEqual(
    calls.filter((c) => c.startsWith('docker pull')),
    [backend, frontend].map((ref) => 'docker pull --platform linux/arm64 ' + ref),
  );
  assert.doesNotMatch(calls.join('\n'), /latest|--build|prune|--force/);
  const prefix = 'docker compose -p ' + project + ' ';
  assert(calls.filter((c) => c.startsWith('docker compose')).every((c) => c.startsWith(prefix)));
  assert.deepEqual(
    calls.filter((c) => c.startsWith(prefix + 'up')),
    Array(2).fill(prefix + 'up -d --no-build --pull never --wait --wait-timeout 180'),
  );
  assert.equal(calls.filter((c) => c.endsWith('migration-state.js')).length, 2);
  assert.deepEqual(
    calls.filter((c) => c.includes(' down')),
    [prefix + 'down', prefix + 'down --volumes'],
  );
  assert(calls.at(-1).startsWith('docker volume ls'));
  assert(
    requests.every(
      ([url, opts]) => /^http:\/\/127\.0\.0\.1:4000[01]\//.test(url) && opts.redirect === 'error',
    ),
  );
  assert.equal(requests.filter(([, opts]) => opts.method === 'POST').length, 2);
  assert.equal(requests[2][1].headers.Authorization, 'Bearer private-token');
  assert.equal(requests.at(-1)[0], 'http://127.0.0.1:40001/menu/' + project);
});

test('rejects invalid or incomplete pairs before Docker and never pulls implicitly', async (t) => {
  for (const settings of [
    { FRONTEND: '' },
    { BACKEND: 'latest' },
    { FRONTEND: input.BACKEND },
    { VERSION: 'dev' },
    { REVISION: 'main' },
    { preflight: true, pull: true },
  ]) {
    const { calls, report } = await simulate(t, { settings });
    assert.equal(report.verdict, 'Invalid input');
    assert.deepEqual(calls, []);
  }
  const local = await simulate(t, { settings: { pull: false } });
  assert.equal(local.report.verdict, 'Passed');
  assert(!local.calls.some((c) => c.startsWith('docker pull')));
});

test('rejects an emulated or unavailable host before pulling', async (t) => {
  for (const settings of [
    { arch: 'x64' },
    { machine: 'x86_64' },
    { RUNNER_ARCH: 'X64' },
    { DOCKER_HOST: 'tcp://example.test' },
    { DOCKER_CONTEXT: 'other' },
    {},
  ]) {
    const { report, calls } = await simulate(t, {
      settings,
      change: (c) =>
        !Object.keys(settings).length && c.startsWith('version') ? 'linux/amd64 29' : undefined,
    });
    assert.equal(report.verdict, 'Host unavailable');
    assert(!calls.some((c) => c.startsWith('docker pull')));
  }
});

const refuse = () => {
  throw new Error('leaked');
};

for (const [description, mutate] of [
  ['absent', refuse],
  ['wrong platform', (x) => Object.assign(x, { Architecture: 'amd64' })],
  ['wrong index', (x) => Object.assign(x, { RepoDigests: [backend] })],
  ['wrong commit', (x) => delete x.Config.Labels['org.opencontainers.image.revision']],
  ['wrong version', (x) => delete x.Config.Labels['org.opencontainers.image.version']],
])
  test('no fallback for a frontend image: ' + description, async (t) => {
    const { report, starts } = await simulate(t, {
      change(c, data) {
        if (c === 'image inspect ' + frontend) mutate(data[0]);
      },
    });
    assert.equal(report.verdict, 'Candidate unavailable or invalid');
    assert.equal(starts, 0);
  });

test('Compose 5 empty IPAM is equivalent to omission in a read-only preflight', async (t) => {
  const { report, calls, requests } = await simulate(t, {
    settings: { pull: false, preflight: true },
    change(c, data) {
      if (c.includes(' config ')) data.networks.default.ipam = {};
    },
  });
  assert.equal(report.verdict, 'Preflight passed');
  assert.equal(report.step, 'empty project inventory');
  assert(calls.at(-1).startsWith('docker volume ls'));
  assert.doesNotMatch(calls.join('\n'), / pull | up | down| exec /);
  assert.deepEqual(requests, []);
});

for (const [description, mutate] of [
  ['nonempty IPAM', (m) => Object.assign(m.networks.default, { ipam: { driver: 'other' } })],
  ['null IPAM', (m) => Object.assign(m.networks.default, { ipam: null })],
  ['external network', (m) => Object.assign(m.networks.default, { ipam: {}, external: true })],
  ['wrong network', (m) => Object.assign(m.networks.default, { ipam: {}, name: 'other' })],
  ['extra network', (m) => Object.assign(m.networks, { other: {} })],
  ['published backend', (m) => Object.assign(m.services[api], { ports: [{}] })],
  ['extra port', (m) => m.services[web].ports.push({})],
  ['all interfaces', (m) => Object.assign(m.services[web].ports[0], { host_ip: '0.0.0.0' })],
  ['fixed port', (m) => Object.assign(m.services[web].ports[0], { published: '80' })],
  ['build', (m) => Object.assign(m.services[web], { build: {} })],
  ['unexpected image', (m) => Object.assign(m.services[api], { image: 'other:latest' })],
  ['external volume', (m) => Object.assign(m.volumes.uploads, { external: true })],
  ['bind', (m) => Object.assign(m.services[api].volumes[0], { type: 'bind' })],
])
  test('refuses before startup: ' + description, async (t) => {
    const { report, starts } = await simulate(t, {
      change(c, data) {
        if (c.includes(' config ')) mutate(data);
      },
    });
    assert.equal(report.verdict, 'Isolation failed');
    assert.equal(starts, 0);
  });

for (const [description, command, mutate] of [
  ['startup refused', ' up ', refuse],
  [
    'health late',
    'container inspect',
    (c) => Object.assign(c.State.Health, { Status: 'starting' }),
  ],
  ['wrong running image', web + '-1', (c) => Object.assign(c, { Image: hash('1') })],
  ['emulation', 'uname -m', 'x86_64'],
  [
    'wrong port owner',
    web + '-1',
    (c) => Object.assign(c.NetworkSettings.Ports['8080/tcp'][0], { HostPort: '40002' }),
  ],
  [
    'extra backend binding',
    api + '-1',
    (c) => Object.assign(c.NetworkSettings.Ports, { '3001/tcp': [{}] }),
  ],
  ['remote endpoint', ' port ', '192.0.2.1:8080'],
  ['migration pending', 'migration-state.js', 'unapplied initial'],
  ['wrong volume', api + '-1', (c) => Object.assign(c.Mounts[0], { Name: 'other' })],
])
  test('no HTTP and verified teardown on ' + description, async (t) => {
    const { report, requests, calls } = await simulate(t, {
      change(c, data) {
        if (!c.includes(command)) return;
        if (typeof mutate === 'string') return mutate;
        mutate(data[0]);
      },
    });
    assert.equal(report.verdict, 'Application check failed');
    assert.equal(report.cleanup, 'verified');
    assert.deepEqual(requests, []);
    assert(calls.some((c) => c.endsWith(' down --volumes')));
  });

test('partial startup still removes its volumes, even before a container exists', async (t) => {
  const { report, requests, calls } = await simulate(t, {
    change(c, data, state) {
      if (c.includes(' up ')) {
        state.active = false;
        throw new Error(state.env.JWT_SECRET);
      }
    },
  });
  assert.equal(report.verdict, 'Application check failed');
  assert.equal(report.cleanup, 'verified');
  assert.deepEqual(requests, []);
  assert(calls.some((c) => c.endsWith(' down --volumes')));
});

test('checks the inventory after a failed listing without tearing down unknown resources', async (t) => {
  const { report, calls } = await simulate(t, {
    change(c, data, state) {
      if (state.active && c.startsWith('network ls')) refuse();
    },
  });
  assert.equal(report.verdict, 'Cleanup failed');
  assert(!calls.some((c) => c.includes(' down')));
});

test('refuses occupied projects and leaves uncertain resources alone', async (t) => {
  for (const before of [true, false]) {
    const { report, calls } = await simulate(t, {
      change(c, data, state) {
        if (c.startsWith('volume ls') && (before || state.active))
          return state.project + '_uploads|foreign';
      },
    });
    assert.equal(report.verdict, before ? 'Isolation failed' : 'Cleanup failed');
    assert(!calls.some((c) => c.includes(' down')));
  }
});

test('checks leftovers even when teardown fails and never claims success', async (t) => {
  for (const failure of [true, false]) {
    const { report, calls } = await simulate(t, {
      change(c, data, state) {
        if (c.endsWith(' down --volumes')) {
          state.volumes = true;
          if (failure) throw new Error(state.env.ADMIN_PASSWORD);
        }
      },
    });
    assert.equal(report.verdict, 'Cleanup failed');
    assert.equal(report.cleanup, 'unverified');
    assert(calls.at(-1).startsWith('docker volume ls'));
  }
});

test('interrupt during startup still checks ownership and tears down', async (t) => {
  const { report, calls } = await simulate(t, {
    change(c, data, state) {
      if (c.includes(' up ')) state.controller.abort();
    },
  });
  assert.equal(report.verdict, 'Interrupted');
  assert.equal(report.cleanup, 'verified');
  assert(calls.some((c) => c.endsWith(' down --volumes')));
});

test('fails on a stale proxy, lost SQLite data or missing page after restart', async (t) => {
  for (const path of ['/api/health', '/api/public/menus/', '/menu/']) {
    const { report } = await simulate(t, {
      respond(state, url, options) {
        if (state.starts === 2 && new URL(url).pathname.startsWith(path))
          return Response.json({ status: 'ok', version: 'old' });
        return http(state, url, options);
      },
    });
    assert.equal(report.verdict, 'Application check failed');
    assert.equal(report.cleanup, 'verified');
  }
});

test('reports the HTTP status without a response body or credentials', async (t) => {
  const { report } = await simulate(t, { respond: () => new Response('leaked', { status: 503 }) });
  assert.equal(report.httpStatus, 503);
  assert.equal(report.step, 'proxy and database health');
  assert.equal(report.cleanup, 'verified');
});

test('pull timeout reports counts without signed layer URLs or a fallback', async (t) => {
  const { report, calls } = await simulate(t, {
    change(command) {
      if (command.startsWith('pull ')) {
        throw Object.assign(new Error('leaked'), {
          killed: true,
          code: 143,
          stderr: 'timeout https://example.test/?signature=leaked',
        });
      }
    },
  });
  assert.equal(report.verdict, 'Candidate unavailable or invalid');
  assert.equal(report.timedOut, true);
  assert.equal(report.exitCode, 143);
  assert.deepEqual(report.pulls, [{ requested: 1, cached: 1, downloaded: 1, failure: 'timeout' }]);
  assert.equal(calls.at(-1), 'docker pull --platform linux/arm64 ' + backend);
});

function outputs(dir) {
  return { GITHUB_STEP_SUMMARY: join(dir, 'summary'), GITHUB_OUTPUT: join(dir, 'output') };
}

test('CLI reports invalid input to Actions and exits before looking for Docker', () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'carta.'));
  const env = { ...outputs(dir.path), PATH: '', BACKEND: 'leaked' };
  const result = spawnSync(process.execPath, ['scripts/smoke/arm64.mjs'], {
    env,
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, '');
  assert.equal(readFileSync(env.GITHUB_OUTPUT, 'utf8'), 'verdict=Invalid input\n');
  const summary = readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8');
  assert.match(summary, /Invalid input/);
  assert.doesNotMatch(summary, /leaked/);
  const mixed = spawnSync(process.execPath, ['scripts/smoke/arm64.mjs', '--pull', '--preflight'], {
    env,
    encoding: 'utf8',
  });
  assert.equal(mixed.status, 1);
  assert.match(mixed.stderr, /Usage/);
});

const required = process.env.GITHUB_ACTIONS === 'true';
const skip = skipWithout('yq', required);
function workflow(name) {
  const path = fileURLToPath(new URL('../workflows/' + name + '.yml', import.meta.url));
  return JSON.parse(execFileSync('yq', ['-o=json', '.', path], { encoding: 'utf8' }));
}

test(
  'ARM64 has no publication lock, secrets or writes. Existing CI and Smoke still gate images',
  { skip },
  () => {
    const release = workflow('release');
    assert.equal(
      release['run-name'],
      "${{ github.event.deleted && 'Deleted' || 'Release' }} ${{ github.ref_name }}",
    );
    assert.deepEqual(release.jobs.images.needs, ['verify', 'ci', 'smoke', 'security']);
    assert.equal(release.jobs.smoke.uses, './.github/workflows/smoke.yml');
    assert.equal(workflow('smoke').jobs.smoke['runs-on'], 'ubuntu-latest');
    assert.deepEqual(workflow('ci').jobs.docker.strategy.matrix.service, ['backend', 'frontend']);
    assert.deepEqual(release.jobs.promote.needs, ['verify', 'images']);
    assert.deepEqual(release.jobs['github-release'].needs, ['verify', 'images', 'promote']);
    const body = release.jobs['github-release'].steps.find(
      (s) => s.name === 'Build the release body',
    );
    assert.equal(body.env.BACKEND, '${{ needs.images.outputs.backend }}');
    assert.equal(body.env.FRONTEND, '${{ needs.images.outputs.frontend }}');
    assert.match(body.run, /<!-- carta-images \$GITHUB_RUN_ID \$REVISION \$BACKEND \$FRONTEND -->/);
    const arm = workflow('arm64-smoke');
    assert.deepEqual(arm.on, { workflow_run: { workflows: ['Release'], types: ['completed'] } });
    assert.deepEqual(arm.permissions, { contents: 'read' });
    assert.equal(arm.concurrency, undefined);
    assert.doesNotMatch(
      JSON.stringify(arm),
      /secrets\.|: ?"write"|setup-qemu|login-action|self-hosted|continue-on-error/,
    );
    const { native, candidates, report } = arm.jobs;
    assert.equal(candidates['runs-on'], 'ubuntu-latest');
    assert.equal(candidates.steps[0].shell, 'bash');
    assert.equal(native['runs-on'], 'ubuntu-24.04-arm');
    assert.equal(native.needs, 'candidates');
    assert.equal(native.if, "needs.candidates.outputs.version != ''");
    assert.equal(native.steps[0].with['persist-credentials'], false);
    assert.equal(native.steps.at(-1).run, 'exec node scripts/smoke/arm64.mjs --pull');
    assert.equal(report.if, 'always()');
    assert.deepEqual(report.permissions, {});
    assert.equal(report['runs-on'], 'ubuntu-latest');
    assert.equal(report.steps[0].env.NATIVE, '${{ needs.native.result }}');
    assert.equal(report.steps[0].env.VERDICT, '${{ needs.native.outputs.verdict }}');
  },
);

function shell(step, env, doubles = '') {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'carta.'));
  const paths = outputs(dir.path);
  // Actions uses -e alone on Linux unless the step explicitly requests bash.
  assert([undefined, 'bash'].includes(step.shell));
  const options =
    step.shell === 'bash' ? ['--noprofile', '--norc', '-e', '-o', 'pipefail'] : ['-e'];
  const file = join(dir.path, 'step.sh');
  writeFileSync(file, doubles + step.run);
  const result = spawnSync('/bin/bash', [...options, file], {
    env: { PATH: process.env.PATH, ...paths, ...env },
    encoding: 'utf8',
  });
  const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
  return { ...result, summary: read(paths.GITHUB_STEP_SUMMARY), output: read(paths.GITHUB_OUTPUT) };
}

test(
  'only the exact release run and revision can supply both digests',
  { skip: skip || skipWithout('jq', required) },
  async (t) => {
    const step = workflow('arm64-smoke').jobs.candidates.steps[0];
    const pair =
      '<!-- carta-images 42 ' +
      input.REVISION +
      ' ' +
      input.BACKEND +
      ' ' +
      input.FRONTEND +
      ' -->';
    const tools = `
      gh() { jq -nr --arg body "$PAIR" "{body: \\$body} | $4"; }
      docker() {
        [[ -z $GH_TOKEN ]] || exit 1
        case "$*" in
          "buildx imagetools inspect ghcr.io/lulu300/carta-cocktail/backend:1.24.0-rc.2")
            echo "Digest:  ${input.BACKEND}" ;;
          "buildx imagetools inspect ghcr.io/lulu300/carta-cocktail/frontend:1.24.0-rc.2")
            echo "Digest:  ${input.FRONTEND}" ;;
          *) exit 1 ;;
        esac
        if [[ $4 == *"/$FAIL_SERVICE:"* ]]; then return 42; fi
      }
    `;
    function run(overrides) {
      return shell(
        step,
        {
          GH_TOKEN: 'leaked',
          PUBLISHED: 'true',
          TITLE: 'Release v1.24.0-rc.2',
          RELEASE_ID: '42',
          REVISION: input.REVISION,
          PAIR: 'Release notes\r\n' + pair + '\r\n',
          ...overrides,
        },
        tools,
      );
    }
    const ok = run({});
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(
      ok.output,
      `version=1.24.0-rc.2\nbackend=${input.BACKEND}\nfrontend=${input.FRONTEND}\n`,
    );
    assert.match(ok.summary, /record host unavailable/);
    assert.match(run({ PUBLISHED: 'false' }).summary, /Skipped/);
    assert.match(run({ TITLE: 'Deleted v1.24.0' }).summary, /Skipped/);
    for (const service of ['backend', 'frontend']) {
      await t.test(`rejects a matching ${service} digest followed by Buildx failure`, () => {
        const failed = run({ FAIL_SERVICE: service });
        assert.equal(failed.status, 42);
        assert.equal(failed.output, '');
        assert.doesNotMatch(failed.summary, /ARM64 requested|backend=|frontend=/);
      });
    }
    for (const overrides of [
      { TITLE: 'Release v1; exit 0' },
      { TITLE: 'Release v1.24.1' },
      { REVISION: '.*' },
      { RELEASE_ID: '42\n::error::invalid' },
      { RELEASE_ID: '43' },
      { REVISION: 'a'.repeat(39) + 'b' },
      { PAIR: '' },
      { PAIR: pair + '\n' + pair },
      { PAIR: pair.replace(input.FRONTEND, 'latest') },
      { PAIR: pair.replace(input.FRONTEND, hash('c')) },
      { PAIR: pair.replace(input.BACKEND, hash('d')) },
      { PAIR: pair.replace(input.BACKEND, '$(echo leaked)') },
    ]) {
      const rejected = run(overrides);
      assert.notEqual(rejected.status, 0, JSON.stringify(overrides));
      assert.equal(rejected.output, '');
      assert.doesNotMatch(rejected.summary + rejected.stdout + rejected.stderr, /leaked|::error::/);
    }
  },
);

function summary(NATIVE, VERDICT = '', REQUESTED = '1.24.0', PAIR = 'success') {
  const step = workflow('arm64-smoke').jobs.report.steps[0];
  const result = shell(step, { PAIR, NATIVE, VERDICT, REQUESTED });
  assert.equal(result.status, 0, result.stderr);
  return result.summary.trim();
}

test('distinguishes unavailable evidence, skipped tests and unavailable runners', { skip }, () => {
  assert.match(summary('skipped', '', '', 'failure'), /Candidate evidence unavailable/);
  assert.match(summary('skipped', '', ''), /Skipped/);
  assert.match(summary('skipped'), /Host unavailable/);
  assert.match(summary('failure'), /Host unavailable/);
  assert.match(summary('cancelled'), /cancelled/);
  assert.match(summary('success'), /Missing smoke verdict/);
  assert.match(summary('cancelled', 'Cleanup failed'), /cancelled.*Cleanup failed/);
});

test('keeps failure diagnostics and reports a confirmed pass', { skip }, () => {
  for (const verdict of [
    'Application check failed',
    'Cleanup failed',
    'Isolation failed',
    'Host unavailable',
    'Candidate unavailable or invalid',
    'Interrupted',
  ]) {
    assert.equal(summary('failure', verdict), '### Informational ARM64 result — ' + verdict);
  }
  assert.equal(summary('success', 'Passed'), '### Informational ARM64 result — Passed');
});

for (const status of ['cancelled', 'failure', 'skipped']) {
  test(`rejects an apparent smoke pass when the job ends with status ${status}`, { skip }, () => {
    const result = summary(status, 'Passed');
    assert.doesNotMatch(result, /Passed/);
    assert.match(result, new RegExp(status + ' after a successful smoke step'));
  });
}
