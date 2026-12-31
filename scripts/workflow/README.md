# Task brief and verification

Run from the root with Node 26. Replace `C-01` with the task ID. Update
`origin/develop` before selecting work. Neither command fetches, creates a
branch, writes to GitHub or merges.

```sh
node scripts/workflow/task.mjs C-01
node scripts/workflow/verify.mjs C-01 --full --dry-run
node scripts/workflow/verify.mjs C-01 --targeted
node scripts/workflow/verify.mjs C-01 --full --json
```

On the coordination checkout, `task` prints the dashboard's author brief.
An excluded, active or closed task returns 1 without a launch prompt. Once the
worktree exists, use `verify` there, including after marking the task done.

- `--dry-run` only reads the plan and local Git state. Combine it with either
  mode to preview commands even before committing.
- `--targeted` (default) checks the diff, plan and shared Node suites. It installs
  and tests changed application packages. It lists the skipped quality install
  and tests in `exclusions`, even for edits to `scripts/quality`.
  Runtime, stack or journey changes select both
  [isolated stacks](../test-stack/README.md) with all Playwright journeys.
  Neither mode passes on `E2E_PROFILE` or `E2E_BROWSER`, which would select
  only some of them.
- `--full` needs a clean commit. It runs both package jobs, all Node suites,
  cache-only Docker builds (Buildx with amd64 and arm64 support), Smoke and
  Playwright. Install [yq v4](https://github.com/mikefarah/yq) for workflow
  parity. On arm64 hosts, the builder must be able to run amd64 binaries
  under Rosetta or QEMU. On amd64 hosts, it needs arm64 emulation for the
  backend's `prod-deps` stage. Install the launcher's host prerequisites first,
  including the Linux libraries for headless Chromium. Each selected package
  runs `npm ci`, replacing its local dependencies.
- Both modes choose the location of the browsers and set
  `PLAYWRIGHT_SKIP_BROWSER_GC=1` for every command, over any inherited value.
  Inherited download mirrors and platform overrides are dropped too. The calling
  shell keeps its own values. A shared cache cannot be chosen for `verify`. See
  [browsers kept between runs](#browsers-kept-between-runs).

On a busy shared machine, add `--frontend-workers 4` to cap parallel Vitest
workers in the frontend. The optional positive integer is recorded in the
report and command arguments. Test selection, timeouts, thresholds and remote
CI remain unchanged. The backend already runs one test file at a time.

Both modes compare the merge base with HEAD, then inspect the index, working
files and untracked paths. Review paths outside `touches`, including both sides
of renames. Associated tests are allowed. Add any other necessary extension to
the scope and task journal. The task file itself is always in scope.

`--json` writes one report to stdout and sends command logs to stderr. Keep
redirected output outside the checkout. Errors return a nonzero exit code.
Only a successful full run reports `complete: true`. Match its `sha` and
`base` to the reviewed commit and current base. Local results do not replace
PR checks or independent review.

## Browsers kept between runs

When journeys are selected, `verify` installs Chromium in a private directory of
`e2e/.playwright-browsers/`, which survives the `npm ci` of `e2e/`. Git and
Prettier ignore it. Each run still calls `npm ci` then
`npx playwright install chromium`, and the pinned Playwright still picks the
components. It downloads nothing when it finds them in the directory it is given.

Playwright 1.65.1 trusts a marker file alone, so `verify` decides first:

- A directory belongs to one version of Playwright, its list of revisions, and
  one host (platform, architecture, system release, processor model). A change of
  any of them starts another directory. Going back checks the earlier one again.
- After a successful installation in a new directory, `verify` writes a receipt
  next to it with its path, inode and a SHA-256 of every name, mode, link and file
  content. Only a directory that still matches its receipt is given to the
  installer again. It is checked once more just before the launcher.
- An interrupted, incomplete or altered directory, hard-linked files and links
  that leave their component are never handed to Playwright. `verify` leaves the
  directory in place, prints the reason on stderr and installs in a new one.
- `verify` stops with an error before `npm ci` if `e2e`, `e2e/node_modules` or
  `e2e/.playwright-browsers` is redirected or is not a directory of the current
  user. Check where it leads, then remove the link yourself.

The receipt detects accidents, not a program of the same user that rewrites both
the browsers and the receipt, or swaps a file between a check and its use. It does
not authenticate the first download, which relies on TLS and on Playwright's own
checks. Metadata that Playwright rewrites (`.links`, `__dirlock`,
`DEPENDENCIES_VALIDATED`) is only checked for its type and for links.

Nothing is ever purged. Previous revisions and rejected directories stay unused
until the coordinator removes the worktree. Never copy the directory from another
worktree, and never point a manual launch at it: manual installations keep their
own copy, as described in [the launcher guide](../test-stack/README.md).

## Workflow parity

Run `node --test scripts/workflow/workflow.test.mjs` to compare the full plan
with five PR jobs. [CI](../../.github/workflows/ci.yml) supplies `backend` and
`frontend`. [Smoke](../../.github/workflows/smoke.yml), [E2E](../../.github/workflows/e2e.yml)
and [Maintainability](../../.github/workflows/quality.yml) supply `smoke`, `e2e`
and `quality`. Add new jobs to the comparison explicitly. Full verification and
CI require yq. Other runs skip this comparison if yq is missing.

The test reads literal `run` lines in job order, including working directories,
test globs and the frontend gzip budget. In each step, `exec` replaces the
shell and must be the last command. Blank lines and comment lines are ignored.
The test does not interpret arbitrary shell code, execute Actions or validate
workflow triggers.

- Locally, Git checks the diff and Buildx uses the local cache. Actions handles
  changed release notes, artifact uploads and job summaries.
- The delta wrapper uses the PR base ref in CI. The plan expands the same
  arguments with the local base SHA. Only CI installs Chromium system libraries.
  The scheduled browser matrix and manual mutations are outside the PR checks.
- Full verification runs `npm --prefix scripts/quality ci --ignore-scripts` then
  `npm --prefix scripts/quality test` on every task. Either failure stops the run.
  The [maintainability report](../../docs/agents/quality.md) stays informational.

## Compose parity

Both verification modes and the Backend job run
[`compose-parity.test.mjs`](../../.github/scripts/compose-parity.test.mjs).
Use a POSIX host with `/dev/null` and the Docker CLI on `PATH`. Compose must support
`additional_contexts` and `config --format json --no-env-resolution`.
CI uses the plugin on `ubuntu-latest` before `npm ci`. A missing or
incompatible parser fails the suite. Run just this check from the root with
`node --test .github/scripts/compose-parity.test.mjs`.

The test passes only `PATH`, `DOCKER_HOST`, `DOCKER_CONFIG`, `BUILDX_CONFIG`
and test settings to the CLI. It uses `--env-file /dev/null` to ignore the
local `.env`, resolves both files with defaults and synthetic overrides, and
starts no services. It checks the exact local builds,
published image references and backend port exposure, then compares the
remaining settings. Matching mistakes in shared settings can pass. The check
does not exercise the images or read service `env_file` contents. If a
Compose upgrade changes the JSON representation of a build or port, check
the resolved values before updating the assertions.

## Guide links and size

Both modes and the Backend job run `node --test scripts/workflow/guides.test.mjs`.
Use inline Markdown links and simple headings, as in the plan. The check fails
on broken local paths or Markdown heading fragments in the three agent guides,
their specialist notes, the plan guide and this file. External links stay offline.
It warns above 12 KiB for the root guide plus each package guide separately.

## Offline issue simulation

Run `node scripts/workflow/issues.mjs docs/plan/github/exemple.json` for the
fictional two-page snapshot. The [simulation guide](../../docs/plan/github/README.md)
covers triage, combining the snapshot with the local plan, and Markdown export.
Both verification modes and the Backend job run `node --test scripts/workflow/issues.test.mjs`.
