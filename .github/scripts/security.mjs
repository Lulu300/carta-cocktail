// Security reports only expose counts and verified build identities. Keep tool
// output, including parse errors and private exception records, off the console.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const packages = ['backend', 'frontend', 'e2e'];
const unavailable = 'unavailable';

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function runJson(command, args, timeout = 45_000) {
  const { status, stdout } = spawnSync(command, args, {
    encoding: 'utf8',
    timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (status !== 0) return null;
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

function key(dependency, advisory) {
  return JSON.stringify([dependency, advisory]);
}

function exceptionsFor(exceptions, pkg, scope, today) {
  const ignored = new Set();
  for (const entry of Array.isArray(exceptions) ? exceptions : []) {
    if (entry?.package !== pkg || entry.scope !== scope) continue;
    const { dependency, advisory, owner, reason, expires } = entry;
    if (![dependency, advisory, owner, reason].every((v) => typeof v === 'string' && v.trim())) {
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expires) || expires <= today) continue;
    const date = new Date(expires);
    if (!Number.isNaN(date.valueOf()) && date.toISOString().startsWith(expires)) {
      ignored.add(key(dependency, advisory));
    }
  }
  return ignored;
}

function npmFindings(report) {
  const vulnerabilities = report?.vulnerabilities;
  if (
    report?.auditReportVersion !== 2 ||
    report.error ||
    !vulnerabilities ||
    typeof vulnerabilities !== 'object' ||
    Array.isArray(vulnerabilities)
  ) {
    return null;
  }
  const findings = new Map();
  for (const item of Object.values(vulnerabilities)) {
    if (!Array.isArray(item?.via)) return null;
    for (const via of item.via) {
      // Strings reference a transitive cause recorded under its own dependency.
      if (typeof via === 'string') continue;
      const ghsa = via?.url?.match?.(/GHSA-[\w-]+/i)?.[0];
      const id = ghsa || (via?.source && 'npm:' + via.source);
      if (!id || !via.name) return null;
      findings.set(key(via.name, id), via.name);
    }
  }
  if (!findings.size && Object.keys(vulnerabilities).length) return null;
  return findings;
}

function dependabotFindings(pages, pkg) {
  // gh api --paginate --slurp returns one array per page, including [[]] for no alerts.
  if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray)) return null;
  const findings = new Set();
  for (const alert of pages.flat()) {
    const dependency = alert?.dependency;
    const advisory = alert?.security_advisory?.ghsa_id;
    if (
      typeof dependency?.manifest_path !== 'string' ||
      !dependency.package?.name ||
      !dependency.package.ecosystem ||
      !alert.state ||
      !advisory
    ) {
      return null;
    }
    const path = dependency.manifest_path.replace(/^\//, '');
    if (
      alert.state === 'open' &&
      dependency.package.ecosystem === 'npm' &&
      [pkg + '/package.json', pkg + '/package-lock.json'].includes(path)
    ) {
      findings.add(key(dependency.package.name, advisory));
    }
  }
  return findings;
}

function lockNames(lock) {
  if (!lock?.packages?.['']) return null;
  return new Set(
    Object.keys(lock.packages)
      .filter(Boolean)
      .map((path) => {
        return lock.packages[path]?.name ?? path.split('node_modules/').at(-1);
      }),
  );
}

export function npmSummary({ pkg, full, production, before, after, alerts, exceptions, today }) {
  const all = npmFindings(full);
  const prod = npmFindings(production);
  const known = dependabotFindings(alerts, pkg);
  const previous = lockNames(before);
  const current = lockNames(after);
  const added = previous && current && current.difference(previous);
  // Never label an advisory as development-only after a partial or inconsistent audit.
  const comparable = all && prod && new Set(prod.keys()).isSubsetOf(all);
  const prodExceptions = exceptionsFor(exceptions, pkg, 'production', today);
  const devExceptions = exceptionsFor(exceptions, pkg, 'development', today);
  const active = all && new Set(all.keys());
  if (comparable) {
    for (const id of active) {
      if ((prod.has(id) ? prodExceptions : devExceptions).has(id)) active.delete(id);
    }
  }
  const prodCount = prod && new Set(prod.keys()).difference(prodExceptions).size;
  return {
    full: active?.size ?? null,
    production: prodCount,
    development: comparable ? active.size - prodCount : null,
    added: added?.size ?? null,
    onAdditions: active && added && [...active].filter((id) => added.has(all.get(id))).length,
    alsoDependabot: active && known && active.intersection(known).size,
    dependabotOnly: all && known && known.difference(all).size,
    excepted: comparable ? all.size - active.size : null,
  };
}

function npmReport(alerts, exceptions, today) {
  console.log('## npm monitoring (informational)\n');
  console.log(
    '| Package | Full | Production | Development only | Added names | Findings on additions | Also in Dependabot | Dependabot only | Excepted |',
  );
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const pkg of packages) {
    const audit = (scope) =>
      runJson('npm', [
        '--prefix',
        pkg,
        'audit',
        '--package-lock-only',
        '--ignore-scripts',
        '--audit-level=none',
        '--json',
        scope,
      ]);
    const path = pkg + '/package-lock.json';
    const summary = npmSummary({
      pkg,
      full: audit('--include=dev'),
      production: audit('--omit=dev'),
      before: runJson('git', ['show', 'HEAD^:' + path]),
      after: readJson(path),
      alerts,
      exceptions,
      today,
    });
    const row = Object.values(summary).map((n) => n ?? unavailable);
    console.log('| ' + [pkg, ...row].join(' | ') + ' |');
  }
  console.log(
    '\nAdded names compare lockfiles with the first parent. See `docs/agents/security.md` for triage.',
  );
}

export function imageReport({ pkg, platform, digest, scan, exceptions, today }) {
  if (
    !['backend', 'frontend'].includes(pkg) ||
    !/^linux\/(amd64|arm64)$/.test(platform) ||
    !/^sha256:[a-f0-9]{64}$/.test(digest)
  ) {
    return 'Test image identity unavailable.';
  }
  const label = [pkg, platform, digest].join(' · ');
  const target = scan?.source?.target;
  if (
    scan?.source?.type !== 'image' ||
    target?.manifestDigest !== digest ||
    target.os + '/' + target.architecture !== platform ||
    !Array.isArray(scan.matches)
  ) {
    return label + ' · scan unavailable';
  }
  const findings = new Set();
  for (const match of scan.matches) {
    if (!match?.artifact?.name || !match.vulnerability?.id) return label + ' · scan unavailable';
    findings.add(key(match.artifact.name, match.vulnerability.id));
  }
  const ignored = exceptionsFor(exceptions, pkg, 'image/' + platform, today);
  const active = findings.difference(ignored).size;
  return label + ' · ' + active + ' findings · ' + (findings.size - active) + ' excepted';
}

if (import.meta.main) {
  const [mode, pkg, platform, digest, archive] = process.argv.slice(2);
  const today = new Date().toISOString().slice(0, 10);
  const exceptions = readJson(process.env.SECURITY_EXCEPTIONS);
  if (mode === 'npm') {
    npmReport(readJson(process.env.DEPENDABOT_ALERTS), exceptions, today);
  } else if (mode === 'image') {
    const scan = runJson('grype', ['--from', 'oci-archive', archive, '-q', '-o', 'json'], 300_000);
    console.log(imageReport({ pkg, platform, digest, scan, exceptions, today }));
  } else {
    process.exitCode = 1;
  }
}
