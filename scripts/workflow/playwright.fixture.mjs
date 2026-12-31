// Offline stand-in for the parts of npm and Playwright that verify relies on. It only writes inside
// the sandbox of a test. Usage from a stub: node playwright.fixture.mjs ci|install|launch
import { execFileSync } from 'node:child_process';
import {
  accessSync,
  appendFileSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

export const double = import.meta.filename;
export const pinned = {
  version: '1.65.1',
  browsers: [
    { name: 'chromium', revision: '1255' },
    { name: 'ffmpeg', revision: '1013' },
    { name: 'chromium_headless_shell', revision: '1255' },
  ],
};
export const componentsOf = ({ browsers }) =>
  browsers.map(({ name, revision }) => `${name}-${revision}`);

const { BROWSER_CALLS, INSTALL_FAILURE, PLAYWRIGHT_BROWSERS_PATH, PLAYWRIGHT_SKIP_BROWSER_GC } =
  process.env;
const record = (...fields) => {
  if (BROWSER_CALLS) appendFileSync(BROWSER_CALLS, JSON.stringify(fields) + '\n');
};

/** Like `npm ci`, replaces node_modules with what the lock (here pinned.json) asks for. */
function ci() {
  const { version, browsers } = JSON.parse(readFileSync('pinned.json', 'utf8'));
  rmSync('node_modules', { recursive: true, force: true });
  mkdirSync('node_modules/playwright-core', { recursive: true });
  writeFileSync('node_modules/playwright-core/package.json', JSON.stringify({ version }));
  writeFileSync('node_modules/playwright-core/browsers.json', JSON.stringify({ browsers }));
}

function registryOf(core) {
  if (PLAYWRIGHT_BROWSERS_PATH === '0') return join(core, '.local-browsers');
  if (!PLAYWRIGHT_BROWSERS_PATH) throw new Error('The shared cache would be used');
  return PLAYWRIGHT_BROWSERS_PATH;
}

const componentsIn = (core) =>
  componentsOf(JSON.parse(readFileSync(join(core, 'browsers.json'), 'utf8')));

/** Like Playwright 1.65.1, trusts the marker alone and writes metadata even without a transfer. */
function install() {
  const core = join(process.cwd(), 'node_modules/playwright-core');
  const registry = registryOf(core);
  record('install', registry, PLAYWRIGHT_SKIP_BROWSER_GC);
  if (INSTALL_FAILURE === 'silent') return;
  mkdirSync(join(registry, '.links'), { recursive: true });
  writeFileSync(join(registry, '.links/package'), core);
  for (const component of componentsIn(core)) {
    const dir = join(registry, component);
    if (existsSync(join(dir, 'INSTALLATION_COMPLETE'))) continue;
    if (INSTALL_FAILURE === 'download') process.exit(1);
    record('transfer', component);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, 'Versions/159'), { recursive: true });
    const mode = INSTALL_FAILURE === 'unusable' ? 0o644 : 0o755;
    writeFileSync(join(dir, 'run'), `#!/bin/sh\necho ${component}\n`, { mode });
    writeFileSync(join(dir, 'Versions/159/helper'), '#!/bin/sh\n', { mode });
    writeFileSync(join(dir, 'Versions/159/library'), 'library');
    // The macOS framework reaches its files through such a chain of relative links
    symlinkSync('159', join(dir, 'Versions/Current'));
    symlinkSync('Versions/Current/library', join(dir, 'library'));
    if (INSTALL_FAILURE === 'partial') process.exit(1);
    writeFileSync(join(dir, 'INSTALLATION_COMPLETE'), '');
  }
  if (INSTALL_FAILURE === 'late') process.exit(1);
}

function launch() {
  const core = join(process.cwd(), 'e2e/node_modules/playwright-core');
  const registry = registryOf(core);
  for (const component of componentsIn(core)) {
    const file = join(registry, component, 'run');
    accessSync(file, constants.X_OK);
    writeFileSync(join(registry, component, 'DEPENDENCIES_VALIDATED'), '');
    record('launch', file, execFileSync(file, { encoding: 'utf8' }).trim());
  }
}

if (import.meta.main) ({ ci, install, launch })[process.argv[2]]();
