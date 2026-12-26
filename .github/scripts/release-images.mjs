// GHCR stores a BuildKit index with one image and one attestation manifest
// per platform. Copy the original bytes so every descriptor stays attached.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { aliasesFor, refreshTags, remoteCommits } from './release-tags.mjs';

const INDEX = 'application/vnd.oci.image.index.v1+json';
const MANIFEST = 'application/vnd.oci.image.manifest.v1+json';
const SERVICES = ['backend', 'frontend'];

function digest(value) {
  assert.match(value, /^sha256:[a-f0-9]{64}$/, 'Missing or invalid image digest');
  return value;
}

async function registry(env, service, access, request) {
  assert(SERVICES.includes(service));
  const name = env.GITHUB_REPOSITORY.toLowerCase() + '/' + service;
  const scope = `repository:${name}:${access}`;
  const auth = Buffer.from(env.GITHUB_ACTOR + ':' + env.GH_TOKEN).toString('base64');
  const response = await request('https://ghcr.io/token?service=ghcr.io&scope=' + scope, {
    headers: { Authorization: 'Basic ' + auth },
    redirect: 'error',
  });
  assert(response.ok, `Cannot authorize ${name}: HTTP ${response.status}`);
  const { token } = await response.json();
  assert(token, 'No registry token');
  const headers = { Authorization: 'Bearer ' + token };
  const base = 'https://ghcr.io/v2/' + name + '/';

  async function read(ref, expected, optional = false, kind = 'manifests') {
    const Accept = kind === 'manifests' ? INDEX + ', ' + MANIFEST : '*/*';
    const result = await request(base + kind + '/' + ref, { headers: { ...headers, Accept } });
    if (optional && result.status === 404) {
      const { errors } = await result.json();
      assert.equal(errors.length, 1);
      assert.equal(errors[0].code, 'MANIFEST_UNKNOWN');
      return null;
    }
    assert(result.ok, `Cannot read ${name}:${ref}: HTTP ${result.status}`);
    const bytes = Buffer.from(await result.arrayBuffer());
    const hash = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
    const advertised = result.headers.get('Docker-Content-Digest');
    if (advertised) assert.equal(hash, advertised, `Invalid registry digest for ${name}:${ref}`);
    if (expected) assert.equal(hash, expected, `Digest mismatch for ${name}:${ref}`);
    return { bytes, hash, data: JSON.parse(bytes) };
  }

  async function put(tag, index, conditions = {}) {
    console.log(`Publishing ${name}:${tag} at ${index.hash}`);
    const result = await request(base + 'manifests/' + tag, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': INDEX, ...conditions },
      body: index.bytes,
      redirect: 'error',
    });
    assert.equal(result.status, 201, `Cannot publish ${name}:${tag}: HTTP ${result.status}`);
  }

  async function child(descriptor, kind) {
    const ref = digest(descriptor.digest);
    const { data } = await read(ref, ref, false, kind);
    if (!kind) {
      assert.equal(descriptor.mediaType, MANIFEST);
      assert.equal(data.mediaType, MANIFEST);
      assert.equal(data.schemaVersion, 2);
      assert(data.layers.length > 0, 'Empty manifest');
    }
    return data;
  }
  return { read, put, child };
}

async function attestations(repo, descriptors, subject) {
  const descriptor = descriptors.find(
    ({ annotations }) =>
      annotations?.['vnd.docker.reference.type'] === 'attestation-manifest' &&
      annotations['vnd.docker.reference.digest'] === subject,
  );
  assert(descriptor, `Missing attestations for ${subject}`);
  const { layers } = await repo.child(descriptor);
  const types = [];
  for (const layer of layers) {
    assert.equal(layer.mediaType, 'application/vnd.in-toto+json');
    const statement = await repo.child(layer, 'blobs');
    assert(
      statement.subject.some((item) => 'sha256:' + item.digest.sha256 === subject),
      'Attestation subject mismatch',
    );
    assert(statement.predicate, 'Empty attestation');
    types.push(statement.predicateType);
  }
  assert(types.includes('https://spdx.dev/Document'), 'Missing SBOM');
  assert(
    types.some((type) => /^https:\/\/slsa\.dev\/provenance\/(v0\.2|v1)$/.test(type)),
    'Missing provenance',
  );
}

// Both platforms must identify the same release. For promotion, also verify
// the candidate's attestations against the expected version and commit.
async function validate(repo, index, expected) {
  const { mediaType, manifests } = index.data;
  assert.equal(mediaType, INDEX, 'Invalid image index');
  assert.equal(index.data.schemaVersion, 2);
  assert.equal(manifests.length, 4, 'Expected two platforms and their attestations');
  let identity = expected;
  for (const arch of ['amd64', 'arm64']) {
    const image = manifests.find(
      ({ platform }) => platform.os === 'linux' && platform.architecture === arch,
    );
    assert(image, `Missing linux/${arch}`);
    const { config } = await repo.child(image);
    const data = await repo.child(config, 'blobs');
    assert.equal(data.os, 'linux');
    assert.equal(data.architecture, arch);
    const labels = data.config.Labels;
    const version = labels['org.opencontainers.image.version'];
    const revision = labels['org.opencontainers.image.revision'];
    identity ??= { version, revision };
    assert.equal(version, identity.version);
    assert.equal(revision, identity.revision);
    if (expected) await attestations(repo, manifests, image.digest);
  }
  return identity;
}

// Buildx pushes by digest only. Even after a long build, check the version
// again immediately before creating it. Never repair an existing version.
async function publish(repo, version, env) {
  const expected = digest(env.EXISTING || env.BUILT);
  if (!env.EXISTING) {
    const index = await repo.read(expected, expected);
    assert.equal(index.data.mediaType, INDEX);
    assert.equal(await repo.read(version, null, true), null, 'Version already exists');
    await repo.put(version, index, { 'If-None-Match': '*' });
  }
  await repo.read(version, expected);
  return { [env.SERVICE]: expected };
}

// A newer Git tag can remove write permission without ever publishing an
// image. Check both sides even after a full retry has recomputed verify.
async function checkReadOnly(pair, tag, commits) {
  const identities = await Promise.all(
    pair.map(async ({ repo }) => {
      const index = await repo.read(tag, null, true);
      if (!index) return null;
      const identity = await validate(repo, index);
      const { version, revision } = identity;
      assert.match(revision, /^[a-f0-9]{40}$/, `Invalid revision for :${tag}`);
      assert(Object.values(aliasesFor(version)).includes(tag), `Wrong version for :${tag}`);
      assert.equal(commits.get('v' + version), revision, `Wrong revision for :${tag}`);
      await repo.read(version, index.hash);
      return identity;
    }),
  );
  // Two absent aliases are fine. Never compare the digests of different services.
  assert.deepEqual(identities[0], identities[1], `Split alias :${tag}`);
}

async function checkAliases(pair, version, commits, allowed, promote) {
  const aliases = Object.entries(aliasesFor(version));
  for (const [level, tag] of aliases) {
    if (!allowed[level]) await checkReadOnly(pair, tag, commits);
  }
  for (const [level, tag] of aliases) {
    if (allowed[level]) await checkPair(pair, tag, promote);
  }
}

// Limit a partial promotion to one alias at a time. Stop on any read-back
// mismatch before touching the next, more widely followed alias.
async function checkPair(pair, tag, promote) {
  if (promote) {
    for (const { repo, index } of pair) await repo.put(tag, index);
  }
  for (const { repo, index } of pair) await repo.read(tag, index.hash);
  console.log(`Verified both :${tag} aliases`);
}

export async function release(command, env, request, remoteTags) {
  const version = env.GITHUB_REF_NAME.slice(1);
  if (command === 'lookup' || command === 'publish') {
    const access = command === 'publish' && !env.EXISTING ? 'pull,push' : 'pull';
    const repo = await registry(env, env.SERVICE, access, request);
    if (command === 'publish') return publish(repo, version, env);
    const existing = await repo.read(version, null, true);
    return { digest: existing?.hash ?? '' };
  }

  assert(['promote', 'check'].includes(command));
  const promote = command === 'promote';
  const access = promote && !version.includes('-') ? 'pull,push' : 'pull';
  const pair = await Promise.all(
    SERVICES.map(async (service) => {
      const repo = await registry(env, service, access, request);
      const expected = digest(env[service.toUpperCase()]);
      const index = await repo.read(version, expected);
      if (promote) await validate(repo, index, { version, revision: env.REVISION });
      console.log(`Verified ${service}:${version} at ${expected}`);
      return { repo, index };
    }),
  );

  const commits = remoteCommits(remoteTags());
  const allowed = refreshTags(env.GITHUB_REF_NAME, env.REVISION, commits, JSON.parse(env.LIMITS));
  await checkAliases(pair, version, commits, allowed, promote);
  return allowed;
}

if (import.meta.main) {
  const remoteTags = () =>
    execFileSync('git', ['ls-remote', '--tags', 'origin', 'v*'], { encoding: 'utf8' });
  const result = await release(process.argv[2], process.env, fetch, remoteTags);
  for (const [key, value] of Object.entries(result)) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
}
