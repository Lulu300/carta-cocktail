import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { docker } from '../upgrade-test/lib/docker.mjs';
import { BACKEND_SERVICE, FRONTEND_SERVICE } from '../upgrade-test/lib/instance.mjs';

export const root = resolve(import.meta.dirname, '../..');
/** Projects of the main suite in e2e/playwright.config.ts, each launched on its own stack. */
export const PROFILES = ['chromium-main', 'chromium-menus', 'chromium-public', 'mobile'];
/** Shorthands accepted by E2E_PROFILE that the launcher expands to sequential stacks. */
export const PROFILE_GROUPS = {
  chromium: ['chromium-main', 'chromium-menus', 'chromium-public'],
};
/** Engines of the browser matrix (E2E_BROWSER in e2e/playwright.config.ts). */
export const BROWSERS = ['chromium', 'firefox', 'webkit'];
export const composeFile = [
  join(root, 'docker-compose.yml'),
  join(import.meta.dirname, 'compose.yml'),
].join(':');
const ownerLabel = 'org.carta.test-run';

export function composeArgs(...args) {
  return ['compose', '-p', process.env.COMPOSE_PROJECT_NAME, ...args];
}

// Check names as well as Compose labels: even an unlabelled volume with the right
// name could otherwise be reused. A failed listing is never an empty inventory.
export function inventory(project, owner, runDocker = docker) {
  const resources = [];
  for (const kind of ['container', 'volume', 'network']) {
    const format = [
      kind === 'container' ? '{{.Names}}' : '{{.Name}}',
      '{{.Label "com.docker.compose.project"}}',
      `{{.Label "${ownerLabel}"}}`,
      kind === 'container' ? '{{.State}}' : '',
    ].join('|');
    const options = kind === 'container' ? ['--all'] : [];
    const rows = runDocker([kind, 'ls', ...options, '--format', format]).stdout.split('\n');
    for (const row of rows) {
      const [name, label, id, state] = row.split('|');
      if (label !== project && !name.startsWith(project)) continue;
      if (!owner || id !== owner || label !== project) {
        throw new Error(`Refusing occupied project ${project}: ${kind} ${name}`);
      }
      resources.push({ kind, name, state });
    }
  }

  const images = runDocker([
    'image',
    'ls',
    '--filter',
    `reference=${project}-*:latest`,
    '--format',
    '{{.Repository}}',
  ]).stdout;
  for (const name of images.split('\n').filter(Boolean)) {
    const format = `{{index .Config.Labels "${ownerLabel}"}}`;
    if (
      !owner ||
      runDocker(['image', 'inspect', '--format', format, name]).stdout.trim() !== owner
    ) {
      throw new Error(`Refusing existing image ${name}`);
    }
    resources.push({ kind: 'image', name });
  }
  return resources;
}

export function target(project, owner) {
  const resources = inventory(project, owner);
  const address = docker(composeArgs('port', FRONTEND_SERVICE, '8080')).stdout.trim();
  if (!/^127\.0\.0\.1:\d+$/.test(address)) {
    throw new Error(`Unexpected frontend binding: ${address}`);
  }

  const containers = resources.filter(({ kind }) => kind === 'container').map(({ name }) => name);
  if (containers.length !== 2) throw new Error(`Expected two containers in ${project}`);
  const details = JSON.parse(docker(['container', 'inspect', ...containers]).stdout);
  const service = (name) =>
    details.find((c) => c.Config.Labels['com.docker.compose.service'] === name);
  const frontend = service(FRONTEND_SERVICE);
  const backend = service(BACKEND_SERVICE);
  const ports = frontend?.NetworkSettings.Ports['8080/tcp'];
  if (
    !frontend?.Id ||
    ports?.length !== 1 ||
    `${ports[0].HostIp}:${ports[0].HostPort}` !== address
  ) {
    throw new Error('Frontend port does not belong to this session');
  }
  for (const [source, destination] of [
    ['db-data', '/app/data'],
    ['uploads', '/app/uploads'],
  ]) {
    const name = `${project}_${source}`;
    const volume = resources.some((r) => r.kind === 'volume' && r.name === name);
    const mount = backend?.Mounts.find((m) => m.Destination === destination);
    if (!volume || mount?.Type !== 'volume' || mount.Name !== name) {
      throw new Error(`Refusing foreign mount at ${destination}`);
    }
  }
  return { resources, url: `http://${address}`, frontend: frontend.Id };
}

// Each child checks the same private launch record and live Docker bindings before
// it may log in, restore a backup, recreate a container or change volume owners.
function verify(suite) {
  const env = process.env;
  const project = env.COMPOSE_PROJECT_NAME;
  if (
    !env.CARTA_TEST_DIR ||
    !env.CARTA_TEST_ID ||
    !project ||
    !env.BASE_URL ||
    !env.ADMIN_PASSWORD ||
    !env.JWT_SECRET ||
    env.COMPOSE_FILE !== composeFile ||
    env.COMPOSE_DISABLE_ENV_FILE !== '1' ||
    !new RegExp(`^carta-${suite}-[a-f0-9]{16}$`).test(project)
  ) {
    throw new Error(`Use node scripts/test-stack/run.mjs ${suite} to start an isolated test stack`);
  }
  const record = JSON.parse(readFileSync(join(env.CARTA_TEST_DIR, 'stack.json'), 'utf8'));
  if (
    record.project !== project ||
    record.owner !== env.CARTA_TEST_ID ||
    record.url !== env.BASE_URL
  ) {
    throw new Error('Project, session or BASE_URL differs from the launch record');
  }
  const current = target(project, record.owner);
  if (current.url !== record.url || current.frontend !== record.frontend) {
    throw new Error('The original frontend is no longer serving BASE_URL');
  }
}

if (import.meta.main) {
  try {
    verify(process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
