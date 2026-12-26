#!/usr/bin/env node
// Decides which moving image tags a release may publish, so that a final
// version lower than a published one (a v1.15.1 fix after v1.16.0) never moves
// them backwards.
//
// Usage: git tag --list 'v*' | node release-tags.mjs <tag>
// Prints key=value lines for $GITHUB_OUTPUT:
//   latest   the tag is the highest final version: moves :latest (and the GitHub "Latest" badge)
//   major    the tag is the highest final version of its major: moves :X
//   minor    the tag is the highest final version of its minor: moves :X.Y
// :X.Y.Z is always published. A pre-release moves nothing.

import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const FINAL_TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function parseFinal(tag) {
  const match = FINAL_TAG.exec(tag);
  return match ? match.slice(1).map(BigInt) : null;
}

function compare(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function isHighest(version, versions) {
  return versions.every((other) => compare(other, version) <= 0);
}

export function chooseTags(currentTag, existingTags) {
  const current = parseFinal(currentTag);
  if (!current) {
    return { latest: false, major: false, minor: false };
  }
  // The current tag counts even when the list misses it, and a re-run of the
  // highest tag finds itself in the list: equal is highest.
  const finals = [...existingTags.map(parseFinal).filter(Boolean), current];
  const [major, minor] = current;
  return {
    latest: isHighest(current, finals),
    major: isHighest(
      current,
      finals.filter((v) => v[0] === major),
    ),
    minor: isHighest(
      current,
      finals.filter((v) => v[0] === major && v[1] === minor),
    ),
  };
}

export function aliasesFor(version) {
  assert.equal(typeof version, 'string', 'Missing image version');
  const match = FINAL_TAG.exec('v' + version);
  if (!match) return {};
  const [, major, minor] = match;
  return { minor: major + '.' + minor, major, latest: 'latest' };
}

// Keep the commit for annotated tags, regardless of ls-remote line order.
export function remoteCommits(remote) {
  const refs = new Map();
  for (const line of remote.trim().split('\n')) {
    const match = /^([a-f0-9]{40})\trefs\/tags\/(v.+)$/.exec(line);
    assert(match, 'Invalid ls-remote response');
    const tag = match[2].replace(/\^\{\}$/, '');
    if (!refs.has(tag) || tag !== match[2]) refs.set(tag, match[1]);
  }
  return refs;
}

// A retry may reuse outputs from before another release completed. Read the
// remote under the publication lock and only narrow the previous decision.
export function refreshTags(tag, revision, refs, limits) {
  assert.equal(refs.get(tag), revision, 'Missing or moved Git tag');
  const allowed = chooseTags(tag, [...refs.keys()]);
  for (const key of Object.keys(allowed)) {
    assert(['true', 'false'].includes(limits[key]), `Missing decision for ${key}`);
    allowed[key] &&= limits[key] === 'true';
  }
  return allowed;
}

function main() {
  const [tag] = process.argv.slice(2);
  if (!tag) {
    console.error('Usage: git tag --list "v*" | node release-tags.mjs <tag>');
    process.exit(2);
  }
  const existing = readFileSync(0, 'utf-8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  for (const [key, value] of Object.entries(chooseTags(tag, existing))) {
    console.log(`${key}=${value}`);
  }
}

if (import.meta.main) {
  main();
}
