# Disposable Smoke and Playwright stacks

Run from the repository root with Node 26 and Docker Compose 2.24.4 or newer
(`!override` replaces both published ports). Use a local Docker daemon. Smoke
also needs Bash, curl, jq and Python 3.

```sh
node scripts/test-stack/run.mjs smoke

export PLAYWRIGHT_BROWSERS_PATH=0 PLAYWRIGHT_SKIP_BROWSER_GC=1
(cd e2e && npm ci && npx playwright install chromium)
node scripts/test-stack/run.mjs e2e
```

`PLAYWRIGHT_BROWSERS_PATH=0` keeps the browsers in this worktree's
`e2e/node_modules`, and `PLAYWRIGHT_SKIP_BROWSER_GC=1` stops Playwright from
removing browser revisions it considers unused. Keep both exported for every
install and launch, in each new shell. Without them, an install can remove the
browser another session is using from the shared cache. `npm ci` deletes
`node_modules`, so install the browser again after it. `verify` runs that
`npm ci` too, and keeps [its own browsers](../workflow/README.md#browsers-kept-between-runs)
elsewhere in the worktree: repeat the installation above before a manual launch
that follows it. The two copies can coexist.

`e2e` runs four profiles in sequence, each on its own stack:

- `chromium-main`, on desktop: every spec the other profiles do not take
- `chromium-menus`, on desktop: the menu pages and the recipe conflict, listed by
  file name in `MENU_SPECS` (`e2e/playwright.config.ts`)
- `chromium-public`, on desktop: `*.public.spec.ts`
- `mobile`, on a Pixel 7: `*.public.spec.ts`

All four run even when an earlier profile fails. `E2E_PROFILE=chromium` runs the
three desktop profiles on sequential stacks. The name of a profile launches only
that one while you work on it. Unknown values or combining `E2E_PROFILE` with
`E2E_BROWSER` fail before starting Docker.

The two commands can run concurrently. Each stack gets its own secrets, project,
network, database and uploads volumes. Docker assigns free IPv4 loopback
ports. The normal Compose file and your `.env` stay untouched. Unset `BASE_URL`,
`COMPOSE_PROJECT_NAME` and `CARTA_TEST_DIR` before launch. The child scripts and
Playwright check the recorded frontend, live binding and volume ownership before
they can change anything. Smoke runs twice, including the switch to uid 4321.

Run the launcher tests without a daemon or npm dependencies:

```sh
node --test 'scripts/test-stack/test/*.test.mjs'
```

With the E2E dependencies installed, `node --test e2e/support/stack.test.mjs`
checks alternate Playwright configurations against temporary HTTP servers.
Import `test` from `../support/test` in every journey so its automatic fixture
can compare Playwright's resolved base URL with the verified frontend.

## Native ARM64 production smoke

[ARM64 production smoke](../../.github/workflows/arm64-smoke.yml) runs separately
after [Release](../../.github/workflows/release.yml) completes. It becomes active
when the workflow is on the default branch. The Release title supplies the tag.
An HTML comment in the release body records the run ID, commit and both OCI index
digests from the image jobs. The Ubuntu job requires a successful publication
from this repository and one matching comment. Since editors can change the
announcement, Buildx checks both digests against the full version in GHCR
before the native runner pulls anything. Both inspections must exit successfully.
If either one fails, even after printing a matching digest, the workflow
withholds both outputs and reports missing evidence. Cross-check the pair
against the corresponding `promote` log before using a result for D-79.
Never infer digests from a moving alias.

The native job checks out the **default branch commit of the smoke run**.
This tests the current `docker-compose.prod.yml` against the published pair.
It uses the standard `ubuntu-24.04-arm` runner and anonymous GHCR reads.
There is no dependency from Release, no write access and no emulation setup.
The existing amd64 builds and Smoke still gate publication.

For a local run use an authorized, disposable native ARM64 host with Node 26,
a local Linux ARM64 Docker engine on a Unix socket and Compose supporting
`!override`, `config --no-env-resolution` and `up --wait`. From the repository
root, set `VERSION` without `v`, `REVISION` to the full release commit,
and `BACKEND` and `FRONTEND` to the respective `sha256:…` index digests.
Use the verified release log.
For older releases, resolve only the approved full version of each service
with `docker buildx imagetools inspect` and record both index digests first.

```sh
VERSION="${VERSION:?}" REVISION="${REVISION:?}" BACKEND="${BACKEND:?}" FRONTEND="${FRONTEND:?}" \
  node scripts/smoke/arm64.mjs
```

By default both exact references must already be present. Add `--preflight`
to check the local pair, resolved production model and empty project inventory
without pulling images or starting services. A successful preflight supplies
no runtime evidence. The default network can omit `ipam` or include an empty
object as Compose 5.8.1 does. Any IPAM settings fail the check.
Only on a disposable engine, add `--pull` instead to retrieve both images
by digest before the full run. Record the image inventory
before and after. The launcher leaves registry images alone because other
sessions can use the same digests. Follow the [cleanup rules](../../docs/agents/cleanup.md)
for any private pulls. Also inspect `docker image ls -a --digests --no-trunc`
for the exact digests. A reference filter can omit untagged images.
Never point the test at an existing installation.
For doubles only, run `node --test .github/scripts/arm64-smoke.test.mjs`.

The launcher checks the host, daemon, image labels, local IDs and running
containers. It ignores the local `.env`, generates credentials and replaces
only the two image references and the frontend port. It verifies the resolved
model and live loopback binding, checks both health checks and the migration
history, then signs in through nginx and publishes a synthetic menu. It reads
the public API and HTML shell before and after recreating both containers on
the same volumes. This checks SQLite persistence. The amd64 Smoke covers photo
persistence. The native check does not execute browser JavaScript.

The first log line identifies the random project and private override. The
launcher checks for collisions and verifies names and Compose project labels
before teardown. On failure it still attempts `down --volumes` and checks
containers, network and volumes again. If interrupted before cleanup or if
ownership is uncertain, keep the override. Verify that the process has stopped
and inspect all three inventories in the original context. Only the two
`<project>-carta-cocktail-<service>-1` containers, `<project>_default`,
`<project>_db-data` and `<project>_uploads` with that exact
`com.docker.compose.project` label belong to the run. Stop on any mismatch.
After confirmation, set `project` and `override` from the first line and run
from the same checkout.

```sh
(
  export COMPOSE_FILE="$PWD/docker-compose.prod.yml:${override:?}" COMPOSE_DISABLE_ENV_FILE=1
  export JWT_SECRET="$(openssl rand -hex 32)"
  docker compose -p "${project:?}" down --volumes
)
```

Repeat the inventory before removing the exact private directory.

### Evidence for D-79

Keep the Release and smoke run URLs and attempts, both commits, image digests,
runner and tool versions, queue and execution times, last stage, outcome and
cleanup status. Separate application failures from missing candidates, failed
isolation, cleanup errors, cancellation and infrastructure failures. A failed
or deleted release skips the test. The first Ubuntu summary records the
request even if the native job remains queued. Count a pass only when the
launcher reports `Passed` and the native job finishes with `success`. The final
Ubuntu job identifies missing verdicts, cancellations and failures after a
successful smoke step. A job timeout covers execution only. If the run never
starts or no report arrives, record that gap explicitly
and check runner availability. Retain the original observations on retries.
Do not upload credentials, container logs or rendered configurations.
Review the frequency, causes and repeatability of failures with the owner.
No sample size or automatic threshold has been agreed. D-79 requires a separate
decision before making native evidence mandatory for stable releases.

## API quota

The backend allows 600 requests per minute and client. The browser and
Playwright's API client share one address, so one count. The window opens at the
first request and lasts 60 seconds. Every `/api` request counts except
`/api/health`, including the one nginx sends for each `/menu/` page load.
`/uploads` and static files do not count.

After the journeys, the launcher prints the usage of each window from an extra
nginx log (`quota-log.conf`), next to the count the backend gives in its
`RateLimit` headers. An HTTP 429 fails the run, even when every journey passed.
So does a measure that does not hold together:

- the backend counted more requests than the log holds
- two requests have the same place in a window, or two windows overlap
- a journey has no start mark, or more than one

The log can also hold more requests than the backend's last count. Login and
backup answers carry the headers of their own limiter, and a request cancelled
before its answer has none. The report lists the latter as "No answer" and takes
them as counted in "Left at worst". On a real stack the backend did count every
request cancelled after nginx had forwarded it. It also counts the subrequest of
a `/menu/` page left too early, for which nginx logs only the page. A line lost
after the last answer of a window cannot be detected.

The launcher keeps the API lines and journey marks, without client addresses,
menu addresses or ids, in `e2e/test-results/<project>`. Read them again by
journey and by route:

```sh
node scripts/test-stack/quota.mjs e2e/test-results/<project>
```

"API client" is the preparation and the checks sent by Playwright itself,
"Browser" the pages. Requests of a `beforeAll` hook appear under the previous
journey. Never raise the limit, forge a client address or retry to make room.

### Adding a journey

1. Launch its profile alone and read "Left at worst", then the cost of the
   journey in the report by journey. A `*.public.spec.ts` file counts in both
   `chromium-public` and `mobile`.
2. Keep at least 100 requests free on each stack. The total of a launch, not its
   duration, is what must stay under 600: a fast machine sends everything in one
   window.
3. Below that, first remove what the journey does not need, such as entities it
   never checks. Then split the profile: add a project to
   `e2e/playwright.config.ts` and its name to `PROFILES` in `stack.mjs`, plus
   `PROFILE_GROUPS` in both files for a desktop one. A new desktop file runs in
   `chromium-main` unless you list it in `MENU_SPECS`.

Measured on 2026-12-22, without any HTTP 429 on two stacks (D-68):

| Launch | Tests | Requests | Left |
| --- | ---: | ---: | ---: |
| One stack, without the back/forward cache checks | 37 | 564 | 36 |
| One stack, with them | 37 of 39 | 602, two refused | none |
| Desktop stack, with them | 27 | 419 | 181 |
| Phone stack, with them | 13 | 203 | 397 |

The second line stops short of its need, about 618 requests, since a refused
journey ends early. The sign-in runs on each stack, hence 40 tests on two.

Measured on 2026-12-25 after dropping 3 redundant setup calls and splitting the
desktop profile across two stacks, with no HTTP 429 and no unanswered requests
(D-83):

| Launch | Tests | API client | Browser | Requests | Left at worst | Span |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `chromium-main` (desktop, outside `*.public.spec.ts`) | 18 | 59 | 239 | 298 | 302 | 33.0 s |
| `chromium-public` (desktop, `*.public.spec.ts`) | 14 | 80 | 121 | 201 | 399 | 18.4 s |
| `mobile` (Pixel 7, `*.public.spec.ts`) | 14 | 80 | 119 | 199 | 401 | 16.8 s |

The sign-in runs once per stack, hence 46 test executions across three stacks
for the same 43 journeys (18 + 14 + 14). The second desktop stack adds two API
client requests (one login and one `/api/units` read) and one cached Compose
start/teardown cycle.

Measured on 2026-12-26, whole launches, before and after moving the menu pages to
`chromium-menus`, with no HTTP 429 (C-76). "Requests" includes the unanswered ones.
The first line dates from before the slow network and reconnection journeys (E-115,
E-120), the others include them:

| Launch | Tests | Requests | Left at worst |
| --- | ---: | ---: | ---: |
| `chromium-main`, menu pages included | 35 | 507 | 93 |
| `chromium-main` | 26 | 320 | 280 |
| `chromium-menus` | 10 | 186 | 414 |
| `chromium-public` | 22 | 344 | 256 |
| `mobile` | 22 | 346 | 254 |

"Tests" includes the sign-in of each stack: without it, 55 desktop journeys and 21
on a phone. The third desktop stack adds that sign-in and about 20 s to start and
remove it with cached images.

## Recovery after a hard stop

The launcher handles test failures, Ctrl+C and SIGTERM. It resumes a paused
backend, removes the project's containers, volumes, network and local images,
then deletes its private temporary directory. In CI it saves container logs
before teardown on failure.

SIGKILL, a machine crash or an unavailable daemon can prevent cleanup. The first
launcher line of each stack gives the exact project and path to `stack.json`. This file has
the project and owner from the start, plus the resource inventory once healthy.
Use the same worktree and Docker context. Confirm that the launcher and its
children have stopped. Read the record and compare the project and the
`org.carta.test-run` label against the live resources, including any recreated
backend. A partial startup may have only a subset. Stop if anything is foreign,
still in use or uncertain.

```sh
# Set record to the exact stack.json path printed by this invocation.
cat "${record:?}"
project=$(jq -er '.project | select(test("^carta-(smoke|e2e)-[a-f0-9]{16}$"))' "$record")
owner=$(jq -er '.owner | select(test("^[a-f0-9]{32}$"))' "$record")
docker ps -a --filter "name=${project:?}" --format '{{.Names}} {{.State}} {{.Labels}}'
docker volume ls --filter "name=${project:?}" --format '{{.Name}} {{.Labels}}'
docker network ls --filter "name=${project:?}" --format '{{.Name}} {{.Labels}}'
docker image ls --filter "reference=${project:?}-*"
# Check each listed image with docker image inspect --format '{{json .Config.Labels}}' <name>
```

Only after verifying ownership, use the same project and both Compose files.
The temporary JWT value only satisfies Compose interpolation.

```sh
(
  export CARTA_TEST_ID="${owner:?}" JWT_SECRET="$(openssl rand -hex 32)"
  export COMPOSE_FILE="$PWD/docker-compose.yml:$PWD/scripts/test-stack/compose.yml"
  export COMPOSE_DISABLE_ENV_FILE=1
  # Only when the backend is paused:
  docker compose -p "${project:?}" unpause carta-cocktail-backend
  docker compose -p "${project:?}" down -v --remove-orphans --rmi local
)
```

Repeat the inventory checks. Once empty, remove only that launcher's private
directory by its exact path. Never remove other projects, base images, build
caches or upgrade fixtures.
