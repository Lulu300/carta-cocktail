# Upgrade test bench

Replays Carta Cocktail upgrades with Docker on a copy of a real production database, then checks that the instance still works after each jump. Run it on the last pre-release before tagging a final release (see "Releases" in `docs/plan/README.md`).

```bash
node scripts/upgrade-test/run.mjs --fixture ~/carta-fixtures/ami --layout friend --path 1.4.0,1.5.0,1.6.0-rc.1
node scripts/upgrade-test/run.mjs --fixture ~/carta-fixtures/ami --layout official --path 1.4.0,1.6.0-rc.1 --mode conformant
node scripts/upgrade-test/run.mjs --fixture ~/carta-fixtures/ami --layout friend --path 1.11.0,local
node scripts/upgrade-test/run.mjs --clean-all      # remove what a --keep or killed run left behind
node --test scripts/upgrade-test/test/*.test.mjs  # unit tests of the bench
```

Needs Node 20 or newer and Docker with Compose v2. No npm dependency.

Current releases publish both `linux/amd64` and `linux/arm64` images. The bench selects `linux/amd64` for every published version on the upgrade path, including on Apple Silicon where emulation can take several minutes. A `local` step uses the Docker server's platform.

## Fixture

A folder, **never stored in this repository** (it holds personal data), with:

| File | Content |
|---|---|
| `carta_cocktail.db` | the production database, copied while the backend was stopped |
| `uploads.tgz` | the photos: a flat `uploads/` folder, files named as in `Cocktail.imagePath` |

The bench never writes to the fixture. It works on copies in the system temp folder (`$TMPDIR/carta-upgrade-test/`). Before anything else, it copies the database under a temporary name, replaces the admin email with `admin@example.test` and the password hash with a bcrypt hash of a random test password, wipes the freed pages (`PRAGMA secure_delete = ON`, then `VACUUM`), and only then gives the copy its final name. The real credentials are never used nor shown.

## Options

| Option | Meaning |
|---|---|
| `--fixture <dir>` | fixture folder (required) |
| `--layout <name>` | `friend` or `official`, see below (required) |
| `--path <list>` | versions in order, e.g. `1.4.0,1.5.0,1.6.0-rc.1` (required). `local` builds the backend and frontend images from the checkout |
| `--mode <mode>` | `naive`, `conformant` or `both` (default) |
| `--local-version <v>` | release notes followed by a `local` step, see below |
| `--report-dir <dir>` | default `<fixture>/../upgrade-test-reports/<date>/` |
| `--timeout <s>` | wait for each backend start, default 300 |
| `--inject-duplicate` | add a duplicate category name to the working copy, to replay the refusal of a failed migration, see below |
| `--keep` | keep the containers, volumes and work folder of a run that failed |
| `--clean-all` | remove every `carta-ut-*` container, volume and network and `$TMPDIR/carta-upgrade-test/`, then exit |

**`local` step.** It builds the images from the checkout, which is newer than any published version: by default it follows the notes of the minor release after the newest hook file and the newest version of the path (`1.12.0` when the newest hook file is `1.11.0`). The jump to it therefore goes up and crosses every hook file, including one already added for a release in preparation. `--local-version` forces another version (`--local-version 1.12.0`); it takes priority over the default and must still be newer than the step before `local`. A path that goes down is refused, and when a `local` step is involved the message points to `--local-version`.

**`--inject-duplicate`.** Before the row counts of reference are taken, the bench copies one category of the working copy under a new id, with the same name. The `schema_integrity` migration (v1.8.0) creates the unique index `Category_name_key` and fails on it. The report only gives the number of rows added. On each step whose version refuses duplicate names (`uniqueCategoryNames` in the profile), the refusal of the failed migration (`FAILED_MIGRATION_REFUSAL`) is required, in both modes: a start that goes through, or a start refused for another reason, fails the check `injected duplicate refused`, whose detail names the refusal found. The refused start is expected, with the reason of the injected duplicate instead of the one of the notes; in conformant mode, so is the database copy that the new image refuses through the failed migration (`checkDatabaseCopy`, v1.6.0 Before 4), whose detail names the refusal found in its logs. The bench gives the copy folder to uid 1000 first, so that a copy is not refused for "cannot write to". A copy that starts, even with missing log lines or an outdated migration status, or that is refused for another reason (before the migrations, or with no known message), stays an unexpected failure. The refusal itself is still checked: its message must be in `profile.refusals`, and the database check of that refusal must pass. A start refused before any migration runs (`UNWRITABLE_REFUSAL`: in naive mode on the `official` layout, v1.12.0 cannot write to the named volumes that the root images filled) has not tested the duplicate: `injected duplicate refused` is then skipped (not applicable), and the refused start is judged with the reason of the notes, as without the option. In conformant mode, `chownMounts` gives the folders to uid 1000 first, so that refusal stays an unexpected failure. Use a direct jump from a version before v1.8.0 to a version that ships the failed-migration refusal (C-18: v1.12.0 and later, or `local`), for example `--path 1.4.0,local`. A jump to v1.8.0 up to v1.11.0 stops on the Prisma error `P3018` without that message: the refusal is not recognised, `injected duplicate refused` fails, and the database gets the strict check, which fails. The option is refused (exit code 2) when the path starts at v1.8.0 or later (the first start would already be refused), when the fixture already has `Category_name_key` (taken from a v1.8.0 or newer instance), or when it has no category to copy.

Exit code: `0` when every check gives the expected result, `1` when a check or a required action fails unexpectedly, `2` for a setup error (wrong option, missing fixture, image not found), `130` when the run was interrupted (Ctrl+C or `SIGTERM`).

## Layouts

A layout is a folder in `layouts/` with a `layout.mjs`, one compose template per compose file generation (`compose-<version>.yml`) and an env file template. Placeholders (`{{BACKEND_IMAGE}}`…) are filled in by the bench; ports are published on `127.0.0.1` with free host ports (`"127.0.0.1::<container port>"`). The bench reaches the frontend on the container port published by the current generation: 80 up to `compose-1.5.0.yml`, 8080 from `compose-1.8.0.yml` (non-root nginx).

- **`friend`**: a self-hosted setup seen in the field. Bind mounts `./data:/app/data` and `./uploads:/uploads` (photos where v1.4.0 wrote them), secrets in an `env_file` holding only `JWT_SECRET` (46 characters) and `ADMIN_PASSWORD` (6 characters), `ADMIN_EMAIL` and `DATABASE_URL` in `environment`, an external network, `:latest` images. The bench uses random values of the same lengths.
- **`official`**: `docker-compose.prod.yml` as published, with the named volumes `db-data` and `uploads`, and a `.env` with `JWT_SECRET`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`. As with a real v1.4.0 install, the photos start inside the backend container, in `/uploads`.

## Modes and hook files

- **naive**: only the image tags change.
- **conformant**: before and after each jump, the bench applies the required actions of the release notes of every version crossed by the jump, oldest first (1.4.0 → 1.6.0-rc.1 applies the 1.5.0 then the 1.6.0 actions). A pre-release follows the notes of its target version.

**First step.** The fixture comes from a v1.4.0 instance (the oldest hook file, `hooks/1.4.0.mjs`), and the layout starts from the compose file of that version (`initialGeneration`). A path that starts later (`--path 1.8.0,local`) reaches its first version from the fixture as a conformant jump from v1.4.0 would, **in both modes**: the start applies the required actions of the notes crossed since v1.4.0 (photos moved to `/app/uploads`, compose file of the generation, `JWT_SECRET`, data folders given to uid 1000…), listed in its table, and its checks are judged as in conformant mode. The path thus starts from an instance set up as the notes say, whatever its first version: any failure of the first start, photos included, is unexpected, and naive mode skips the actions on the jumps of the path only. Without this, naive mode would start from an instance already broken (photos on a folder the version no longer reads, frontend port, data folders owned by root) and hide what the next jump breaks. To replay a naive upgrade from the fixture, start the path at `1.4.0`. One difference with a real instance: on a `friend` path that starts after v1.4.0, the 6-character `ADMIN_PASSWORD` stays in the env file. The v1.4.0 seed never ran, so the admin keeps the 20-character test password, and `changeWeakAdminPassword` (v1.5.0 After 2) has no weak password to change, so it does not remove the variable either. This has no effect on the checks: from v1.5.0, the backend only reads `ADMIN_PASSWORD` to create the admin or with `ADMIN_RESET_PASSWORD=true`.

`hooks/<version>.mjs` describes one release:

- `profile`: how the version behaves (upload folder, migrations, journal mode, expected log lines, known bugs, clean refusals). A version without a hook file inherits the profile of the previous one.
  - `uniqueCategoryNames`: the release refuses two categories with the same name (v1.8.0), see `--inject-duplicate`.
  - `refusals`: the clean refusals that the release adds, defined in `lib/checks.mjs`; they add up with the ones of older releases. `BASELINE_REFUSAL` (v1.6.0): a `db push` database that does not match `0_init`. `UNWRITABLE_REFUSAL` (v1.12.0, D-01): the backend, which runs as uid 1000, cannot write to `/app/data` or `/app/uploads`; the entrypoint checks this before the backup and the migrations. `FAILED_MIGRATION_REFUSAL` (v1.12.0, C-18): a migration that fails, for example on duplicates.
- `before` / `after`: the required actions, each linked to its step in the notes. Actions are implemented in `lib/actions.mjs` and follow the notes for any layout, from what `docker inspect` shows:
  - `rescueUploads`: copies the photos out of the old container, unless their folder is a mount;
  - `checkPhotoMount`: on v1.5.0, checks that `/app/uploads` is a mount, and copies the photos out if it is not;
  - `restoreUploads`: refuses to copy unless the target is a mount, copies the rescued photos, then checks that a photo is served (`wget` inside the container);
  - `ensureJwtSecret`: in the layout's env file (`.env`, or the `env_file` that holds the secrets);
  - `updateCompose`: switches to another compose template of the layout (`compose-<generation>.yml`), which holds the changes the notes ask for that setup;
  - `requireStarted`: the version started earlier on the path, or `directFrom` allows a direct jump from that release line;
  - `copyDatabase`, `checkDatabaseCopy`: copy of the database files with the backend stopped (volume or data folder), and check of a second copy with the new image;
  - `changeWeakAdminPassword`: an admin password that is `admin123` or shorter than 12 characters is changed through Settings > Admin Profile, and a short `ADMIN_PASSWORD` is removed from the env file. The bench then logs in with the new password;
  - `chownMounts`: gives the volumes and host folders mounted on `destinations` (for example `/app/data` and `/app/uploads`) to `owner` (`uid:gid`) with the helper image, before a jump to an image that no longer runs as root. The mounts come from `docker compose config` on the compose file of the current generation (after the `updateCompose` actions of the jump), not from the stopped container, which may still come from an older generation (`friend` layout: `./uploads` on `/uploads` until v1.5.0);
  - `manual`: reported, not automated.
- `naiveMayFail`: what the notes say breaks when the actions are skipped. In naive mode, these failures, and the ones already present at the previous step, are reported as expected and do not change the exit code. When the layout mounts the photos on a folder that the version no longer reads (`friend` from v1.5.0), the report gives that cause instead of the reason of the notes.

A conformant step that skips a required action (`requireStarted` on a path that does not start v1.5.0, for example) is marked "required action(s) not met" in the summary, even when its checks pass.

Add a hook file for each release that has required actions, in the same pull request as its release notes.

## Checks

After each start or jump:

| Check | How |
|---|---|
| Start, or clean refusal | API ready line, or container stopped/restarting. A refusal must print a message of `profile.refusals`. The `0_init` and "cannot write" refusals (or an unknown one) must leave the database file unchanged. A failed migration stays in the database (SQLite migrations are not transactional): the newest `pre-migrate-*.db` copy must then have the SHA-256 of the database before the jump, and the row counts below must show no loss. The exit code comes from the last `die` event: under `restart: unless-stopped`, the state shows the attempt that runs again (code 0) |
| Log lines | `profile.startupLogs`, plus `profile.baselineLogs` on the first start of a database created by `db push` (backup `pre-migrate-*`, `0_init` baseline) |
| `prisma migrate status` | versions with migrations |
| Admin login | `POST /api/auth/login` then `/api/auth/me`. v1.4.0 rewrites the admin password from `ADMIN_PASSWORD` at each start: from then on the bench expects that password, and checks it still works after each jump |
| Public API | menu list, each public menu, each cocktail recipe of a public menu |
| Photos | each `Cocktail.imagePath`, through the backend (group `images`) and through the frontend nginx of the same version (group `frontendImages`). `frontendImages` may fail whenever `images` may, for the same reason, unless a hook gives it its own `naiveMayFail` entry |
| Upload folder | the upload folder of the version is on a mount, so photos survive a container recreation |
| Database | backend stopped, on a copy of the database files read from a read-only mount (opening the live database would checkpoint its WAL and change what the next version gets): row count of each table vs the fixture (no loss), `PRAGMA integrity_check`, journal mode, `pre-migrate-*` backup |

## Report and cleanup

The Markdown report has a summary table, then one table per step and per mode. It holds counts and statuses only: no email, hash, name or other data read from the database. Raw container logs stay in the work folder, which is deleted with the rest.

Containers, volumes and networks are prefixed with `carta-ut-<run id>` and removed at the end of each run, unless the run failed with `--keep`. Work folders are deleted through the helper image first (`rm -rf` in a container): the containers run as root, and on Linux the backups they write cannot be deleted by the current user. A cleanup error is printed and added to the report, but never replaces the result of the run.

**Interrupted run.** On Ctrl+C (`SIGINT`) or `SIGTERM`, the bench removes the containers, volumes, networks and work folders of the current run (both modes, and the container that checks the database copy), then exits with code `130`. The handler runs as soon as the current `docker` command returns. `--clean-all` removes what is left after a `kill -9` or a `--keep` run.

The helper image `carta-upgrade-test-sqlite:1` (Alpine with `sqlite3`) and the `local` images are kept between runs.
