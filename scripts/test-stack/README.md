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
`node_modules`, so install the browser again after it.

The two commands can run concurrently. Each invocation generates its own secrets,
project, network, database and uploads volumes. Docker assigns free IPv4 loopback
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

## API quota

The backend allows 600 requests per minute and client. The browser and
Playwright's API client share one address, so one count. The window opens at the
first request and lasts 60 seconds. Every `/api` request counts except
`/api/health`, including the one nginx sends for each `/menu/` page load.
`/uploads` and static files do not count.

After the journeys, the launcher prints the usage of each window from an extra
nginx log (`quota-log.conf`) and compares it with the count of the backend.
An HTTP 429 fails the run, even when every journey passed. The log stays in
`e2e/test-results/<project>/quota.log`. Read it again by journey and by route:

```sh
node scripts/test-stack/quota.mjs e2e/test-results/<project>/quota.log
```

"API client" is the preparation and the checks sent by Playwright itself,
"Browser" the pages. Requests of a `beforeAll` hook appear under the previous
journey. Never raise the limit, forge a client address or retry to make room.

## Recovery after a hard stop

The launcher handles test failures, Ctrl+C and SIGTERM. It resumes a paused
backend, removes the project's containers, volumes, network and local images,
then deletes its private temporary directory. In CI it saves container logs
before teardown on failure.

SIGKILL, a machine crash or an unavailable daemon can prevent cleanup. The first
launcher line gives the exact project and path to `stack.json`. This file has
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
