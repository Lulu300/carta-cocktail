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
- Both modes set `PLAYWRIGHT_BROWSERS_PATH=0` and
  `PLAYWRIGHT_SKIP_BROWSER_GC=1` for every command, over any inherited value.
  Chromium is installed and launched from this worktree's `e2e/node_modules`,
  and Playwright removes no unused revision. The calling shell keeps its own
  values. A shared cache cannot be chosen for `verify`.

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
