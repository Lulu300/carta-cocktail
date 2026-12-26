import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { skipWithout } from './repository-fixture.mjs';
import { release } from './release-images.mjs';
import { chooseTags } from './release-tags.mjs';

const revision = 'a'.repeat(40);
const services = ['backend', 'frontend'];
const all = { latest: true, major: true, minor: true };
const none = { latest: false, major: false, minor: false };
const limits = (flags) => JSON.stringify(flags, (_, v) => (typeof v === 'boolean' ? String(v) : v));

// Generate distinct, content-addressed trees. Faults in a child normally
// propagate to the root, so a valid index hash alone cannot pass these tests.
function build(files, service, version, fault, sha = revision) {
  function store(data, kind = 'manifests') {
    const bytes = JSON.stringify(data, null, 2) + '\n';
    const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
    files.set(`${service}/${kind}/${digest}`, bytes);
    return { digest };
  }
  const manifests = [];
  const mediaType = 'application/vnd.oci.image.manifest.v1+json';
  const manifest = { mediaType, schemaVersion: 2 };
  function attest(image, broken) {
    const types = ['https://spdx.dev/Document', 'https://slsa.dev/provenance/v1'];
    if (broken('sbom')) types.shift();
    if (broken('provenance')) types.pop();
    const subject = [{ digest: { sha256: broken('subject') ? 'bad' : image.digest.slice(7) } }];
    const layers = types.map((predicateType) => ({
      ...store({ subject, predicateType, predicate: {} }, 'blobs'),
      mediaType: 'application/vnd.in-toto+json',
    }));
    return {
      ...store({ ...manifest, layers }),
      mediaType,
      platform: { os: 'unknown', architecture: 'unknown' },
      annotations: {
        'vnd.docker.reference.type': 'attestation-manifest',
        'vnd.docker.reference.digest': broken('link') ? 'bad' : image.digest,
      },
    };
  }

  for (const architecture of ['amd64', 'arm64']) {
    const broken = (name) => architecture === 'arm64' && fault === name;
    const platform = { os: 'linux', architecture };
    const Labels = {
      'org.opencontainers.image.title': service,
      'org.opencontainers.image.version': broken('version') ? '1.0.0' : version,
      'org.opencontainers.image.revision': broken('revision') ? 'b'.repeat(40) : sha,
    };
    const config = store({ ...platform, config: { Labels } }, 'blobs');
    const image = store({ ...manifest, config, layers: broken('empty') ? [] : [config] });
    if (broken('platform')) platform.architecture = 'amd64';
    if (broken('bytes')) files.set(service + '/blobs/' + config.digest, '{}');
    manifests.push({ ...image, mediaType, platform });
    manifests.push(attest(image, broken));
  }
  return store({
    schemaVersion: 2,
    mediaType: 'application/vnd.oci.image.index.v1+json',
    manifests,
  }).digest;
}

function registry(version = '1.15.1', fault, shared, sha = revision) {
  const files = shared?.files ?? new Map();
  const writes = [];
  const tags = shared?.tags ?? new Map();
  const tag = 'v' + version;
  tags.set(tag, sha);
  const env = {
    GITHUB_REPOSITORY: 'Test/App',
    GITHUB_REF_NAME: tag,
    REVISION: sha,
    GITHUB_ACTOR: 'actor',
    GH_TOKEN: 'fake',
    LIMITS: limits(all),
  };
  const state = { files, writes, tags, env };
  for (const service of services) {
    env[service.toUpperCase()] = build(
      files,
      service,
      version,
      service === 'frontend' && fault,
      sha,
    );
  }

  async function request(url, options) {
    if (url.startsWith('https://ghcr.io/token?')) {
      const scope = new URL(url).searchParams.get('scope');
      return Response.json({ token: scope });
    }
    const key = url.split('https://ghcr.io/v2/test/app/')[1];
    const [service] = key.split('/');
    const token = 'Bearer repository:test/app/' + service + ':pull';
    if (options.method === 'PUT') {
      assert.equal(options.headers.Authorization, token + ',push');
      assert.equal(options.headers['Content-Type'], 'application/vnd.oci.image.index.v1+json');
      assert.equal(options.headers['If-None-Match'], key.endsWith('/' + version) ? '*' : undefined);
      writes.push(key);
      if (state.fail === key) return new Response(null, { status: 500 });
      files.set(key, state.corrupt === key ? '{}' : options.body.toString());
      return new Response(null, { status: 201 });
    }
    if (state.deny) return new Response(null, { status: 403 });
    if (files.has(key)) {
      const headers = state.badHeader ? { 'Docker-Content-Digest': 'bad' } : {};
      return new Response(files.get(key), { headers });
    }
    const code = state.notFound ?? 'MANIFEST_UNKNOWN';
    return Response.json({ errors: [{ code }] }, { status: 404 });
  }

  const remote = () => [...tags].map(([ref, commit]) => commit + '\trefs/tags/' + ref).join('\n');
  state.run = (command, extra) => release(command, { ...env, ...extra }, request, remote);
  state.publish = async (order = services) => {
    for (const SERVICE of order) {
      const { digest: EXISTING } = await state.run('lookup', { SERVICE });
      const BUILT = EXISTING ? '' : env[SERVICE.toUpperCase()];
      const output = await state.run('publish', { SERVICE, EXISTING, BUILT });
      assert.equal(output[SERVICE], env[SERVICE.toUpperCase()]);
    }
  };
  return state;
}

for (const order of [services, services.toReversed()]) {
  test('promotes both exact indexes when ' + order[0] + ' finishes first', async () => {
    const r = registry();
    await r.publish(order);
    assert.deepEqual(
      r.writes,
      order.map((name) => name + '/manifests/1.15.1'),
    );
    const allowed = await r.run('promote');
    assert.deepEqual(allowed, all);
    assert.equal(r.writes.length, 8);
    for (const name of services) {
      const prefix = name + '/manifests/';
      for (const tag of ['1.15', '1', 'latest']) {
        assert.equal(r.files.get(prefix + tag), r.files.get(prefix + '1.15.1'));
      }
    }
    await r.publish();
    assert.deepEqual(await r.run('check', { LIMITS: limits(allowed) }), all);
    assert.equal(r.writes.length, 8);
  });
}

for (const [fault, pattern] of [
  ['empty', /Empty manifest/],
  ['platform', /Missing linux\/arm64/],
  ['version', /1\.0\.0/],
  ['revision', /bbbbbb/],
  ['bytes', /Digest mismatch/],
  ['link', /Missing attestations/],
  ['subject', /subject mismatch/],
  ['sbom', /Missing SBOM/],
  ['provenance', /Missing provenance/],
]) {
  test('no alias moves on bad frontend ' + fault, async () => {
    const r = registry('1.15.1', fault);
    await r.publish();
    await assert.rejects(r.run('promote'), pattern);
    assert.equal(r.writes.length, 2);
  });
}

test('missing build, failed publication, missing version or wrong digest stop promotion', async () => {
  const r = registry();
  await r.publish(['backend']);
  await assert.rejects(
    r.run('publish', { SERVICE: 'frontend', BUILT: '' }),
    /invalid image digest/,
  );
  r.fail = 'frontend/manifests/1.15.1';
  await assert.rejects(r.publish(['frontend']), /HTTP 500/);
  await assert.rejects(r.run('promote'), /HTTP 404/);
  r.fail = null;
  await r.publish();
  await assert.rejects(r.run('promote', { BACKEND: r.env.FRONTEND }), /Digest mismatch/);
  await assert.rejects(r.run('promote', { FRONTEND: '' }), /invalid image digest/);
  r.badHeader = true;
  await assert.rejects(r.run('promote'), /Invalid registry digest/);
  assert(r.writes.every((key) => key.endsWith('/1.15.1')));
});

test('refuses registry errors and versions that appeared during the build', async () => {
  const r = registry();
  r.deny = true;
  await assert.rejects(r.publish(), /HTTP 403/);
  r.deny = false;
  r.notFound = 'NAME_UNKNOWN';
  await assert.rejects(r.publish(), /NAME_UNKNOWN/);
  r.notFound = null;
  await r.publish();
  await assert.rejects(
    r.run('publish', { SERVICE: 'backend', BUILT: r.env.BACKEND }),
    /Version already exists/,
  );
  assert.equal(r.writes.length, 2);
});

test('a retry cannot replace a version that changed or vanished after lookup', async () => {
  const r = registry();
  await r.publish();
  const SERVICE = 'frontend';
  const { digest: EXISTING } = await r.run('lookup', { SERVICE });
  const ref = 'frontend/manifests/1.15.1';
  r.files.set(ref, '{}');
  await assert.rejects(r.run('publish', { SERVICE, EXISTING }), /Digest mismatch/);
  r.files.delete(ref);
  await assert.rejects(r.run('publish', { SERVICE, EXISTING }), /HTTP 404/);
  assert.equal(r.writes.length, 2);
});

test('validates pre-releases without moving any aliases or Latest', async () => {
  const r = registry('1.20.0-rc.3');
  r.files.set('backend/manifests/latest', '{}');
  r.files.set('frontend/manifests/1.20', '{}');
  await r.publish();
  assert.deepEqual(await r.run('promote'), none);
  assert.deepEqual(await r.run('check'), none);
  assert.equal(r.writes.length, 2);
});

test('a later publication narrows stale verify and announcement decisions on retry', async () => {
  const r = registry();
  await r.publish();
  const newer = registry('1.16.0', null, r);
  await newer.publish();
  await newer.run('promote');
  const allowed = await r.run('promote');
  assert.deepEqual(allowed, { ...none, minor: true });
  assert.deepEqual(r.writes.slice(2), ['backend/manifests/1.15', 'frontend/manifests/1.15']);
  const patch = registry('1.15.2', null, r);
  await patch.publish();
  await patch.run('promote');
  assert.deepEqual(await r.run('check', { LIMITS: limits(allowed) }), none);
  assert.deepEqual(await r.run('promote'), none);
  assert.equal(r.writes.length, 4);
  assert.deepEqual(await newer.run('check'), all);
  assert.deepEqual(await patch.run('check'), { ...none, minor: true });
});

test('a failed second write leaves a visible split and a retry repairs the pair', async () => {
  const r = registry();
  await r.publish();
  r.fail = 'frontend/manifests/1.15';
  await assert.rejects(r.run('promote'), /HTTP 500/);
  assert(r.files.has('backend/manifests/1.15'));
  assert(!r.files.has(r.fail));
  await assert.rejects(r.run('check'), /HTTP 404/);
  r.fail = null;
  await r.run('promote');
  assert.deepEqual(await r.run('check'), all);
  assert.equal(r.writes.filter((key) => key.endsWith('/1.15.1')).length, 2);
});

for (const command of ['promote', 'check']) {
  for (const retry of ['failed jobs', 'full run']) {
    test(`${command} blocks a split after a higher tag fails CI (${retry})`, async () => {
      const r = registry();
      await r.publish();
      r.fail = 'frontend/manifests/1.15';
      await assert.rejects(r.run('promote'), /HTTP 500/);
      assert(r.files.has('backend/manifests/1.15'));
      assert(!r.files.has(r.fail));
      r.fail = null;
      r.tags.set('v1.15.2', 'b'.repeat(40)); // CI fails before either version is published.
      if (retry === 'full run') {
        r.env.LIMITS = limits(chooseTags(r.env.GITHUB_REF_NAME, [...r.tags.keys()]));
        assert.equal(r.env.LIMITS, limits(none));
        await r.publish();
      }
      await assert.rejects(r.run(command), /Split alias :1\.15/);
      assert.equal(r.writes.length, 4);
    });
  }
}

test('a higher Git tag alone allows two absent aliases but never a split pair', async () => {
  const r = registry();
  await r.publish();
  r.tags.set('v1.15.2', 'b'.repeat(40));
  assert.deepEqual(await r.run('promote'), none);
  assert.deepEqual(await r.run('check', { LIMITS: limits(none) }), none);
  r.files.set('frontend/manifests/latest', r.files.get('frontend/manifests/1.15.1'));
  await assert.rejects(r.run('check'), /Split alias :latest/);
  assert.equal(r.writes.length, 2);
});

test('two different versions block a retry until the newer release repairs the pair', async () => {
  const old = registry('1.15.0');
  await old.publish();
  await old.run('promote');
  const r = registry('1.15.1', null, old);
  await r.publish();
  r.fail = 'frontend/manifests/1.15';
  await assert.rejects(r.run('promote'), /HTTP 500/);
  r.fail = null;
  const next = registry('1.15.2', null, r, 'c'.repeat(40));
  await assert.rejects(r.run('promote'), /Split alias :1\.15/);
  await assert.rejects(r.run('check', { LIMITS: limits(none) }), /Split alias :1\.15/);
  await next.publish();
  await next.run('promote');
  assert.deepEqual(await r.run('promote'), none);
  assert.deepEqual(await r.run('check', { LIMITS: limits(none) }), none);
  assert.equal(r.writes.length, 4);
  assert.deepEqual(await next.run('check'), all);
});

test('a coherent pair from another minor cannot stand in for the affected minor', async () => {
  const r = registry();
  await r.publish();
  r.tags.set('v1.15.2', 'b'.repeat(40));
  const newer = registry('1.16.0', null, r);
  await newer.publish();
  await newer.run('promote');
  for (const service of services) {
    const prefix = service + '/manifests/';
    r.files.set(prefix + '1.15', r.files.get(prefix + '1.16'));
  }
  await assert.rejects(r.run('check'), /Wrong version for :1\.15/);
  assert.equal(r.writes.length, 2);
});

test('read-only aliases must match their own immutable index and the same commit', async () => {
  const r = registry();
  await r.publish();
  const newer = registry('1.16.0', null, r);
  await newer.publish();
  await newer.run('promote');
  const alias = 'frontend/manifests/1';
  const version = 'frontend/manifests/1.16.0';
  const bytes = r.files.get(version);
  r.files.set(version, '{}');
  await assert.rejects(r.run('promote'), /Digest mismatch/);
  assert.equal(r.writes.length, 2); // No minor write before the read-only checks.
  r.files.set(version, bytes);
  const wrong = build(r.files, 'frontend', '1.16.0', null, 'b'.repeat(40));
  r.files.set(alias, r.files.get('frontend/manifests/' + wrong));
  r.files.set(version, r.files.get(alias));
  await assert.rejects(r.run('check'), /Wrong revision for :1/);
  assert.equal(r.writes.length, 2);
});

test('read-back catches a successful but incorrect write and drift before announcement', async () => {
  const r = registry();
  await r.publish();
  r.corrupt = 'frontend/manifests/1.15';
  await assert.rejects(r.run('promote'), /Digest mismatch/);
  assert(!r.files.has('backend/manifests/1'));
  r.corrupt = null;
  await r.run('promote');
  r.files.set('backend/manifests/1', '{}');
  await assert.rejects(r.run('check'), /Digest mismatch/);
  r.tags.set('v1.16.1', 'b'.repeat(40));
  await assert.rejects(r.run('check'), /Invalid image index/);
  r.files.set('backend/manifests/1', r.files.get('backend/manifests/1.15.1'));
  assert.equal((await r.run('check')).latest, false);
  r.files.delete('frontend/manifests/1.15.1');
  await assert.rejects(r.run('check'), /HTTP 404/);
});

const skip = skipWithout('yq', process.env.GITHUB_ACTIONS === 'true');
function workflow() {
  const path = new URL('../workflows/release.yml', import.meta.url);
  return JSON.parse(
    execFileSync('yq', ['-o=json', '.', fileURLToPath(path)], { encoding: 'utf8' }),
  );
}

test('the workflow gates both aliases and announcement with least privilege', { skip }, () => {
  const { concurrency, permissions, jobs } = workflow();
  assert.deepEqual(concurrency, { group: 'release-publication', 'cancel-in-progress': false });
  assert.deepEqual(permissions, { contents: 'read' });
  const { images, promote, 'github-release': announce } = jobs;
  assert.equal(jobs.verify.if, 'github.event.deleted == false');
  assert.deepEqual(images.needs, ['verify', 'ci', 'smoke', 'security']);
  assert.deepEqual(images.strategy.matrix.service, services);
  assert.deepEqual(promote.needs, ['verify', 'images']);
  assert.deepEqual(announce.needs, ['verify', 'images', 'promote']);
  for (const job of [images, promote, announce]) {
    assert.equal(job.if, undefined);
    assert.equal(job['continue-on-error'], undefined);
    assert.deepEqual(
      job.permissions,
      job === announce
        ? { contents: 'write', packages: 'read' }
        : { contents: 'read', packages: 'write' },
    );
    for (const step of job.steps) {
      if (step.uses) assert.match(step.uses, /@[a-f0-9]{40}$/);
      if (!['build', 'previous'].includes(step.id)) assert.equal(step.if, undefined);
      assert.equal(step['continue-on-error'], undefined);
    }
  }
  const build = images.steps.find((step) => step.id === 'build');
  assert.equal(build.if, "steps.existing.outputs.digest == ''");
  assert.equal(build.with.tags, undefined);
  assert.match(build.with.outputs, /push-by-digest=true/);
  assert.equal(build.with.platforms, 'linux/amd64,linux/arm64');
  assert.equal(build.with.sbom, true);
  assert.equal(build.with.provenance, 'mode=max');
  assert.equal(build.with.push, true);
  assert.match(images.steps.at(-1).run, /release-images.mjs publish$/);
  assert.equal(images.steps.at(-1).env.BUILT, '${{ steps.build.outputs.digest }}');
  assert.equal(images.steps.at(-1).env.EXISTING, '${{ steps.existing.outputs.digest }}');
  for (const service of services) {
    assert.equal(images.outputs[service], '${{ steps.version.outputs.' + service + ' }}');
    for (const step of [promote.steps.at(-1), announce.steps.at(-4)]) {
      assert.equal(step.env[service.toUpperCase()], '${{ needs.images.outputs.' + service + ' }}');
      assert.equal(step.env.REVISION, '${{ needs.verify.outputs.revision }}');
    }
  }
  assert.equal(promote.steps.at(-1).env.LIMITS, '${{ toJSON(needs.verify.outputs) }}');
  assert.equal(announce.steps.at(-4).env.LIMITS, '${{ toJSON(needs.promote.outputs) }}');
  assert.match(promote.steps.at(-1).run, /release-images.mjs promote$/);
  assert.match(announce.steps.at(-4).run, /release-images.mjs check$/);
  assert.equal(
    announce.steps.at(-3).if,
    "steps.check.outputs.latest == 'false' && needs.verify.outputs.prerelease == 'false'",
  );
  assert.equal(announce.steps.at(-2).with.make_latest, '${{ steps.check.outputs.latest }}');
  assert.equal(
    announce.steps.at(-2).with.prerelease,
    "${{ needs.verify.outputs.prerelease == 'true' }}",
  );
});

test('the announcement read-back rejects a draft, wrong tag, status or Latest', { skip }, () => {
  const script = workflow().jobs['github-release'].steps.at(-1).run;
  const fake = `gh() {
    case "$2" in
      */latest) echo "$BADGE" ;;
      */tags/*) echo "$ACTUAL_TAG" ;;
      *) exit 2 ;;
    esac
  }`;
  function run(overrides) {
    const env = {
      PATH: '',
      GITHUB_REPOSITORY: 'test/app',
      GITHUB_REF_NAME: 'v1.15.1',
      PRERELEASE: 'false',
      LATEST: 'true',
      BADGE: 'v1.15.1',
      ACTUAL_TAG: 'v1.15.1\tfalse\tfalse',
      ...overrides,
    };
    return spawnSync('/bin/bash', ['-ec', fake + '\n' + script], { env }).status;
  }
  assert.equal(run({}), 0);
  assert.equal(run({ LATEST: 'false', PREVIOUS: 'v1.16.0', BADGE: 'v1.16.0' }), 0);
  assert.equal(run({ LATEST: 'false', PREVIOUS: 'v1.16.0' }), 1);
  assert.equal(run({ PRERELEASE: 'true', LATEST: 'false', ACTUAL_TAG: 'v1.15.1\tfalse\ttrue' }), 0);
  assert.equal(run({ PRERELEASE: 'true' }), 1);
  assert.equal(run({ ACTUAL_TAG: 'v1.15.1\ttrue\tfalse' }), 1);
  assert.equal(run({ ACTUAL_TAG: 'v1.15.2\tfalse\tfalse' }), 1);
  assert.equal(run({ BADGE: 'v1.15.0' }), 1);
});
