# AGENTS.md - Carta Cocktail

## Project Overview

Carta Cocktail is a cocktail menu management system with an admin panel and public-facing menu display. It manages cocktail recipes, bottle inventory, ingredient stock, and publishable menus.

**Single admin, single-tenant** - one admin user manages everything via JWT auth.

## Action Plan (start here for improvement work)

A full review (2026-10-08) produced an action plan in `docs/plan/`. Before picking up improvement work:

- Read `docs/plan/README.md`: task format, lifecycle, branch naming, parallel-work rules.
- Run `node docs/plan/build.mjs --ready` to see which tasks are ready and which can run in parallel.
- Each task is a Markdown file in `docs/plan/tasks/` (source of truth); detailed findings are in `docs/review/2026-10-08/`.
- `node docs/plan/build.mjs` regenerates the tracking page `docs/plan/index.html` (not versioned).

### Multi-agent workflow

- One task = one sub-agent = one git worktree (from `origin/develop`) = one PR. Sub-agents may spawn their own sub-agents when useful.
- Every task PR gets an **independent review sub-agent** before merge. It checks the acceptance criteria, correctness, tests, duplication and the coding conventions below. Fixes go back to the task agent, then the PR is reviewed again.
- Merge only after an approved review and green CI. Then re-run `--ready` to pick the next tasks.
- Stop and ask the human when a task needs a human action or decision (`owner: mixed` or `human`, or flagged in "Points d'attention").

### Cleaning up after a task

The machine is shared with other projects and its disk fills up. Before its final report, every agent removes what it created for the task, and only that: other projects and other sessions of this project use the same Docker and the same temporary folder.

- **Name what you create after the project and the task**, so that it can be found again:
  - temporary files and folders: `mktemp "${TMPDIR:-/tmp}/carta.XXXXXX"` (add `-d` for a folder);
  - compose projects: `carta-<task id in lowercase>`, for example `carta-a-02` (compose refuses uppercase);
  - local images: `carta-<task id in lowercase>-<name>`, or `carta-review-<PR number>` for a reviewer.
  The upgrade bench already prefixes its containers, volumes and networks with `carta-ut-<run id>` (`scripts/upgrade-test/README.md`).
- **Temporary files**: delete the files and folders you created, copies of a test fixture included, by their exact paths. Never with a pattern such as `carta.*` or `carta-uploads-*`: another session may be using a file with the same prefix.
- **Docker**: pass `-p <project>` to every `docker compose` command, `down` included. Variables exported in one shell call are gone in the next one, and a `down -v` on the default project would delete the local stack's data. End with `docker compose -p <project> down -v --remove-orphans --rmi local`. Then remove, by name or by id, only the images you built or pulled for the task, except the images shared by the batch that the coordinator removes (listed below):
  - images named `carta-*`;
  - `ghcr.io/lulu300/carta-cocktail/*` images, including the `<none>` ones the bench pulls by digest.
  Never remove a base image (`node`, `nginx`, `alpine`…) and never use `-f`. Then check with name filters, because other projects' resources show in the same lists: `docker ps -a --filter name=carta`, `docker volume ls --filter name=carta`, `docker network ls --filter name=carta`, and `docker images -a --digests --filter reference='carta*' --filter reference='carta*/*' --filter reference='ghcr.io/lulu300/carta-cocktail/*'`. An untagged image these filters do not show is not yours: leave it.
- **Upgrade bench**: a run removes its own resources, also when interrupted with Ctrl+C. After a `--keep` run or a `kill -9`, remove that run's `carta-ut-<run id>` containers, volumes and networks by name. `run.mjs --clean-all` removes those of every run: only the coordinator uses it, when no bench is running. The helper image `carta-upgrade-test-sqlite:1` stays.
- **Never**:
  - any `docker … prune` or `npm cache clean`;
  - the BuildKit build cache, which is shared and cannot be cleared for this project alone;
  - anything outside this repository's worktrees and your own temporary files;
  - `~/carta-fixtures/`: the fixture itself is never deleted, only your copies of it.
- **Build outputs** (`node_modules`, `dist`, `coverage`) stay inside your worktree, and go away with it.
- **The coordinator, at the end of a batch**:
  - removes the batch's worktrees and branches, and empties its scratchpad;
  - removes the images shared by the batch: `carta-upgrade-test/*:local`, the `ghcr.io/lulu300/carta-cocktail/*` images pulled for the bench, and the reviewers' `carta-review-*`;
  - removes the `carta-uploads-*` folders older than a day, which interrupted backend test runs leave in the system temp folder;
  - runs the Docker check above again.
  A worktree, container or image that another running session still uses stays.

## Coding Conventions

- **English everywhere in code**: identifiers, comments, commit messages, PR titles and descriptions. User-facing text goes through i18n (en/fr), never hard-coded. The plan and review documents in `docs/` are written in French.
- **Commits** follow Conventional Commits (`fix:`, `feat:`, `refactor:`, `test:`, `chore(deps):`, `docs:`…). PR titles for plan tasks start with the task id (`A-02: …`).
- **Readable, clear, concise code**: small functions, explicit names, no clever one-liners, no dead code. Comment the *why*, not the *what*.
- **No duplication**: before writing a helper, component, hook or query, search for an existing one and reuse or extend it. Extract shared logic instead of copy-pasting it.
- **Stay in scope**: change only what the task requires. Record any other problem you find as a new task in `docs/plan/tasks/`, not in the same PR.

## Tech Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| Backend | Express + TypeScript | 5.x |
| ORM | Prisma (better-sqlite3 adapter) | 7.x |
| Database | SQLite | file-based |
| Frontend | React + Vite | 19.x / 8.x |
| Styling | TailwindCSS | 4.x |
| Routing | React Router | 7.x |
| i18n | i18next | 27.x |
| Containers | Docker Compose | - |

## Git Workflow

**Branching model**: feature branches → `develop` → `main`

For every change:
1. Create a branch from `develop`: `<type>/<task id>-<slug>` for a plan task (`fix/`, `feature/`, `chore/`, `docs/`, see `docs/plan/README.md`), `feature/xxx` or `fix/xxx` otherwise
2. Make changes
3. **Add or update tests** for any new or modified feature (see Testing section below)
4. Ensure lint and tests pass: `cd frontend && npm run lint && npm test` / `cd backend && npm run lint && npm test`. Formatting follows the root `.editorconfig` and `.prettierrc`; `npm run format:check` passes in both packages and must stay green (CI runs it): run `npm run format` before committing, and do not reformat files outside your change. `git config blame.ignoreRevsFile .git-blame-ignore-revs` hides the one-off reformat from `git blame`
5. Ensure TypeScript compiles: `cd frontend && npx tsc -b` / `cd backend && npm run typecheck`. In `frontend/`, `tsc --noEmit` checks nothing: `tsconfig.json` only holds project references
6. **Verify coverage thresholds are met** (see Testing section below)
7. Commit (Conventional Commits, in English) and push the branch
8. Open a PR to `develop`. `gh pr create --body-file` ignores `.github/pull_request_template.md`: start the body from that file. Add the label that files the PR in the release notes: `breaking`, `feature`, `fix`, `dependencies`, `ci` or `docs`, or `skip-changelog` for a PR that brings nothing new to a release, such as the `develop` → `main` merge (`.github/release.yml`). CI runs automatically
9. Merge with a merge commit, the only method allowed (squash and rebase are disabled), once the required checks pass. Rulesets refuse direct pushes to `main` and `develop`, and require a PR with the checks `Backend`, `Frontend`, `Docker build (backend)`, `Docker build (frontend)` and `Smoke (docker compose)`; a PR to `main` also needs CodeQL results, with no new security alert of high severity or above and no new alert of level error. An admin can bypass them on a PR, but **agents never use `gh pr merge --admin`**: only the human bypasses, in an emergency
10. Release: pre-releases `vX.Y.Z-rc.N` are tagged on `develop`, final releases `vX.Y.Z` on `main` after the `develop` → `main` merge. The notes `docs/releases/vX.Y.Z.md` and the `UPGRADING.md` section are merged before the tag, and the branch is pushed before the tag. Every tag needs the human's agreement. Details: `README.md` ("Release") and `docs/plan/README.md` ("Releases")

## Testing Requirements

**Every new feature or bug fix MUST include tests.** A PR will not be considered ready for review until:

1. **Tests are written** covering the new/modified behavior (backend integration tests and/or frontend unit/integration tests)
2. **All tests pass**: `cd backend && npm test` and `cd frontend && npm test`
3. **Global coverage thresholds are met** (60% minimum on all metrics):
   - Statements >= 60%
   - Branches >= 60%
   - Functions >= 60%
   - Lines >= 60%
4. **Delta coverage on PRs** (80% minimum): at least 80% of new/modified lines must be covered by tests

Coverage is enforced automatically by CI. Run `npm test -- --coverage` in either package to check locally.

## CI/CD (GitHub Actions)

**CI** (`.github/workflows/ci.yml`) — runs on PRs and pushes to `main`/`develop`, and is called by the release workflow (`workflow_call`). Five jobs run in parallel:
- **Backend**: `npm ci` (postinstall: `prisma generate`) → `npm audit --omit=dev --audit-level=high` → `npm run db:check` (migrations match `schema.prisma`) → `npm run typecheck` → `npm run lint` → `npm run format:check` → `npm run build` → tests of `.github/scripts` → `npm run test:coverage` → delta coverage (80%, PRs only)
- **Frontend**: `npm ci` → `npm audit --omit=dev --audit-level=high` → `tsc -b` → `npm run lint` → `npm run format:check` → `npm run build` → bundle budget of the public menu and admin-free service worker precache (`.github/scripts/bundle-budget.mjs`, 140 kB gzip) → CSS media queries readable by Safari 16 → `npm run test:coverage` → delta coverage (80%, PRs only)
- **Docker build (backend)** and **Docker build (frontend)**: build each image for `linux/amd64`, without pushing it
- **Docker build (backend arm64 dependencies)**: builds the `prod-deps` stage of the backend image for `linux/arm64` under QEMU, as the release does (`npm ci` with `prisma generate`, native module checks), from the cache when nothing changed. The full `linux/arm64` images are only built at release. Not a required check yet (the rulesets are the human's)
- The Node jobs run on Node 26, the version used by the Docker images (`.nvmrc`); `engines` in both `package.json` require Node >= 26

**Smoke** (`.github/workflows/smoke.yml`) — runs on PRs to `main`/`develop`, on demand, and as the `smoke` job of the release workflow:
- Builds and starts `docker-compose.yml`, then runs `scripts/smoke/smoke.sh` through nginx: login, MCP `initialize` and `tools/list` with a read-only API token, 2.4 MB photo upload, photo still served after the backend container is recreated, backup export, link preview of a public menu for a messaging robot. Then `scripts/smoke/custom-uid.sh` recreates the backend with `CARTA_UID`/`CARTA_GID`: refused on volumes of uid 1000, then started after a `chown`, and `smoke.sh` again
- Locally, always in a dedicated compose project: `export COMPOSE_PROJECT_NAME=carta-smoke JWT_SECRET=$(openssl rand -hex 32) ADMIN_PASSWORD=$(openssl rand -hex 16)`, then `docker compose -p carta-smoke up -d --build --wait && ./scripts/smoke/smoke.sh`, then `docker compose -p carta-smoke down -v --remove-orphans --rmi local`, all in the same shell call (`smoke.sh` reads `COMPOSE_PROJECT_NAME` to recreate the backend). The default project is your local stack: `down -v` would delete its data (see the header of `smoke.sh`)

**E2E** (`.github/workflows/e2e.yml`, folder `e2e/`) — runs on PRs to `develop` and on demand. Not a required check yet (it becomes one after a few stable weeks):
- Builds and starts `docker-compose.yml` like Smoke, then runs the Playwright journeys in Chromium (`npm test` in `e2e/`): sign-in and sign-out, expired token, category → bottle → cocktail with a photo, menu with a section published and read by a guest, personal bottle menu, search, light theme, public pages at 375 px (no horizontal scroll, compact rows by default) and photo cards on a wider screen, 404 page, offline menu, backup export and restore, API page (OpenAPI viewer under the CSP of nginx, test request with the session). The `*.public.spec.ts` files also run on a Pixel 7 profile (Chromium too). A failure uploads the Playwright report (trace and screenshot of each failed test) and the container logs
- Locally, with a stack started in a dedicated compose project (`docker compose -p carta-e2e up -d --build --wait`, with `JWT_SECRET` and `ADMIN_PASSWORD` in the `.env` next to the compose file, which the config reads): `cd e2e && npm ci && npx playwright install chromium && npm test`, then `docker compose -p carta-e2e down -v --remove-orphans --rmi local`. `BASE_URL` points the tests elsewhere than `http://localhost`
- Rules for new journeys: the test creates its data through the API (`support/api.ts`, `AdminApi`) with `uniqueName()` and clicks through the interface only for what it is about; the database is never reset and keeps the data of earlier runs, so a list is searched, never read from its first page; no retry (a flaky test is fixed, not retried). The admin signs in once (`auth.setup.ts`, the login route counts failed attempts and the backup routes allow 10 requests per 15 minutes: restart the backend container when a local loop hits them); the backup journey signs in again after the restore, which ends every session

**CodeQL**: GitHub's default setup analyses `main` and the PRs to `main` only, so its check is required on `main` alone.

**Release** (`.github/workflows/release.yml`) — runs on tag push `v*`:
- `verify` refuses, before anything is built, a tag that is not `vX.Y.Z` or `vX.Y.Z-rc.N`, a final tag not reachable from `origin/main` or a pre-release not reachable from `origin/develop`, and a missing or invalid notes file (`docs/releases/`)
- `ci` runs the whole CI above and `smoke` the compose smoke (amd64 only), both on the tagged commit: no image is pushed unless both pass
- Builds the backend and frontend images for `linux/amd64` and `linux/arm64`, with SBOM and provenance attestations, and `APP_VERSION` set to the version (`dev` in any other build). A final release pushes `:X.Y.Z`, `:X.Y`, `:X` and `latest` to `ghcr.io/lulu300/carta-cocktail/{backend,frontend}`; a pre-release pushes `:X.Y.Z-rc.N` only
- Creates the GitHub Release: the notes file, the merged PRs since the previous tag, grouped by label, and the `docker pull` commands. A pre-release is marked as such
- A tag that published nothing (refused by `verify`, or failed in `ci` or `smoke`) can be deleted and pushed again once fixed; a failed `ci` or `smoke` caused by a flaky step can also be re-run with "Re-run failed jobs" in the Release run. A tag that pushed an image is never moved: tag the next version instead (`README.md`, "Release")

## Directory Structure

```
/
├── backend/                # Express API server (see backend/AGENTS.md)
├── frontend/               # React SPA served by nginx (see frontend/AGENTS.md)
├── docs/
│   ├── operations.md       # Operations guide (French): install, backups, upgrades, HTTPS
│   ├── plan/               # Action plan: tasks and tracking script
│   ├── releases/           # Release notes, one file per version
│   └── review/             # Review reports behind the plan
├── e2e/                    # Playwright journeys against the compose stack (CI "E2E" job)
├── scripts/
│   ├── smoke/              # Smoke test of the compose stack (CI "Smoke" job)
│   └── upgrade-test/       # Upgrade bench across released versions
├── uploads/                # Cocktail photos in development (UPLOAD_DIR default)
├── .github/                # Workflows, CI scripts, PR template, release notes categories
├── docker-compose.yml      # Local build: backend (127.0.0.1:3001) + frontend/nginx (host port 80 -> 8080)
├── docker-compose.prod.yml # Released images from ghcr.io, backend port not published
├── UPGRADING.md            # Required actions, version by version
└── .env.example            # Environment template
```

## Database Schema

```
User                    # Single admin (email + password hash)
CategoryType            # Dynamic types: SPIRIT, SYRUP, SOFT, custom
Category                # Bottle categories (type + desired stock)
Bottle                  # Inventory items (capacity, remaining%, apero/digestif flags)
Ingredient              # Non-bottle ingredients (garnishes, fresh items)
Unit                    # Measurement units with ml conversion factors
Cocktail                # Recipe definitions
CocktailIngredient      # Composition (source: BOTTLE | CATEGORY | INGREDIENT)
CocktailPreferredBottle # Preferred bottles for category-sourced ingredients
CocktailInstruction     # Recipe steps
Menu                    # Collections (type: COCKTAILS | APEROS | DIGESTIFS)
MenuCocktail            # Cocktails in menus (position, visibility)
MenuBottle              # Bottles in menus (position, visibility)
MenuBottleExclusion     # Bottles the admin removed from a system menu (never synced back)
MenuSection             # Menu groupings
SiteSettings            # Site name + favicon emoji
AppState                # Instance state: version that ran last, pending upgrade notice (kept live by a restore)
ApiToken                # API tokens of scripts and MCP clients: name, SHA-256 hash, scope, expiry (never in a backup)
```

## Key Architectural Decisions

- **Translations as JSON strings**: Entity names store translations as JSON strings in SQLite (`{"fr": "...", "en": "..."}`). Parsed with `JSON.parse()` at runtime.
- **Three ingredient source types**: `CocktailIngredient.sourceType` is `BOTTLE`, `CATEGORY`, or `INGREDIENT` - polymorphic via nullable FKs.
- **System menus**: "aperitifs" and "digestifs" menus are auto-created and non-deletable. Bottles sync automatically when `isApero`/`isDigestif` flags change.
- **Position-based ordering**: All list items use a `position` integer field for custom ordering.
- **Input validation**: every route validates its `params`, `query` and `body` with zod schemas (`backend/src/validation/`) through the `validate()` middleware, and reads the typed result with `valid(res)` (see `backend/AGENTS.md`, which names the one exception: the public cocktail routes answer 404 for an invalid id).

## Running Locally

```bash
# Backend (terminal 1)
cd backend && cp ../.env.example .env
# Edit backend/.env: JWT_SECRET (openssl rand -hex 32) and ADMIN_PASSWORD (at least 12 characters)
npm install && npm run db:deploy && npm run db:seed && npm run dev

# Frontend (terminal 2)
cd frontend && npm install && npm run dev
```

- Backend: http://localhost:3001
- Frontend: http://localhost:5173 (proxies /api to backend)
- Admin: the `ADMIN_EMAIL` / `ADMIN_PASSWORD` credentials of `backend/.env`. The backend refuses to start without a valid `JWT_SECRET`, and the seed refuses to create the admin without a valid `ADMIN_PASSWORD`

## API Structure

- **Public** (no auth): `/api/auth/login`, `/api/public/*`, `/api/health` (Docker healthcheck: status and version), `/api/openapi.json` (OpenAPI document of these public routes), `/uploads/*` (photos)
- **Protected** (JWT Bearer): All other `/api/*` routes, `/api/auth/me`, `/api/auth/logout-all` and `/api/openapi/full.json` (OpenAPI document of every route) included
- **MCP** (`/api/mcp`, F-15): Model Context Protocol over Streamable HTTP, with an API token or the session; each tool calls an API operation, and Code Mode's `search` and `execute` (off by default, a setting of the session) run the agent's code in a QuickJS sandbox (`backend/AGENTS.md`, "MCP server (F-15)")
- **OpenAPI**: each route carries its declaration (`apiDocs()`, see `backend/AGENTS.md`); the document is generated from the routes and their zod schemas, and the admin reads it on the API page (`/admin/api`)
- Auth middleware validates the session JWT or an API token (`Bearer carta_…`, created in Settings) and sets `req.userId`. A read-only token may only read; the token, account, Code Mode setting, `logout-all` and backup routes refuse every token (`SESSION_ONLY_ROUTES`, `backend/src/app.ts`)

## Languages

- English (en) - fallback
- French (fr)
- Both backend error messages and frontend UI are translated

## Docker

```bash
# .env next to the compose file: JWT_SECRET and ADMIN_PASSWORD (see README.md)
docker compose up --build
```

The frontend (nginx, non-root, uid 101) listens on 8080 in its container, published on host port 80. The backend runs as uid 1000 (`CARTA_UID`/`CARTA_GID`), on port 3001, bound to `127.0.0.1` by `docker-compose.yml` and not published by `docker-compose.prod.yml`. Volumes: `db-data` (SQLite, `/app/data`), `uploads` (photos, `/app/uploads`). Operations (install, backups, upgrades, HTTPS): `docs/operations.md`.
