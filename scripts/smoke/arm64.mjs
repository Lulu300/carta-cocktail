import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { machine, tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { root } from '../test-stack/stack.mjs';
import { BACKEND_SERVICE as api, FRONTEND_SERVICE as web } from '../upgrade-test/lib/instance.mjs';

const services = [api, web];
const digest = /^sha256:[0-9a-f]{64}$/;
const random = () => randomBytes(32).toString('hex');
const execute = promisify(execFile);

function candidates({ VERSION, REVISION, BACKEND, FRONTEND, preflight, pull }) {
  assert(!(preflight && pull));
  assert.match(VERSION, /^\d+\.\d+\.\d+(-rc\.\d+)?$/);
  assert.match(REVISION, /^[0-9a-f]{40}$/);
  assert.match(BACKEND, digest);
  assert.match(FRONTEND, digest);
  assert.notEqual(BACKEND, FRONTEND);
  const base = 'ghcr.io/lulu300/carta-cocktail';
  return { [api]: base + '/backend@' + BACKEND, [web]: base + '/frontend@' + FRONTEND };
}

function environment(file) {
  const { PATH, DOCKER_HOST, DOCKER_CONFIG, BUILDX_CONFIG } = process.env;
  return {
    PATH,
    DOCKER_HOST,
    DOCKER_CONFIG,
    BUILDX_CONFIG,
    COMPOSE_DISABLE_ENV_FILE: '1',
    COMPOSE_FILE: join(root, 'docker-compose.prod.yml') + ':' + file,
    JWT_SECRET: random(),
    ADMIN_EMAIL: 'arm64@example.test',
    ADMIN_PASSWORD: random(),
  };
}

function checkConfig({ name, services: model, volumes, networks }, { project, refs, report }) {
  report.step = 'Compose project name';
  assert.equal(name, project);
  report.step = 'Compose service names';
  assert.deepEqual(Object.keys(model).sort(), services);
  for (const service of services) {
    const spec = model[service];
    report.step = service + ' Compose reference';
    assert.equal(spec.image, refs[service]);
    for (const key of ['build', 'platform', 'container_name', 'network_mode', 'env_file']) {
      report.step = service + ' unexpected ' + key;
      assert.equal(spec[key], undefined);
    }
  }
  report.step = 'backend port publication';
  assert.equal(model[api].ports, undefined);
  report.step = 'frontend loopback binding';
  assert.deepEqual(model[web].ports, [
    { mode: 'ingress', host_ip: '127.0.0.1', target: 8080, protocol: 'tcp' },
  ]);
  report.step = 'project network';
  // Compose 5.8.1 emits an empty IPAM object for the default network.
  const network = { name: project + '_default' };
  if (Object.hasOwn(networks.default, 'ipam')) network.ipam = {};
  assert.deepEqual(networks, { default: network });
  report.step = 'project volumes';
  assert.deepEqual(volumes, {
    'db-data': { name: project + '_db-data' },
    uploads: { name: project + '_uploads' },
  });
  report.step = 'frontend mounts';
  assert.equal(model[web].volumes, undefined);
  report.step = 'backend mounts';
  assert.deepEqual(
    model[api].volumes.map(({ type, source, target }) => [type, source, target]).sort(),
    [
      ['volume', 'db-data', '/app/data'],
      ['volume', 'uploads', '/app/uploads'],
    ],
  );
}

// Production has no test labels. Require both the random names and Compose's
// project label, including on partial startup, before allowing any teardown.
async function inventory(docker, project) {
  const expected = {
    container: services.map((name) => project + '-' + name + '-1'),
    network: [project + '_default'],
    volume: [project + '_db-data', project + '_uploads'],
  };
  const names = [];
  for (const [kind, allowed] of Object.entries(expected)) {
    const field = kind === 'container' ? '{{.Names}}' : '{{.Name}}';
    const options = kind === 'container' ? ['--all'] : [];
    const rows = await docker(
      kind,
      'ls',
      ...options,
      '--format',
      field + '|{{.Label "com.docker.compose.project"}}',
    );
    for (const row of rows.split('\n')) {
      const [name, label] = row.split('|');
      if (!name.startsWith(project) && label !== project) continue;
      assert(label === project && allowed.includes(name));
      names.push(name);
    }
  }
  return names;
}

async function imageId(docker, ref, input) {
  if (input.pull) await docker('pull', '--platform', 'linux/arm64', ref);
  const [image] = JSON.parse(await docker('image', 'inspect', ref));
  assert(image.RepoDigests.includes(ref));
  assert.equal(image.Os, 'linux');
  assert.equal(image.Architecture, 'arm64');
  assert.match(image.Id, digest);
  const labels = image.Config.Labels;
  assert.equal(labels['org.opencontainers.image.revision'], input.REVISION);
  assert.equal(labels['org.opencontainers.image.version'], input.VERSION);
  return image.Id;
}

async function checkRunning(stack, ids) {
  const { docker, compose, project, refs } = stack;
  assert.equal((await inventory(docker, project)).length, 5);
  const address = await compose('port', web, '8080');
  assert.match(address, /^127\.0\.0\.1:[1-9]\d{0,4}$/);
  assert(Number(address.split(':')[1]) <= 65535);
  for (const service of services) {
    stack.report.step = service + ' running image, health and bindings';
    const [container] = JSON.parse(
      await docker('container', 'inspect', project + '-' + service + '-1'),
    );
    assert.equal(container.Config.Labels['com.docker.compose.service'], service);
    assert.equal(container.Image, ids[service]);
    assert.equal(container.Config.Image, refs[service]);
    assert.equal(container.State.Status, 'running');
    assert.equal(container.State.Health.Status, 'healthy');
    assert.equal(container.RestartCount, 0);
    const ports = Object.entries(container.NetworkSettings.Ports).filter(
      ([, bindings]) => bindings,
    );
    assert.deepEqual(
      ports,
      service === api
        ? []
        : [['8080/tcp', [{ HostIp: '127.0.0.1', HostPort: address.split(':')[1] }]]],
    );
    assert.equal(await docker('exec', container.Id, 'uname', '-m'), 'aarch64');
    if (service === api) {
      assert.deepEqual(
        container.Mounts.map(({ Type, Name, Destination }) => [Type, Name, Destination]).sort(),
        [
          ['volume', project + '_db-data', '/app/data'],
          ['volume', project + '_uploads', '/app/uploads'],
        ],
      );
    }
  }
  return 'http://' + address;
}

async function publicMenu(stack, url, first) {
  const { env, request, report, project, input, compose } = stack;
  async function http(path, status, data, token) {
    const response = await request(url + path, {
      method: data ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.any([input.signal, AbortSignal.timeout(10000)]),
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: 'Bearer ' + token }),
      },
      body: JSON.stringify(data),
    });
    if (response.status !== status) {
      report.httpStatus = response.status;
      throw new Error('Unexpected HTTP status');
    }
    return response;
  }

  report.step = 'migration history';
  assert.equal(await compose('exec', '-T', api, 'node', 'dist/scripts/migration-state.js'), '');
  report.step = 'proxy and database health';
  const health = await (await http('/api/health', 200)).json();
  assert.equal(health.status, 'ok');
  assert.equal(health.version, input.VERSION);
  if (first) {
    report.step = 'seeded admin and synthetic menu';
    const login = await http('/api/auth/login', 200, {
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
    });
    const { token } = await login.json();
    assert(token);
    await http('/api/menus', 201, { name: project, slug: project, isPublic: true }, token);
  }
  report.step = first ? 'public menu' : 'persisted public menu';
  const menu = await (await http('/api/public/menus/' + project, 200)).json();
  assert.equal(menu.slug, project);
  assert.equal(menu.name, project);
  const page = await http('/menu/' + project, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.match(await page.text(), /\/assets\/[^"]+\.js/);
}

async function exercise(stack, ids) {
  const { compose, report } = stack;
  for (const first of [true, false]) {
    report.step = first ? 'startup and health' : 'restart and health';
    await compose('up', '-d', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '180');
    report.step = 'inventory and loopback port';
    const url = await checkRunning(stack, ids);
    await publicMenu(stack, url, first);
    report.starts.push({
      architecture: 'aarch64',
      frontend: url,
      migrations: 'current',
      health: 'healthy',
      menu: first ? 'created and read' : 'read after recreation',
    });
    if (first) {
      report.step = 'stop without deleting volumes';
      assert.equal((await inventory(stack.docker, stack.project)).length, 5);
      await compose('down');
      assert.deepEqual((await inventory(stack.docker, stack.project)).sort(), [
        stack.project + '_db-data',
        stack.project + '_uploads',
      ]);
    }
  }
}

async function verifyHost(stack) {
  const { docker, compose, input, report } = stack;
  assert.equal(input.arch, 'arm64');
  assert.match(input.machine, /^(arm64|aarch64)$/);
  report.host = input.machine;
  if (input.RUNNER_ARCH) assert.equal(input.RUNNER_ARCH, 'ARM64');
  if (input.DOCKER_HOST) assert.match(input.DOCKER_HOST, /^unix:\/\//);
  assert(!input.DOCKER_CONTEXT);
  assert.match(
    await docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'),
    /^unix:\/\//,
  );
  const server = await docker(
    'version',
    '--format',
    '{{.Server.Os}}/{{.Server.Arch}} {{.Server.Version}}',
  );
  assert.match(server, /^linux\/arm64 [\w.+-]+$/);
  report.engine = server;
  const version = await compose('version', '--short');
  assert.match(version, /^[\w.+-]+$/);
  report.compose = version;
}

async function cleanup(stack) {
  const { docker, compose, project, report } = stack;
  report.cleanup = 'unverified';
  try {
    if ((await inventory(docker, project)).length) {
      try {
        await compose('down', '--volumes');
      } finally {
        assert.equal((await inventory(docker, project)).length, 0);
      }
    }
    report.cleanup = 'verified';
  } catch {
    report.beforeCleanup = report.verdict;
    report.verdict = 'Cleanup failed';
  }
}

async function run(stack) {
  const { docker, compose, input, project, refs, report } = stack;
  report.verdict = 'Host unavailable';
  report.step = 'local ARM64 host, engine and Compose';
  await verifyHost(stack);
  report.verdict = 'Candidate unavailable or invalid';
  const ids = {};
  for (const service of services) {
    report.step = service + ' digest, platform and labels';
    ids[service] = await imageId(docker, refs[service], input);
  }
  report.imageIds = ids;
  report.verdict = 'Isolation failed';
  report.step = 'resolve production configuration';
  const config = JSON.parse(await compose('config', '--format', 'json', '--no-env-resolution'));
  checkConfig(config, stack);
  report.step = 'empty project inventory';
  assert.equal((await inventory(docker, project)).length, 0);
  if (input.preflight) {
    report.verdict = 'Preflight passed';
    return;
  }
  report.verdict = 'Application check failed';
  try {
    await exercise(stack, ids);
    report.step = 'completed both starts';
    report.verdict = 'Passed';
  } finally {
    stack.cleaning = true;
    await cleanup(stack);
  }
}

// Layer URLs can contain signed query strings. Report only fixed categories.
async function pullProgress(task, report) {
  const progress = { requested: 0, downloaded: 0, cached: 0 };
  (report.pulls ??= []).push(progress);
  task.child?.stdout.on('data', (chunk) => {
    progress.requested += String(chunk).match(/Pulling fs layer/g)?.length ?? 0;
    progress.downloaded += String(chunk).match(/Download complete/g)?.length ?? 0;
    progress.cached += String(chunk).match(/Already exists/g)?.length ?? 0;
  });
  try {
    return await task;
  } catch (error) {
    if (/timeout|timed out|deadline exceeded/i.test(error.stderr)) progress.failure = 'timeout';
    if (/no such host|dns/i.test(error.stderr)) progress.failure = 'DNS';
    if (/denied|unauthorized/i.test(error.stderr)) progress.failure = 'access denied';
    throw error;
  }
}

// Never echo Docker errors, response bodies, credentials or rendered Compose.
export async function smoke(input, command = execute, request = fetch) {
  const start = Date.now();
  const project = 'carta-arm64-' + random().slice(0, 24);
  const report = {
    project,
    node: process.version,
    verdict: 'Invalid input',
    step: 'release pair',
    starts: [],
    cleanup: 'not needed',
  };
  let dir;
  try {
    const refs = candidates(input);
    Object.assign(report, { version: input.VERSION, revision: input.REVISION, ...refs });
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'carta.')));
    const file = join(dir, 'override.yml');
    writeFileSync(
      file,
      `services:
  ${api}:
    image: ${refs[api]}
  ${web}:
    image: ${refs[web]}
    ports: !override
      - "127.0.0.1::8080"
`,
    );
    const env = environment(file);
    const stack = { docker, compose, input, project, report, refs, env, request };
    async function docker(...args) {
      if (!stack.cleaning) input.signal.throwIfAborted();
      const pull = args[0] === 'pull';
      const task = command('docker', args, {
        cwd: root,
        env,
        // Let an in-flight Compose command settle before the cleanup inventory.
        timeout: pull ? 300000 : args.includes('up') ? 210000 : 30000,
      });
      const { stdout } = await (pull ? pullProgress(task, report) : task);
      return stdout.trim();
    }
    function compose(...args) {
      return docker('compose', '-p', project, ...args);
    }
    if (import.meta.main) console.error(`Launching ${project} with ${file}`);
    await run(stack);
  } catch (error) {
    // The last stage identifies the failure, even if its message contains secrets.
    if (Number.isInteger(error.code)) report.exitCode = error.code;
    if (error.killed) report.timedOut = true;
  } finally {
    if (dir && report.cleanup !== 'unverified') rmSync(dir, { recursive: true });
    else if (dir) report.recovery = dir;
    report.seconds = (Date.now() - start) / 1000;
  }
  if (input.signal.aborted && report.cleanup !== 'unverified') report.verdict = 'Interrupted';
  return report;
}

if (import.meta.main) {
  const flags = process.argv.slice(2);
  if (flags.length > 1 || (flags.length && !['--pull', '--preflight'].includes(flags[0]))) {
    console.error('Usage: node scripts/smoke/arm64.mjs [--pull|--preflight]');
    process.exit(1);
  }
  const controller = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => controller.abort());
  const report = await smoke({
    ...process.env,
    arch: process.arch,
    machine: machine(),
    signal: controller.signal,
    pull: process.argv[2] === '--pull',
    preflight: process.argv[2] === '--preflight',
  });
  const result = JSON.stringify(report, null, 2);
  console.log(result);
  const { GITHUB_STEP_SUMMARY, GITHUB_OUTPUT } = process.env;
  if (GITHUB_STEP_SUMMARY)
    appendFileSync(
      GITHUB_STEP_SUMMARY,
      '### ARM64 production smoke\n\n```json\n' + result + '\n```\n',
    );
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, 'verdict=' + report.verdict + '\n');
  if (!['Passed', 'Preflight passed'].includes(report.verdict)) process.exitCode = 1;
}
