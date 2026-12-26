#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { docker } from '../upgrade-test/lib/docker.mjs';
import { BACKEND_SERVICE, FRONTEND_SERVICE } from '../upgrade-test/lib/instance.mjs';
import { assertWithinQuota, minimalLog, quotaReport } from './quota.mjs';
import {
  BROWSERS,
  PROFILES,
  PROFILE_GROUPS,
  composeArgs,
  composeFile,
  inventory,
  root,
  target,
} from './stack.mjs';

const env = process.env;
let child;
let interrupted;

// Stop the whole command (including npm's Playwright workers). Only finally may
// tear down the stack, after that command has exited, even on a second signal.
function interrupt(signal) {
  if (interrupted) return;
  interrupted = signal;
  process.exitCode = signal === 'SIGINT' ? 130 : 143;
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch (error) {
    // The group may have already exited while the signal was in flight.
    if (error.code !== 'ESRCH') console.error(error.message);
  }
}

async function run(command, args) {
  if (interrupted) throw new Error(interrupted);
  child = spawn(command, args, { stdio: 'inherit', detached: true });
  const [code, signal] = await once(child, 'exit');
  child = undefined;
  if (code !== 0 || interrupted) {
    throw new Error(`${command} exited with ${interrupted || signal || code}`);
  }
}

function prepare(suite, project, owner) {
  // Neither Compose nor Playwright should load a developer's .env or overrides.
  for (const key of Object.keys(env)) {
    if (/^(COMPOSE_|CARTA_|JWT_|ADMIN_)/.test(key)) delete env[key];
  }
  for (const key of [
    'SQLITE_WAL',
    'LOGIN_RATE_LIMIT',
    'API_RATE_LIMIT',
    'TRUST_PROXY',
    'CORS_ORIGIN',
    'PUBLIC_BASE_URL',
    'BASE_URL',
  ]) {
    delete env[key];
  }
  Object.assign(env, {
    COMPOSE_PROJECT_NAME: project,
    COMPOSE_FILE: composeFile,
    COMPOSE_DISABLE_ENV_FILE: '1',
    CARTA_TEST_ID: owner,
    JWT_SECRET: randomBytes(32).toString('hex'),
    ADMIN_EMAIL: `${suite}@carta.local`,
    ADMIN_PASSWORD: randomBytes(16).toString('hex'),
  });
}

// A terminal Ctrl+C also reaches synchronous Docker children in our process
// group. Keep all teardown commands, including ownership checks, outside it.
function cleanupDocker(args, options) {
  return docker(args, { ...options, detached: true });
}

// Appended: another profile's stack may have failed too.
function collectLogs(project) {
  if (!process.exitCode || !env.GITHUB_ACTIONS || !env.RUNNER_TEMP) return;
  const logs = [
    ['ps', '--all'],
    ['logs', '--no-color', '--timestamps'],
  ].map((args) => {
    const { stdout, stderr } = cleanupDocker(composeArgs(...args), { allowFailure: true });
    return stdout + stderr;
  });
  appendFileSync(join(env.RUNNER_TEMP, 'compose.log'), [project, ...logs, ''].join('\n'));
}

// Measured by nginx, after the journeys whatever their result. A refused request fails the run
// even when every journey passed: some are silent, such as the subrequest of a /menu/ page.
function reportQuota(project, launch) {
  try {
    const { stdout } = cleanupDocker(
      composeArgs('logs', '--no-color', '--no-log-prefix', FRONTEND_SERVICE),
    );
    // Next to Playwright's own results: kept after the teardown, and uploaded by the CI on failure
    const dir = join(root, 'e2e/test-results', project);
    mkdirSync(dir, { recursive: true });
    const log = minimalLog(stdout);
    writeFileSync(join(dir, 'quota.log'), log);
    copyFileSync(join(launch, 'journeys.json'), join(dir, 'journeys.json'));
    const ran = JSON.parse(readFileSync(join(launch, 'journeys.json'), 'utf8'));
    const report = quotaReport(log, ran);
    const { usage, details } = report;
    const title = `API limit of ${project}`;
    console.log(`\n${title}\n${usage}`);
    console.log(`By journey and route: node scripts/test-stack/quota.mjs ${relative(root, dir)}`);
    if (env.GITHUB_STEP_SUMMARY) {
      appendFileSync(env.GITHUB_STEP_SUMMARY, `### ${title}\n\n${usage}\n${details}\n`);
    }
    assertWithinQuota(report);
  } catch (error) {
    console.error(error.message);
    process.exitCode ||= 1;
  }
}

function cleanup(project, owner, dir) {
  const resources = inventory(project, owner, cleanupDocker);
  if (resources.length) {
    try {
      collectLogs(project);
    } catch (error) {
      console.error(error.message);
    }
    try {
      if (resources.some(({ state }) => state === 'paused')) {
        cleanupDocker(composeArgs('unpause', BACKEND_SERVICE));
      }
    } finally {
      cleanupDocker(composeArgs('down', '-v', '--remove-orphans', '--rmi', 'local'));
    }
    const remaining = inventory(project, owner, cleanupDocker);
    if (remaining.length) throw new Error(`Resources still present: ${JSON.stringify(remaining)}`);
  }
  rmSync(dir, { recursive: true, force: true });
}

/**
 * Each profile of the main suite gets its own stack, so its own API quota (D-68, D-83).
 * `E2E_PROFILE=chromium` expands to the desktop stacks (`PROFILE_GROUPS`), one after the other.
 * Invalid profile/browser names or combining both options fail before starting Docker.
 */
function profiles(suite) {
  if (suite === 'smoke') return [undefined];
  const { E2E_BROWSER: browser, E2E_PROFILE: profile } = env;
  if (browser && profile) throw new Error('Set E2E_BROWSER or E2E_PROFILE, not both');
  if (browser) {
    if (!BROWSERS.includes(browser)) {
      throw new Error(`E2E_BROWSER must be one of ${BROWSERS.join(', ')}`);
    }
    return [undefined];
  }
  if (!profile) return PROFILES;
  if (Object.hasOwn(PROFILE_GROUPS, profile)) return PROFILE_GROUPS[profile];
  if (PROFILES.includes(profile)) return [profile];
  const allowed = [...Object.keys(PROFILE_GROUPS), ...PROFILES].join(', ');
  throw new Error(`E2E_PROFILE must be one of ${allowed}`);
}

/** One stack, from its creation to its teardown. Tells whether the tests could start. */
async function launch(suite, profile) {
  const project = `carta-${suite}-${randomBytes(8).toString('hex')}`;
  const owner = randomBytes(16).toString('hex');
  prepare(suite, project, owner);
  if (profile) env.E2E_PROFILE = profile;
  // A remote daemon's loopback address could point at an unrelated local app.
  const endpoint = docker([
    'context',
    'inspect',
    '--format',
    '{{.Endpoints.docker.Host}}',
  ]).stdout.trim();
  if (!endpoint.startsWith('unix://') && !/^tcp:\/\/(localhost|127\.0\.0\.1):\d+$/.test(endpoint)) {
    throw new Error('The test stack requires a local Docker daemon');
  }
  // Do not arm cleanup for an occupied name or an inconclusive Docker query.
  inventory(project);
  const dir = mkdtempSync(join(tmpdir(), 'carta.'));
  const record = join(dir, 'stack.json');
  console.log(`Launching ${project}. Recovery record: ${record}`);
  env.CARTA_TEST_DIR = dir;
  try {
    writeFileSync(record, JSON.stringify({ project, owner }));
    await run('docker', composeArgs('up', '-d', '--build', '--wait', '--wait-timeout', '180'));
    const stack = target(project, owner);
    writeFileSync(`${record}.new`, JSON.stringify({ project, owner, ...stack }, null, 2));
    renameSync(`${record}.new`, record);
    env.BASE_URL = stack.url;
    console.log(`${project} ready at ${stack.url}`);
    if (suite === 'smoke') {
      await run('./scripts/smoke/smoke.sh', []);
      await run('./scripts/smoke/custom-uid.sh', []);
    } else {
      try {
        await run('npm', ['--prefix', 'e2e', 'test']);
      } finally {
        if (!interrupted) reportQuota(project, dir);
      }
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode ||= 1;
  } finally {
    cleanup(project, owner, dir);
  }
  return Boolean(env.BASE_URL);
}

async function main(suite) {
  if (!['smoke', 'e2e'].includes(suite) || process.argv.length !== 3) {
    throw new Error('Usage: node scripts/test-stack/run.mjs smoke|e2e');
  }
  if (env.BASE_URL || env.COMPOSE_PROJECT_NAME || env.CARTA_TEST_DIR) {
    throw new Error(
      'Unset BASE_URL, COMPOSE_PROJECT_NAME and CARTA_TEST_DIR before launching a test stack',
    );
  }

  process.chdir(root);
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  // One after the other, even after a failure, to show all the failures
  for (const profile of profiles(suite)) {
    const started = await launch(suite, profile);
    if (!started || interrupted) return;
  }
}

main(process.argv[2]).catch((error) => {
  console.error(error.message);
  process.exitCode ||= 1;
});
