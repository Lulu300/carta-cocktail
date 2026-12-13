#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// Use npm's own range parser from the Node distribution, even before npm ci.
const npm = createRequire(realpathSync(join(dirname(process.execPath), 'npm')));
const semver = npm('semver');

class Unavailable extends Error {}

async function metadata(path, request) {
  try {
    const response = await request(`https://registry.npmjs.org/${path}`, {
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      // The abbreviated index omits exports. Read the full TypeScript manifest by version.
      headers: {
        Accept: path.includes('/') ? 'application/json' : 'application/vnd.npm.install-v1+json',
      },
    });
    if (response.ok) return await response.json();
  } catch {
    // Network failures and malformed responses must never count as compatibility.
  }
  throw new Unavailable(`Cannot read npm metadata for ${path}`);
}

function registry(request) {
  const cache = new Map();
  async function stable(name) {
    const data = await metadata(name.replace('/', '%2f'), request);
    const entries = Object.entries(data?.versions ?? {}).filter(
      ([version]) => semver.valid(version) && !semver.prerelease(version),
    );
    if (
      !entries.length ||
      entries.some(([version, pkg]) => pkg?.version !== version || pkg.name !== name)
    ) {
      throw new Unavailable(`Invalid npm metadata for ${name}`);
    }
    return entries.map(([, pkg]) => pkg).sort((a, b) => semver.rcompare(a.version, b.version));
  }
  return async (name, range = '*') => {
    if (!cache.has(name)) cache.set(name, stable(name));
    return (await cache.get(name)).filter((pkg) => semver.satisfies(pkg.version, range));
  };
}

function label(pkg) {
  return `${pkg.name}@${pkg.version}`;
}

function dependency(pkg, name, field = 'dependencies') {
  const range = pkg[field]?.[name];
  if (typeof range !== 'string' || !range.trim() || !semver.validRange(range))
    throw new Unavailable(`Check ${label(pkg)} manually for ${name}`);
  return range;
}

// Check every stable parent from the audited version onwards. A sibling release
// or a newer dist-tag may target a different dependency line.
async function override(releases, parent, since, via, child, floor) {
  const parents = await releases(parent, `>=${since}`);
  for (const pkg of parents) {
    const candidates = via ? await releases(via, dependency(pkg, via)) : [pkg];
    for (const source of candidates) {
      const range = dependency(source, child);
      const min = semver.minVersion(range);
      if (!min || semver.lt(min, floor)) continue;
      const [target] = await releases(child, range);
      if (target) return [pkg, ...(via ? [source] : []), target].map(label).join(' → ');
    }
  }
}

async function prisma(releases) {
  const cli = await releases('prisma', '8.x');
  const clients = await releases('@prisma/client', '8.x');
  const adapters = await releases('@prisma/adapter-better-sqlite3', '8.x');
  const sqlite = await releases('better-sqlite3', '13.x');
  for (const { version } of cli) {
    const adapter = adapters.find((pkg) => pkg.version === version);
    if (!adapter || !clients.some((pkg) => pkg.version === version)) continue;
    const range = dependency(adapter, 'better-sqlite3');
    const native = sqlite.find((pkg) => semver.satisfies(pkg.version, range));
    if (native) return `Prisma CLI, client and adapter ${version} with ${label(native)}`;
  }
}

async function typescript(releases, request) {
  const compilers = await releases('typescript', '^7.1.0');
  const linters = await releases('typescript-eslint', '>=8.74.0');
  for (const compiler of compilers) {
    const linter = linters.find((pkg) =>
      semver.satisfies(compiler.version, dependency(pkg, 'typescript', 'peerDependencies')),
    );
    if (!linter) continue;
    const manifest = await metadata(`typescript/${compiler.version}`, request);
    if (manifest?.name !== 'typescript' || manifest.version !== compiler.version || !manifest.exports)
      throw new Unavailable(`Cannot verify exports for ${label(compiler)}`);
    const sync = manifest.exports['./sync'];
    if (sync === undefined || sync === null) continue;
    if (typeof sync !== 'string' || !sync.startsWith('./'))
      throw new Unavailable(`Cannot resolve the sync API for ${label(compiler)}`);
    return `${label(compiler)} (sync API) with ${label(linter)}`;
  }
}

const checks = {
  minimatch: {
    task: 'B-22',
    check: (releases) =>
      override(releases, 'archiver', '8.0.0', 'readdir-glob', 'minimatch', '11.0.1'),
    next: 'Check the backend lockfile, audits and backup export on a copy.',
  },
  glob: {
    task: 'B-22',
    check: (releases) => override(releases, 'workbox-build', '7.4.1', null, 'glob', '14.0.4'),
    next: 'Check vite-plugin-pwa, frontend audits and precache contents on a copy.',
  },
  effect: {
    task: 'B-22 (B-24)',
    check: (releases) =>
      override(releases, 'prisma', '7.10.1', '@prisma/config', 'effect', '3.22.1'),
    next: 'Check the bundled Prisma CLI, audits and migrations separately.',
  },
  prisma: {
    task: 'D-47',
    check: prisma,
    next: 'Get human approval before resuming. Check the migration guide and a single native module.',
  },
  typescript: {
    task: 'F-07',
    check: typescript,
    next: 'Verify the compiler API and typed linting in both packages.',
  },
};

export async function watch(previous = {}, request = fetch) {
  const releases = registry(request);
  const state = {};
  const messages = [];
  for (const [name, { task, check, next }] of Object.entries(checks)) {
    // The initial reference is the blocked condition in the plan.
    const last = previous[name] ?? false;
    const title = `${task} · ${name}`;
    try {
      const current = (await check(releases, request)) ?? false;
      state[name] = current;
      if (Boolean(last) === Boolean(current)) continue;
      const change = current ? `Candidate found — ${current}` : `No longer confirmed — ${last}`;
      messages.push(`${title} — ${change}. ${next}`);
    } catch (error) {
      if (!(error instanceof Unavailable)) throw error;
      state[name] = last;
      messages.push(`${title} — Verification unavailable. ${error.message}. Retry before resuming.`);
    }
  }
  return { state, messages };
}

export async function runWatch(directory, request = fetch) {
  const history = join(directory, 'dependency-watch.json');
  let previous;
  if (existsSync(history)) {
    previous = JSON.parse(readFileSync(history, 'utf8'));
    for (const key of Object.keys(checks)) {
      const value = previous?.[key];
      if (value !== false && !(typeof value === 'string' && value.length > 0))
        throw new Error('Invalid watch history');
    }
  }
  const { state, messages } = await watch(previous, request);
  writeFileSync(history, JSON.stringify(state, null, 2) + '\n');
  return messages;
}

if (import.meta.main) {
  if (process.argv.length !== 3) throw new Error('Usage: dependency-watch.mjs <state directory>');
  for (const message of await runWatch(process.argv[2])) console.log(`- ${message}`);
}
