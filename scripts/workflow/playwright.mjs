import { createHash } from 'node:crypto';
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  readSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import { basename, join, posix, relative } from 'node:path';

const container = 'e2e/.playwright-browsers';
// Playwright rewrites these even when it downloads nothing: only their type is checked.
const metadata = /^(\.links|__dirlock)(\/|$)|^[^/]+\/DEPENDENCIES_VALIDATED$/;
// Another directory, mirror or platform would escape the checks below.
const redirection =
  /^(npm_\w+_)?playwright_(browsers_path|(\w+_)?download_host|host_platform_override)$/i;

/** `verify` chooses the browsers of its commands, whatever the calling shell exports. */
export function isolateBrowsers(env) {
  for (const name of Object.keys(env)) if (redirection.test(name)) delete env[name];
  env.PLAYWRIGHT_BROWSERS_PATH = '0';
  env.PLAYWRIGHT_SKIP_BROWSER_GC = '1';
}

/** lstat never follows: a link to a third party is refused before anything there is read. */
function ownDirectory(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat && (!stat.isDirectory() || stat.uid !== process.getuid()))
    throw new Error(`${basename(path)} is not a directory of this worktree`);
  return stat;
}

function hashFile(path, expected, buffer) {
  const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const { ino, dev, nlink } = fstatSync(file);
    if (ino !== expected.ino || dev !== expected.dev || nlink !== 1)
      throw new Error('a file was replaced during the check');
    const hash = createHash('sha256');
    for (let read; (read = readSync(file, buffer)); ) hash.update(buffer.subarray(0, read));
    return hash.digest('hex');
  } finally {
    closeSync(file);
  }
}

/** Only leading `..`, then names checked in turn: a chain of links cannot leave its component. */
function checkLink(entry, target) {
  const [component] = entry.split('/');
  const path = posix.join(posix.dirname(entry), target);
  const segments = target.split('/');
  const climbsLater = segments.slice(segments.findIndex((name) => name !== '..')).includes('..');
  const inside = path === component || path.startsWith(`${component}/`);
  if (entry === component || posix.isAbsolute(target) || climbsLater || !inside)
    throw new Error(`${entry} links outside its component`);
}

/** Digest of names, types, modes, links and contents. Throws unless every component is complete. */
export function fingerprint(registry) {
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const digest = createHash('sha256');
  const complete = new Set();
  const executable = new Set();
  const components = [];
  let files = 0;
  let bytes = 0;

  function inspect(entry) {
    const path = join(registry, entry);
    const stat = lstatSync(path);
    const [component] = entry.split('/');
    const isMetadata = metadata.test(entry);
    if (stat.uid !== process.getuid()) throw new Error(`${entry} belongs to another user`);
    let content = '';
    if (stat.isSymbolicLink() && !isMetadata) {
      content = readlinkSync(path);
      checkLink(entry, content);
    } else if (stat.isFile() && entry !== component) {
      // A second name could belong to another worktree or to a shared cache
      if (stat.nlink !== 1) throw new Error(`${entry} is shared through a hard link`);
      if (!isMetadata) {
        content = hashFile(path, stat, buffer);
        files += 1;
        bytes += stat.size;
      }
      if (entry === `${component}/INSTALLATION_COMPLETE`) complete.add(component);
      if (stat.mode & constants.S_IXUSR) executable.add(component);
    } else if (!stat.isDirectory()) {
      throw new Error(`${entry} has an unexpected type`);
    }
    if (!isMetadata) digest.update(JSON.stringify([entry, stat.mode, content]));
    if (stat.isDirectory()) walk(entry);
  }
  function walk(dir) {
    for (const name of readdirSync(join(registry, dir)).sort()) {
      const entry = posix.join(dir, name);
      if (!dir && !metadata.test(name)) components.push(name);
      inspect(entry);
    }
  }

  walk('');
  if (!components.length) throw new Error('no browser is installed');
  for (const name of components) {
    if (!complete.has(name) || !executable.has(name)) throw new Error(`${name} is incomplete`);
  }
  return { digest: digest.digest('hex'), files, bytes };
}

/** What makes the pinned Playwright pick its components, and the host pick their binaries. */
export function identity(root, host = os) {
  for (const dir of ['e2e/node_modules', 'e2e/node_modules/playwright-core']) {
    if (!ownDirectory(join(root, dir))) throw new Error(`Missing ${dir} after npm ci`);
  }
  const core = join(root, 'e2e/node_modules/playwright-core');
  const hash = createHash('sha256');
  const distribution = '/etc/os-release';
  const system = [host.platform(), host.arch(), host.release(), host.cpus()[0]?.model];
  if (host.platform() === 'linux' && existsSync(distribution))
    system.push(readFileSync(distribution, 'utf8'));
  hash.update(JSON.stringify(system));
  for (const name of ['package.json', 'browsers.json']) hash.update(readFileSync(join(core, name)));
  return hash.digest('hex').slice(0, 16);
}

/**
 * Browsers kept between two runs in this worktree, outside the node_modules `npm ci` replaces.
 * Playwright trusts a marker file alone, so a directory is handed back to it only if its content
 * still matches the receipt written after its own installation here. Anything else is left in
 * place, unused, and the installation starts again in a new directory.
 */
export function verifiedBrowsers(checkout, { host = os, log = console.error } = {}) {
  const root = realpathSync(checkout);
  const home = join(root, container);
  let registry;
  let receipt;

  function checkPerimeter() {
    if (!ownDirectory(join(root, 'e2e'))) throw new Error('Missing e2e directory');
    ownDirectory(join(root, 'e2e/node_modules'));
    const stat = ownDirectory(home);
    if (stat && stat.mode & 0o022) throw new Error(`${container} is writable by other users`);
  }

  function inspect(dir) {
    const started = performance.now();
    // The path and inode tie the receipt to this directory: a copy brought from elsewhere differs
    const { ino } = ownDirectory(dir) ?? {};
    if (!ino) throw new Error('the directory is missing');
    const { digest, files, bytes } = fingerprint(dir);
    const time = Math.round(performance.now() - started);
    const size = (bytes / 1024 ** 2).toFixed(1);
    log(`[browsers] ${relative(root, dir)}: ${files} files, ${size} MiB, checked in ${time} ms`);
    return JSON.stringify({ path: dir, ino, digest });
  }

  function matches(dir) {
    const file = `${dir}.json`;
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1) throw new Error('its receipt is not a private file');
    const recorded = readFileSync(file, 'utf8');
    if (inspect(dir) !== recorded) throw new Error('its content differs from its receipt');
    return recorded;
  }

  function select() {
    checkPerimeter();
    const key = identity(root, host);
    if (!ownDirectory(home)) mkdirSync(home, { mode: 0o700 });
    for (const name of readdirSync(home).sort()) {
      if (!name.startsWith(`${key}-`) || !name.endsWith('.json')) continue;
      const dir = join(home, name.slice(0, -'.json'.length));
      try {
        receipt = matches(dir);
        registry = dir;
        log(`[browsers] Reusing ${relative(root, dir)}`);
        return;
      } catch (error) {
        log(`[browsers] Leaving ${relative(root, dir)} unused: ${error.message}`);
      }
    }
    receipt = undefined;
    registry = mkdtempSync(join(home, `${key}-`));
    log(`[browsers] Installing in ${relative(root, registry)}`);
  }

  function confirm() {
    checkPerimeter();
    if (!registry) throw new Error('No verified browser installation to launch');
    if (inspect(registry) !== receipt)
      throw new Error('The browsers changed since their installation was checked. Run again.');
  }

  checkPerimeter();
  return {
    /** Checks what `command` is about to use. Returns the check to run after it, if any. */
    prepare({ cwd, argv }, env) {
      const line = `${cwd} ${argv.join(' ')}`;
      if (line === 'e2e npm ci') checkPerimeter();
      if (line === '. node scripts/test-stack/run.mjs e2e') confirm();
      if (line !== 'e2e npx playwright install chromium') return undefined;
      select();
      // The commands that follow, up to the launcher, keep the same absolute path
      env.PLAYWRIGHT_BROWSERS_PATH = registry;
      if (receipt) return undefined;
      return () => {
        receipt = inspect(registry);
        // Written last: an interrupted installation has no receipt and is never reused
        writeFileSync(`${registry}.json`, receipt, { flag: 'wx', mode: 0o600 });
      };
    },
  };
}
