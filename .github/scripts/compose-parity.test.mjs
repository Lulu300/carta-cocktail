import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { BACKEND_SERVICE, FRONTEND_SERVICE } from '../../scripts/upgrade-test/lib/instance.mjs';

const root = resolve(import.meta.dirname, '../..');
const project = `carta-d77-${randomUUID()}`;

function config(file, settings) {
  // Keep the Docker CLI and its endpoint, never the caller's application or Compose settings.
  const { PATH, DOCKER_HOST, DOCKER_CONFIG, BUILDX_CONFIG } = process.env;
  const env = {
    PATH,
    DOCKER_HOST,
    DOCKER_CONFIG,
    BUILDX_CONFIG,
    COMPOSE_DISABLE_ENV_FILE: '1',
    JWT_SECRET: 'compose-parity-test',
    ...settings,
  };
  const args = ['compose', '-p', project, '--env-file', '/dev/null', '-f', file, 'config'];
  // The Backend job runs this suite before npm ci. Missing Compose must fail the job.
  const output = execFileSync('docker', [...args, '--format', 'json', '--no-env-resolution'], {
    cwd: root,
    encoding: 'utf8',
    env,
  });
  return JSON.parse(output);
}

function assertParity(local, production) {
  const expected = structuredClone(local);
  const backend = expected.services[BACKEND_SERVICE];
  const frontend = expected.services[FRONTEND_SERVICE];

  // Only the two local Dockerfile builds become published images.
  assert.deepEqual(backend.build, {
    context: join(root, 'backend'),
    dockerfile: 'Dockerfile',
    additional_contexts: { releases: join(root, 'docs/releases') },
  });
  assert.deepEqual(frontend.build, { context: join(root, 'frontend'), dockerfile: 'Dockerfile' });
  for (const [service, name] of [
    [backend, 'backend'],
    [frontend, 'frontend'],
  ]) {
    assert.equal(service.image, undefined);
    delete service.build;
    service.image = `ghcr.io/lulu300/carta-cocktail/${name}:latest`;
  }

  // Only the local API has a host binding. Production reaches it through nginx.
  assert.deepEqual(backend.ports, [
    { mode: 'ingress', host_ip: '127.0.0.1', target: 3001, published: '3001', protocol: 'tcp' },
  ]);
  assert.equal(backend.expose, undefined);
  delete backend.ports;
  backend.expose = ['3001'];
  assert.deepEqual(production, expected);
}

test('both files forward the same overrides', () => {
  const settings = {
    CARTA_UID: '1234',
    CARTA_GID: '5678',
    ADMIN_EMAIL: 'admin@example.test',
    ADMIN_PASSWORD: 'compose-parity-password',
    ADMIN_RESET_PASSWORD: 'true',
    SQLITE_WAL: 'false',
    JWT_EXPIRES_IN: '2h',
    LOGIN_RATE_LIMIT: '17',
    API_RATE_LIMIT: '453',
    TRUST_PROXY: '1',
    CORS_ORIGIN: 'https://origin.example.test',
    PUBLIC_BASE_URL: 'https://menu.example.test',
  };
  assertParity(config('docker-compose.yml', settings), config('docker-compose.prod.yml', settings));
});

test('the resolved defaults agree except for builds, images and API exposure', async (t) => {
  const local = config('docker-compose.yml');
  const production = config('docker-compose.prod.yml');
  assertParity(local, production);

  // Change the parsed model so these checks do not depend on YAML spelling or indentation.
  const cases = [
    ['missing variable', ({ api }) => delete api.environment.PUBLIC_BASE_URL],
    ['missing mount', ({ api }) => api.volumes.pop()],
    ['different user', ({ api }) => (api.user = '0:0')],
    ['missing health check', ({ api }) => delete api.healthcheck],
    [
      'weaker dependency',
      ({ web }) => (web.depends_on[BACKEND_SERVICE].condition = 'service_started'),
    ],
    ['different frontend port', ({ web }) => (web.ports[0].published = '81')],
    ['published production API', ({ api, dev }) => (api.ports = dev.ports)],
    ['different internal port', ({ api }) => (api.expose = ['3002'])],
    ['different image', ({ api }) => (api.image = 'example.test/backend:latest')],
    ['production build', ({ api, dev }) => (api.build = dev.build)],
    ['public local API', ({ dev }) => (dev.ports[0].host_ip = '0.0.0.0')],
    ['different build context', ({ dev }) => (dev.build.context = root)],
    ['local image tag', ({ dev, api }) => (dev.image = api.image)],
  ];
  for (const [name, change] of cases) {
    await t.test(`rejects a ${name}`, () => {
      const [development, prod] = structuredClone([local, production]);
      change({
        api: prod.services[BACKEND_SERVICE],
        web: prod.services[FRONTEND_SERVICE],
        dev: development.services[BACKEND_SERVICE],
      });
      assert.throws(() => assertParity(development, prod), assert.AssertionError);
    });
  }
});
