# Dependency watch

The [workflow](../../.github/workflows/dependency-watch.yml) runs on the default
branch every Monday at 06:37 UTC. Once the workflow reaches `main`, open **Actions →
Dependency watch → Run workflow** on that branch to check sooner. Inspect the
job summary when the run has a warning. A green run means the comparison ran.
It does not authorize an upgrade.

The coordinator checks the evidence against the current task before resuming
work. **D-47 requires human approval.** Leave D-47, F-07 and B-22 blocked and
every override in place during the watch. No issue, message, lockfile, plan
status, secret or repository setting is updated. The job has read access to
contents and Actions, and uses the built-in token only for GitHub operations.

## What changes trigger a warning?

The [script](../../scripts/workflow/dependency-watch.mjs) reads public npm
[package metadata](https://github.com/npm/registry/blob/main/docs/responses/package-metadata.md).
It compares stable releases using [npm ranges](https://github.com/npm/node-semver).
It ignores dist-tags and prereleases, including prereleases of transitive
dependencies. Each row has its own history.

| Task | Stable candidate | Next manual check |
| --- | --- | --- |
| [B-22](../plan/tasks/B-22-deps-minimatch-overrides-removal.md) | `archiver` accepts a `readdir-glob` release requiring `minimatch` ≥ 11.0.1. Check both the 3.x line and 4 or later. | Verify the backend tree on a copy, audit and export a backup. |
| B-22 | `workbox-build` requires `glob` ≥ 14.0.4. | Verify the parent plugin, audit and compare precache contents. |
| B-22, [B-24](../plan/tasks/B-24-deps-effect-override.md) | A Prisma CLI release accepts an `@prisma/config` release requiring `effect` ≥ 3.22.1. | Check the bundled CLI separately, audit and test migrations. |
| [B-28](../plan/tasks/B-28-prisma-mysql2-audit.md) | A Prisma release from 7.10.1 requires `mysql2` ≥ 3.25.0, matched by a stable release, or no longer depends on it. | Before removing the `prisma` override, check the tree and audits on a copy, then the Prisma CLI and migrations, then the `prisma:mysql2` prune in `backend/Dockerfile`. |
| [D-47](../plan/tasks/D-47-dependabot-ignored-majors.md) | CLI, client and adapter share an exact Prisma 8 release. A published stable `better-sqlite3` release satisfies the adapter’s own range, so both can use that version. | Obtain approval, review the migration guide and verify a single native module. |
| [F-07](../plan/tasks/F-07-typescript-7.md) | TypeScript 7.1 or later in 7.x declares the [public sync API](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1-beta/) and satisfies the TypeScript peer range of a stable `typescript-eslint`. | Verify actual API behavior and typed linting in both packages. |

For each override the declared lower bound must reach the stated floor and
a matching stable release must exist. The watch starts with the parent versions
in the December review. Removing one override can proceed independently of the
others. The B-26 patch does not wait for B-22.

A `mysql2` notice does not authorize a removal. Before any change a person
checks the `prisma:mysql2` prune in `backend/Dockerfile`: if `mysql2` has left
the tree, the prune goes in the same pull request or the image build fails. If
it stays in the tree, the prune stays too. The removal is a separate task that
follows the points of attention in B-28. The override also applies to packages
below `prisma`, so check the whole tree when Prisma drops its direct dependency.
Metadata without a readable dependency list is never read as a removal.

A `mysql2` entry in `optionalDependencies` or `peerDependencies` still counts,
including a peer marked optional in `peerDependenciesMeta`: its range must
reach the floor too. The notice is sent when the condition changes, not for
each release. While a Prisma 8 release keeps it true, a later 7.x release that
qualifies stays quiet, so check which stable releases qualify before acting.
Moving to Prisma 8 still requires the D-47 human approval.

## History and recovery

The first run compares with the blocked plan. A newly available candidate or
loss of the last candidate produces a warning with the versions and next check.
Another compatible version alone stays quiet. If one release lacks metadata,
the search continues through the remaining stable releases. When a registry
error, missing field or unsupported range leaves the result unknown, the watch
warns and keeps that condition's last valid result. Retry before acting.

The `dependency-watch-<attempt>` artifact stores `dependency-watch.json` for
90 days. Each value is the latest candidate description or `false` for a blocked
condition. A history without a `mysql2` value is accepted, since it may predate
that condition. A lost value looks the same and can repeat a notice already
sent. The [history selector](../../scripts/workflow/watch-history.mjs)
checks scheduled and manual runs of this workflow on the default branch. It
compares successful attempts by completion time, including earlier attempts
of a run being retried. Missing or expired artifacts trigger a warning and a
fallback to the newest available success, then to the plan if none remain.
A failed GitHub request or corrupted history fails the run. Check the last
successful artifact before retrying.

## Run locally

Use a standard Node 26 distribution on macOS or Linux with its bundled npm.
The script uses npm's own semver parser. No application or watched package
install is needed. CI and both verification modes run only the offline suite.

```sh
node --test scripts/workflow/dependency-watch.test.mjs

# Live metadata. Reuse the same directory to compare successive observations.
state_dir=$(mktemp -d "${TMPDIR:-/tmp}/carta.XXXXXX")
node scripts/workflow/dependency-watch.mjs "$state_dir"
cat "$state_dir/dependency-watch.json"
rm "$state_dir/dependency-watch.json"
rmdir "$state_dir"
```
