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
    if (!entries.length) throw new Unavailable(`Invalid npm metadata for ${name}`);
    return entries.sort(([a], [b]) => semver.rcompare(a, b));
  }

  // A missing field in one release leaves the answer uncertain only if no
  // other stable release proves compatibility.
  return async function find(name, range, inspect = (pkg) => pkg) {
    if (!cache.has(name)) cache.set(name, stable(name));
    let missing;
    for (const [version, pkg] of await cache.get(name)) {
      if (!semver.satisfies(version, range)) continue;
      try {
        if (pkg?.version !== version || pkg.name !== name)
          throw new Unavailable(`Invalid npm metadata for ${name}@${version}`);
        const match = await inspect(pkg);
        if (match) return match;
      } catch (error) {
        if (!(error instanceof Unavailable)) throw error;
        missing ??= error;
      }
    }
    if (missing) throw missing;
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

// A release of `child` satisfying what `source` declares, once the declared
// lower bound reaches the floor that makes the override unnecessary.
async function fixed(find, source, child, floor, field) {
  const range = dependency(source, child, field);
  const min = semver.minVersion(range);
  if (min && semver.gte(min, floor)) return find(child, range);
}

async function override(find, parent, since, via, child, floor) {
  return find(parent, `>=${since}`, async (pkg) => {
    async function check(source) {
      const target = await fixed(find, source, child, floor);
      if (target) return [pkg, ...(via ? [source] : []), target].map(label).join(' → ');
    }
    return via ? find(via, dependency(pkg, via), check) : check(pkg);
  });
}

// Unlike the other overrides, this one is also unnecessary once Prisma drops
// the dependency, so an absent entry must be told apart from unreadable data.
async function mysql2(find) {
  return find('prisma', '>=7.10.1', async (pkg) => {
    const unreadable = (field) => {
      const list = pkg[field];
      return typeof list !== 'object' || list === null || Array.isArray(list);
    };
    // A removal is only confirmed by a readable `dependencies` object. The
    // other two lists may be absent, but must be objects when present.
    const optional = ['optionalDependencies', 'peerDependencies'];
    if (unreadable('dependencies') || optional.some((f) => pkg[f] !== undefined && unreadable(f)))
      throw new Unavailable(`Check ${label(pkg)} manually for mysql2`);
    const field = ['optionalDependencies', 'dependencies', 'peerDependencies'].find(
      (name) => pkg[name] && Object.hasOwn(pkg[name], 'mysql2'),
    );
    if (!field) return `${label(pkg)} no longer depends on mysql2`;
    const target = await fixed(find, pkg, 'mysql2', '3.25.0', field);
    if (target) return [pkg, target].map(label).join(' → ');
  });
}

async function prisma(find) {
  return find('prisma', '8.x', async ({ version }) => {
    const client = await find('@prisma/client', version);
    if (!client) return;
    const adapter = await find('@prisma/adapter-better-sqlite3', version);
    if (!adapter) return;
    const native = await find('better-sqlite3', dependency(adapter, 'better-sqlite3'));
    if (native) return `Prisma CLI, client and adapter ${version} with ${label(native)}`;
  });
}

async function typescript(find, request) {
  return find('typescript', '^7.1.0', async (compiler) => {
    const linter = await find('typescript-eslint', '>=8.74.0', (pkg) => {
      const peer = dependency(pkg, 'typescript', 'peerDependencies');
      if (semver.satisfies(compiler.version, peer)) return pkg;
    });
    if (!linter) return;
    const manifest = await metadata(`typescript/${compiler.version}`, request);
    if (manifest?.name !== 'typescript' || manifest.version !== compiler.version || !manifest.exports)
      throw new Unavailable(`Cannot verify exports for ${label(compiler)}`);
    const sync = manifest.exports['./sync'];
    if (sync === undefined || sync === null) return;
    if (typeof sync !== 'string' || !sync.startsWith('./'))
      throw new Unavailable(`Cannot resolve the sync API for ${label(compiler)}`);
    return `${label(compiler)} (sync API) with ${label(linter)}`;
  });
}

const checks = {
  minimatch: {
    task: 'B-22',
    check: (find) =>
      override(find, 'archiver', '8.0.0', 'readdir-glob', 'minimatch', '11.0.1'),
    next: 'Check the backend lockfile, audits and backup export on a copy.',
  },
  glob: {
    task: 'B-22',
    check: (find) => override(find, 'workbox-build', '7.4.1', null, 'glob', '14.0.4'),
    next: 'Check vite-plugin-pwa, frontend audits and precache contents on a copy.',
  },
  effect: {
    task: 'B-22 (B-24)',
    check: (find) =>
      override(find, 'prisma', '7.10.1', '@prisma/config', 'effect', '3.22.1'),
    next: 'Check the bundled Prisma CLI, audits and migrations separately.',
  },
  mysql2: {
    task: 'B-28',
    check: mysql2,
    next: 'Before any removal, check the tree and audits on a copy, then the Prisma CLI and migrations, then the prisma:mysql2 prune in backend/Dockerfile.',
    // Histories written before this condition have no value for it.
    addedLater: true,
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
  const find = registry(request);
  const state = {};
  const messages = [];
  for (const [name, { task, check, next }] of Object.entries(checks)) {
    // The initial reference is the blocked condition in the plan.
    const last = previous[name] ?? false;
    const title = `${task} · ${name}`;
    try {
      const current = (await check(find, request)) ?? false;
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
    for (const [key, { addedLater }] of Object.entries(checks)) {
      const value = previous?.[key];
      if (addedLater && value === undefined) continue;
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
