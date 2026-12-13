import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { imageReport, npmSummary } from './security.mjs';

const cli = fileURLToPath(new URL('./security.mjs', import.meta.url));
const today = '2026-12-13';
const advisory = 'GHSA-test-only-0001';
const dependency = '@example/private';
const entry = {
  package: 'backend',
  scope: 'production',
  dependency,
  advisory,
  owner: 'Example owner',
  reason: 'Private review',
  expires: '2026-12-14',
};

function audit(...names) {
  const vulnerabilities = {};
  for (const name of names) {
    const via = { name, url: 'https://example.test/' + advisory, title: 'Private title' };
    vulnerabilities[name] = { via: [via, via] };
  }
  return { auditReportVersion: 2, vulnerabilities };
}

function alert(path, name = dependency) {
  return {
    state: 'open',
    dependency: { package: { name, ecosystem: 'npm' }, manifest_path: path },
    security_advisory: { ghsa_id: advisory },
  };
}

const sample = {
  pkg: 'backend',
  today,
  full: audit(dependency),
  production: audit(dependency),
  before: { packages: { '': {}, 'node_modules/existing': {} } },
  after: {
    packages: {
      '': {},
      'node_modules/existing': {},
      ['node_modules/existing/node_modules/' + dependency]: {},
    },
  },
  alerts: [[alert('/backend/package-lock.json')], [alert('frontend/package.json', 'other')]],
};

describe('npm summaries', () => {
  it('keeps the same advisory in different package scopes and compares all pages by dependency', () => {
    const full = audit(dependency, 'other');
    full.vulnerabilities.transitive = { via: ['other'] };
    assert.deepEqual(npmSummary({ ...sample, full }), {
      full: 2,
      production: 1,
      development: 1,
      added: 1,
      onAdditions: 1,
      alsoDependabot: 1,
      dependabotOnly: 0,
      excepted: 0,
    });
    const frontend = { ...sample, pkg: 'frontend', production: audit() };
    assert.deepEqual(npmSummary(frontend), {
      full: 1,
      production: 0,
      development: 1,
      added: 1,
      onAdditions: 1,
      alsoDependabot: 0,
      dependabotOnly: 1,
      excepted: 0,
    });
    assert.equal(npmSummary({ ...frontend, full }).alsoDependabot, 1);
  });

  it('distinguishes empty reports, missing results, bad formats and inconsistent scopes', () => {
    const empty = { ...sample, pkg: 'e2e', full: audit(), production: audit(), alerts: [[]] };
    assert.deepEqual(npmSummary(empty), {
      full: 0,
      production: 0,
      development: 0,
      added: 1,
      onAdditions: 0,
      alsoDependabot: 0,
      dependabotOnly: 0,
      excepted: 0,
    });
    for (const full of [null, {}, { ...audit(), error: {} }, { ...audit(), vulnerabilities: [] }]) {
      const row = npmSummary({ ...sample, full });
      assert.equal(row.production, 1);
      assert.equal(row.full, null);
      assert.equal(row.development, null);
      assert.equal(row.alsoDependabot, null);
    }
    assert.equal(npmSummary({ ...sample, production: null }).development, null);
    assert.equal(npmSummary({ ...sample, full: audit() }).development, null);
    assert.equal(npmSummary({ ...sample, before: null }).onAdditions, null);
    for (const alerts of [null, [], [[], {}], [[{}]]]) {
      assert.equal(npmSummary({ ...sample, alerts }).alsoDependabot, null);
    }
  });

  it('honors only complete, unexpired exceptions for the matching scope', () => {
    const row = (changes) => npmSummary({ ...sample, exceptions: [{ ...entry, ...changes }] });
    assert.equal(row().excepted, 1);
    assert.equal(row().production, 0);
    assert.equal(row().dependabotOnly, 0);
    for (const change of [
      { expires: today },
      { expires: '2026-12-12' },
      { expires: '2027-02-29' },
      { owner: '' },
      { reason: '  ' },
      { package: 'e2e' },
      { scope: 'development' },
      { dependency: 'other' },
      { advisory: 'GHSA-other' },
    ])
      assert.equal(row(change).production, 1);
  });

  it('reports all packages when tools are missing without printing tool errors', () => {
    const result = spawnSync(process.execPath, [cli, 'npm'], {
      env: { PATH: '' },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    for (const pkg of ['backend', 'frontend', 'e2e']) {
      assert.ok(result.stdout.includes('| ' + pkg + ' | unavailable | unavailable |'));
    }
  });
});

const digest = 'sha256:' + 'a'.repeat(64);
const source = {
  type: 'image',
  target: { manifestDigest: digest, os: 'linux', architecture: 'amd64' },
};
const image = { pkg: 'backend', platform: 'linux/amd64', digest, today };
const match = { artifact: { name: dependency }, vulnerability: { id: advisory } };

describe('local test images', () => {
  it('uses only a local archive and hides scanner output in an offline CLI simulation', () => {
    using bin = mkdtempDisposableSync(join(tmpdir(), 'carta.'));
    const scan = JSON.stringify({ source, matches: [match] });
    writeFileSync(
      join(bin.path, 'grype'),
      [
        '#!/bin/sh',
        'test "$*" = "--from oci-archive test.tar -q -o json" || exit 1',
        'echo "private warning" >&2',
        "echo '" + scan + "'",
      ].join('\n'),
      { mode: 0o700 },
    );
    const result = spawnSync(
      process.execPath,
      [cli, 'image', 'backend', 'linux/amd64', digest, 'test.tar'],
      { env: { PATH: bin.path }, encoding: 'utf8' },
    );
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    assert.equal(
      result.stdout.trim(),
      'backend · linux/amd64 · ' + digest + ' · 1 findings · 0 excepted',
    );
  });

  it('reports a checked identity and restores findings as soon as exceptions expire', () => {
    const scan = { source, matches: [match, match] };
    const report = (expires) =>
      imageReport({
        ...image,
        scan,
        exceptions: [{ ...entry, scope: 'image/linux/amd64', expires }],
      });
    const label = 'backend · linux/amd64 · ' + digest;
    assert.equal(report(entry.expires), label + ' · 0 findings · 1 excepted');
    assert.equal(report(today), label + ' · 1 findings · 0 excepted');
    assert.equal(
      imageReport({ ...image, scan: { source, matches: [] } }),
      label + ' · 0 findings · 0 excepted',
    );
  });

  it('marks a missing tool, invalid report, digest or platform mismatch as unavailable', () => {
    for (const scan of [null, {}, { source }, { source, matches: [{}] }]) {
      assert.match(imageReport({ ...image, scan }), /unavailable/);
    }
    const scan = { source, matches: [] };
    assert.match(imageReport({ ...image, scan, platform: 'linux/arm64' }), /unavailable/);
    assert.match(
      imageReport({ ...image, scan, digest: 'sha256:' + 'b'.repeat(64) }),
      /unavailable/,
    );
    const result = spawnSync(
      process.execPath,
      [cli, 'image', 'backend', 'linux/amd64', digest, 'test.tar'],
      { env: { PATH: '' }, encoding: 'utf8' },
    );
    assert.equal(result.status, 0);
    assert.match(result.stdout, /scan unavailable/);
    assert.equal(result.stderr, '');
  });
});

describe('monitoring workflows', () => {
  const workflow = (name) =>
    readFileSync(new URL('../workflows/' + name + '.yml', import.meta.url), 'utf8');
  const security = workflow('security');
  const release = workflow('release');
  const scan = release.split('\n  security:\n')[1].split('\n  images:\n')[0];

  it('keeps blocking production audits and isolates Dependabot access from PRs', () => {
    assert.equal(workflow('ci').match(/npm audit --omit=dev --audit-level=high/g).length, 2);
    assert.doesNotMatch(security, /pull_request_target|secrets\.|: write|upload-artifact/);
    const [pr, trusted] = security.split('\n  comparison:\n');
    assert.doesNotMatch(pr, /github\.token|vulnerability-alerts/);
    assert.match(
      trusted,
      /if: github\.ref == 'refs\/heads\/main' && \(github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch'\)/,
    );
    assert.match(trusted, /vulnerability-alerts: read/);
    assert.match(trusted, /gh api --paginate --slurp/);
  });

  it('pins actions and exports only an OCI archive before the existing publication job', () => {
    for (const action of (security + scan).matchAll(/uses: (\S+)/g)) {
      assert.match(action[1], /@[a-f0-9]{40}$/);
    }
    assert.match(scan, /continue-on-error: true/);
    assert.match(scan, /push: false/);
    assert.match(scan, /outputs: type=oci,dest=/);
    assert.match(scan, /DOCKER_BUILD_RECORD_UPLOAD: false/);
    assert.doesNotMatch(
      scan,
      /push: true|docker push|login-action|: write|secrets\.|upload-artifact|cache-to:/,
    );
    assert.match(release, /needs: \[verify, ci, smoke, security\]/);
    assert.equal(release.match(/push: true/g).length, 1);
  });
});
