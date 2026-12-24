# Upgrading Carta Cocktail

This guide lists the actions required to upgrade an existing instance, version by version.

1. **Find your version**: the image tag in your `docker-compose.prod.yml` (`backend:1.5.0` is v1.5.0). If you use `:latest` and pulled it before v1.5.0, you run v1.4.0 or older.
2. **Apply the section of every version newer than yours, from the oldest to the newest.** Sections are listed below from the newest to the oldest. A version without a section, or marked "No required action", needs nothing beyond `pull` and `up -d`. You can skip the intermediate versions only where a section says so (from v1.4.x straight to v1.6.0, for example), and their actions still apply.
3. **Do the "Before upgrading" actions before pulling the new image.** The new version cannot remind you of them in time: some of them must be done while the old container still runs, and without others the new version may refuse to start. This file is the reference.
4. Then pull and restart, and do the "After upgrading" actions:

   ```bash
   docker compose -f docker-compose.prod.yml pull
   docker compose -f docker-compose.prod.yml up -d
   ```

Pre-releases (`vX.Y.Z-rc.N`) are not listed: they use the section of their target version `vX.Y.Z`. The detailed changes of each version are in its [GitHub Release](https://github.com/Lulu300/carta-cocktail/releases) and in [`docs/releases/`](docs/releases/).

We recommend pinning the images to a version (`:1.24.0`, or `:1.24` to follow its patch releases; these `:X.Y` tags exist from v1.12.0 on) instead of `:latest`, so that an upgrade only happens when you have read this guide.

To restore a backup made by an older version, see [Restoring a backup from an older version](#restoring-a-backup-from-an-older-version), at the end of this guide.

The commands below assume the default `docker-compose.prod.yml`, run from its folder. Adapt the file name and the service name `carta-cocktail-backend` if yours differ.

## v1.24.0

**Breaking for backups:** the backend starts without any action, but the backup export and restore now refuse a backup with missing photos, and the export refuses a ZIP above the restore limits (5,000 entries, 200 MiB, 500 MiB once extracted). A scheduled export needs the new script. There is no migration since v1.23.0, and `docker-compose.prod.yml` has not changed since v1.19.0. Release notes: [`docs/releases/v1.24.0.md`](docs/releases/v1.24.0.md).

Instances older than v1.12.0: upgrade to v1.12.0 first, following the [v1.12.0 section](#v1120) (and the sections before it), check that it works, then apply this one.

**Testing a pre-release**: use `:1.24.0-rc.1` instead of `:1.24.0` for both images, and expect that version in `/api/health`. Follow [this section](https://github.com/Lulu300/carta-cocktail/blob/v1.24.0-rc.1/UPGRADING.md#v1240) and [`docs/operations.md`](https://github.com/Lulu300/carta-cocktail/blob/v1.24.0-rc.1/docs/operations.md) on the `v1.24.0-rc.1` tag: until the final release, the `main` branch still has the old export script and the old cold copy commands. In the restore test script, set `VERSION=1.24.0-rc.1`. `:1.24` and `:latest` do not point to a pre-release.

### Before upgrading

If you don't schedule exports, skip steps 1 and 3.

1. **Suspend the scheduled export** (cron job or script that calls `GET /api/backup/export`), and keep the last ZIP that you have restored successfully. An older backend can answer 200 with a ZIP that cannot be restored.
2. **Make a cold copy of the database and the photos** with the script of [`docs/operations.md`](docs/operations.md#sauvegarde-à-froid-des-volumes) ("Sauvegarde à froid des volumes"). Save it as `carta-cold-backup.sh` in the folder of the compose file, then run it there. The site is unavailable during the copy.

   ```bash
   sh carta-cold-backup.sh
   ```

   - **Before you answer `y`**, check that the container, its folder and the two sources it shows belong to this installation. A source is a Docker volume (`volume`) or a folder of the host (`bind`). Don't type volume names by hand: the Compose project is not always named after the folder, and `docker run -v` creates an empty volume when the name is wrong.
   - **Wait for `Copy checked`.** The script has then read both archives and found the SQLite database in the first one. An empty photo folder is accepted, and is normal only if no cocktail has a photo.
   - **Store the new `carta-cold-…` folder on another machine.** The script never overwrites an earlier copy. It leaves the backend stopped, so that nothing is entered between the copy and the upgrade. If you don't upgrade right away, start it again with the command it prints.
3. **Replace the export script** with the one of [`docs/operations.md`](docs/operations.md#export-automatique-par-cron) ("Export automatique par cron"), and leave the job disabled. It needs `curl`, `jq`, `mktemp` and `unzip` on the host. The backend now prepares the ZIP in its temporary folder: allow disk space for a copy of the database and a ZIP of up to 200 MiB per simultaneous export.
4. **Pin both images** to `:1.24.0`, or to `:1.24` to follow the 1.24.x patch releases (`:1.23` does not move to 1.24.0):

   ```yaml
   image: ghcr.io/lulu300/carta-cocktail/backend:1.24.0
   image: ghcr.io/lulu300/carta-cocktail/frontend:1.24.0
   ```

Then pull and start:

```bash
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d --wait
```

### After upgrading

1. **Check the version.** The answer is `{"status":"ok","version":"1.24.0"}`. Replace `80` if your compose file publishes the frontend on another port:

   ```bash
   curl -fsS http://localhost:80/api/health
   ```

2. **Export a new backup and restore it on a separate test installation** of the same version. If you schedule exports, make that backup by running the new script by hand, with `CARTA_BACKUP_DIR` set to an empty folder.

   Create the test installation with the script of [`docs/operations.md` › "Tester une restauration"](docs/operations.md#tester-une-restauration), not by copying your folder. **With the same Compose project name, even `up --no-start` takes over the containers and volumes in service.** The script uses a new project name, new volumes, a new secret and a local port, and checks that nothing is shared with the installation in service. Keep `-p` and that project name in every command of the test.

   Check the port in the address bar before you restore: a restore replaces all the data of the instance it runs on. Don't write to the test from another tab, a script or an MCP client meanwhile. Then check the recipes and their photos. If the export is refused:

   - **missing photos**: follow [`docs/operations.md` › "Photos principales manquantes"](docs/operations.md#photos-principales-manquantes);
   - **limit exceeded**: follow [`docs/operations.md` › "Limites et récupération"](docs/operations.md#limites-et-récupération), and keep making cold copies of both volumes;
   - **photos being changed**: wait until the changes are finished, then export again.
3. **Re-enable the scheduled export** only once that restore has worked, then watch its exit code. The download starts later than before. If a large export times out, in nginx (60 s without an answer) or in your own reverse proxy, use cold copies.

Worth checking after the upgrade:

- **Cocktails that became unavailable.** A recipe that asks for a given bottle and also for its category now needs enough stock for both. No setting restores the old count.
- **"No preferred bottle available"** may appear on a recipe whose preferred bottle has moved to another category. Untick that bottle in the recipe, or move it back.
- **Scripts and MCP clients** that import, export or write recipes: some requests that used to succeed now answer 400 or 409, see [the "API and MCP" section of the notes](docs/releases/v1.24.0.md#api-and-mcp). If an MCP tool fails, refresh the tool list or reconnect the client.

### Rolling back

- **To v1.23.x**: suspend the scheduled export first, then pin the images back to `:1.23`. The database needs no restore and keeps what was entered since the upgrade. Leave the export suspended: v1.23.x does not check its ZIPs. Make cold copies instead.
- **To a version older than v1.23.0**, if you came straight from it: the upgrade also applied the migrations in between. Restore the `pre-migrate` copy as in [`docs/operations.md`](docs/operations.md#retour-arrière) ("Retour arrière") or [README › "Restoring a pre-migration backup"](README.md#restoring-a-pre-migration-backup). What was entered since the upgrade is lost, and the copy brings back its sessions: set a new `JWT_SECRET` afterwards, as in [Signing in after a restore](#signing-in-after-a-restore).

## v1.23.0

No required action. `docker-compose.prod.yml` has not changed since v1.19.0. Pin both images to `:1.23.0`, or `:1.23` to follow the 1.23.x patch releases (`:1.22` does not move to 1.23.0), then pull and restart. At the first start, the backend copies the database to `backups/pre-migrate-<date>.db` and applies one migration, `20261201120000_unit_plural_menu_display`, which adds plurals and translations to units: no existing value changes. This release makes the admin explain what it shows (shortages, availability, menus, inventory, imports), makes units readable on the public menu, and updates `cross-spawn` (security). Release notes: [`docs/releases/v1.23.0.md`](docs/releases/v1.23.0.md).

Instances older than v1.12.0: upgrade to v1.12.0 first, following the [v1.12.0 section](#v1120) (and the sections before it), check that it works, then apply this one.

**Testing a pre-release**: use `:1.23.0-rc.N` instead of `:1.23.0`.

Worth checking after the upgrade:

- **Admin > Units**: units you renamed or created yourself get an empty plural; until you fill it in, the menu shows their abbreviation for quantities above 1. « Piece » now shows the quantity alone; « Dash », « Teaspoon », « Tablespoon », « Cup » and the other default units without a ml factor, such as the gram, are now written in full.
- **A cocktail with an empty recipe** is now shown as unavailable to guests, on menus already published too.
- **If the backend does not start**, its log names the failed migration and the `pre-migrate` copy to restore: follow [README › "Recovering from a failed migration"](README.md#recovering-from-a-failed-migration).
- **Rolling back to v1.22.x.** Restore the `pre-migrate` copy made at the upgrade, then pin the images back to `:1.22`: [`docs/operations.md`](docs/operations.md#retour-arrière) ("Retour arrière") or [README › "Restoring a pre-migration backup"](README.md#restoring-a-pre-migration-backup). What was entered since the upgrade is lost, and the copy brings back its sessions: set a new `JWT_SECRET` afterwards, as in [Signing in after a restore](#signing-in-after-a-restore).

## v1.22.0

No required action, no migration. `docker-compose.prod.yml` has not changed since v1.19.0. Pin both images to `:1.22.0`, or `:1.22` to follow the 1.22.x patch releases (`:1.21` does not move to 1.22.0), then pull and restart. This release brings a new look, « Comptoir », a public menu that uses the whole screen and opens as a compact list on a phone, doses readable on any photo, and the MCP connection details in Settings. Release notes: [`docs/releases/v1.22.0.md`](docs/releases/v1.22.0.md).

Instances older than v1.12.0: upgrade to v1.12.0 first, following the [v1.12.0 section](#v1120) (and the sections before it), check that it works, then apply this one.

**Testing a pre-release**: use `:1.22.0-rc.N` instead of `:1.22.0`.

Worth checking after the upgrade:

- **Cocktails without a section** now come at the end of the public menu, without a heading.
- **A menu opened offline** keeps the old look until it is loaded once with the network.
- **Rolling back to v1.21.x**: pin the images back to `:1.21`; the database needs no restore.

## v1.21.1

No required action, no migration. `docker-compose.prod.yml` has not changed since v1.19.0. With `:1.21`, a `pull` and a restart are enough; otherwise pin both images to `:1.21.1`. This patch release brings patch updates of frontend dependencies and changes how the backend mounts its API routes, with no change of behavior. Release notes: [`docs/releases/v1.21.1.md`](docs/releases/v1.21.1.md).

**Testing a pre-release**: use `:1.21.1-rc.N` instead of `:1.21.1`.

**Rolling back to v1.21.0**: pin the images back to `:1.21.0`; the database needs no restore.

## v1.21.0

No required action. `docker-compose.prod.yml` has not changed since v1.19.0. Pin both images to `:1.21.0`, or `:1.21` to follow the 1.21.x patch releases (`:1.20` does not move to 1.21.0), then pull and restart. At the first start, the backend copies the database to `backups/pre-migrate-<date>.db` and applies two migrations: `20261127180000_api_tokens` adds an empty table of API tokens, and `20261127200000_site_code_mode` adds the Code Mode setting, off. No existing value changes. This release adds an API page in the admin, API tokens and an MCP server for AI agents, with an optional Code Mode that is off by default. Release notes: [`docs/releases/v1.21.0.md`](docs/releases/v1.21.0.md).

Instances older than v1.12.0: upgrade to v1.12.0 first, following the [v1.12.0 section](#v1120) (and the sections before it), check that it works, then apply this one.

**Testing a pre-release**: use `:1.21.0-rc.N` instead of `:1.21.0`.

Worth checking after the upgrade:

- **"Sign out everywhere" and backup restores now delete every API token**, and a restore also turns Code Mode off. Create the tokens of your scripts and agents again afterwards, and turn Code Mode on again in Settings if you use it.
- **If the backend does not start**, its log names the failed migration and the `pre-migrate` copy to restore: follow [README › "Recovering from a failed migration"](README.md#recovering-from-a-failed-migration).
- **Rolling back to v1.20.x.** Restore the `pre-migrate` copy made at the upgrade, then pin the images back to `:1.20`: [`docs/operations.md`](docs/operations.md#retour-arrière) ("Retour arrière") or [README › "Restoring a pre-migration backup"](README.md#restoring-a-pre-migration-backup). What was entered since the upgrade is lost, API tokens included, and the copy brings back its sessions: set a new `JWT_SECRET` afterwards, as in [Signing in after a restore](#signing-in-after-a-restore).

## v1.20.0

No required action. `docker-compose.prod.yml` has not changed since v1.19.0. Pin both images to `:1.20.0`, or `:1.20` to follow the 1.20.x patch releases (`:1.19` does not move to 1.20.0), then pull and restart. At the first start, the backend copies the database to `backups/pre-migrate-<date>.db` and applies one migration, `20261127120000_site_embed_origins`, which adds an empty list of sites allowed to embed the public menu: no existing value changes. The images now run on Node 26. Release notes: [`docs/releases/v1.20.0.md`](docs/releases/v1.20.0.md).

Instances older than v1.12.0: upgrade to v1.12.0 first, following the [v1.12.0 section](#v1120) (and the sections before it), check that it works, then apply this one.

**Testing a pre-release**: use `:1.20.0-rc.N` instead of `:1.20.0`.

Worth checking after the upgrade:

- **If you embed the menu behind a reverse proxy**: it must not add its own `X-Frame-Options` or CSP to `/menu/` pages, and an HTTPS site can only frame an instance served over HTTPS.
- **If the backend does not start**, its log names the failed migration and the `pre-migrate` copy to restore: follow [README › "Recovering from a failed migration"](README.md#recovering-from-a-failed-migration).
- **Rolling back to v1.19.x.** Restore the `pre-migrate` copy made at the upgrade, then pin the images back to `:1.19`: [`docs/operations.md`](docs/operations.md#retour-arrière) ("Retour arrière") or [README › "Restoring a pre-migration backup"](README.md#restoring-a-pre-migration-backup). What was entered since the upgrade is lost, and the copy brings back its sessions: set a new `JWT_SECRET` afterwards, as in [Signing in after a restore](#signing-in-after-a-restore).

## v1.19.0

No required action, no migration. Pin both images to `:1.19.0`, or `:1.19` to follow the 1.19.x patch releases (`:1.18` does not move to 1.19.0), then pull and restart. This release makes the public menu installable and readable offline (service worker), adds an optional light theme to it, and stores new photos as optimized WebP copies; at the first start, the backend adds reduced copies of existing photos in the background without touching the originals. Release notes: [`docs/releases/v1.19.0.md`](docs/releases/v1.19.0.md).

Instances older than v1.12.0: upgrade to v1.12.0 first, following the [v1.12.0 section](#v1120) (and the sections before it), check that it works, then apply this one.

**Testing a pre-release**: use `:1.19.0-rc.N` instead of `:1.19.0`.

Worth checking after the upgrade:

- **Behind a reverse proxy or a CDN that caches**: `/sw.js` must not be cached, otherwise browsers keep an old version of the public menu.
- **Rolling back to v1.18.x.** Pin the images back to `:1.18`; the database needs no restore. Browsers that visited v1.19 keep its service worker and may keep showing the v1.19 public menu: v1.18 answers `/sw.js` with its home page, which browsers refuse as a worker, so they never remove it by themselves. Clear the site data on those browsers, as in [docs/operations.md › "Désinscrire un service worker bloqué"](docs/operations.md#désinscrire-un-service-worker-bloqué) (step 2).

## v1.18.0

No required action, no migration. Pin both images to `:1.18.0`, or `:1.18` to follow the 1.18.x patch releases (`:1.17` does not move to 1.18.0), then pull and restart. This release adds link previews for shared menus and cocktails, a "Sign out everywhere" button, self-hosted fonts and translated stock warnings. Release notes: [`docs/releases/v1.18.0.md`](docs/releases/v1.18.0.md).

Instances older than v1.12.0: upgrade to v1.12.0 first, following the [v1.12.0 section](#v1120) (and the sections before it), check that it works, then apply this one.

**Testing a pre-release**: use `:1.18.0-rc.N` instead of `:1.18.0`.

Worth checking after the upgrade:

- **Behind an HTTPS reverse proxy** (optional): set `PUBLIC_BASE_URL=https://<your domain>` in `.env`, so that link previews use the right address (see [README › "Environment Variables"](README.md#environment-variables)). The `docker-compose.prod.yml` of v1.17.0 and older does not pass it: download the new file, or add `- PUBLIC_BASE_URL=${PUBLIC_BASE_URL:-}` at the end of the `environment` list of `carta-cocktail-backend`. The backend refuses to start with a value that is not an `http` or `https` address.
- **Rolling back to v1.17.x.** Pin the images back to `:1.17`. There is no migration, so the database needs no restore.

## v1.17.0

No required action. `docker-compose.prod.yml` has not changed since v1.16.0. Pin both images to `:1.17.0`, or `:1.17` to follow the 1.17.x patch releases (`:1.16` does not move to 1.17.0), then pull and restart. At the first start, the backend copies the database to `backups/pre-migrate-<date>.db` and applies one migration, `20261126120000_app_state`, which adds an empty one-row table: no existing row changes. This release adds an upgrade guide to the admin. From the next upgrade on, a banner lists the required actions of the versions you skipped; this guide stays the reference. Release notes: [`docs/releases/v1.17.0.md`](docs/releases/v1.17.0.md).

Instances older than v1.12.0: upgrade to v1.12.0 first, following the [v1.12.0 section](#v1120) (and the sections before it), check that it works, then apply this one.

**Testing a pre-release**: use `:1.17.0-rc.N` instead of `:1.17.0`.

Worth checking after the upgrade:

- **If you build the backend image yourself** (custom compose file or `docker build`), add the `releases` build context: `additional_contexts: { releases: ./docs/releases }` under `build:` (Docker Compose 2.17 or later), or `--build-context releases=./docs/releases`. Otherwise the build fails. The published images need nothing.
- **If the backend does not start**, its log names the failed migration and the `pre-migrate` copy to restore: follow [README › "Recovering from a failed migration"](README.md#recovering-from-a-failed-migration).
- **Rolling back to v1.16.x.** Restore the `pre-migrate` copy made at the upgrade, then pin the images back to `:1.16`: [`docs/operations.md`](docs/operations.md#retour-arrière) ("Retour arrière") or [README › "Restoring a pre-migration backup"](README.md#restoring-a-pre-migration-backup). What was entered since the upgrade is lost, and the copy brings back its sessions: set a new `JWT_SECRET` afterwards, as in [Signing in after a restore](#signing-in-after-a-restore).

## v1.16.0

No required action, no migration. Pin both images to `:1.16.0`, or `:1.16` to follow the 1.16.x patch releases (`:1.15` does not move to 1.16.0), then pull and restart. This release adds personal aperitif and digestif menus, makes the bottle and cocktail imports safer, and fixes a security advisory (GHSA-mjcw-gfh6-3cxm). Release notes: [`docs/releases/v1.16.0.md`](docs/releases/v1.16.0.md).

Instances older than v1.12.0: upgrade to v1.12.0 first, following the [v1.12.0 section](#v1120) (and the sections before it), check that it works, then apply this one.

**Testing a pre-release**: use `:1.16.0-rc.N` instead of `:1.16.0`.

Worth checking after the upgrade:

- **HSTS.** The backend no longer sends `Strict-Transport-Security`. If your site is served over HTTPS and relies on it, enable it in your reverse proxy (see [`docs/operations.md`](docs/operations.md#https) › HTTPS) or with the commented line of `frontend/security-headers.conf`.
- **Rolling back to v1.15.x.** Pin the images back to `:1.15`. There is no migration, so the database needs no restore.

**If you download `docker-compose.prod.yml` again** (optional): the new file passes `SQLITE_WAL`, `JWT_EXPIRES_IN`, `LOGIN_RATE_LIMIT`, `API_RATE_LIMIT`, `TRUST_PROXY` and `CORS_ORIGIN` from `.env` (see [README › "Environment Variables"](README.md#environment-variables)), and its frontend healthcheck probes `/healthz`, which keeps the probes out of the access log.

- Put in `.env` the variables you had added by hand to the `environment` list of `carta-cocktail-backend`, such as `SQLITE_WAL=false` for a database on a network share (see [README › "Database files and network shares"](README.md#database-files-and-network-shares)).
- If you put such a line back in the new file instead, keep it at the end of the `environment` list. Otherwise the empty entry below it wins, and the variable goes back to its default without a warning.
- If you read these variables from an `env_file`, move them to `.env` or remove their lines from the new file, for the same reason.
- A value already in `.env`, which Docker ignored until now, starts to apply. Check these values before you restart: the backend refuses to start with a value it cannot read (`JWT_EXPIRES_IN`, `LOGIN_RATE_LIMIT`, `API_RATE_LIMIT`, `TRUST_PROXY`), as outside Docker.

## v1.15.0

No required action. `docker-compose.prod.yml` has not changed since v1.12.0: pin both images to `:1.15.0`, or `:1.15` to follow the 1.15.x patch releases (`:1.14` does not move to 1.15.0), then pull and restart. At the first start, the backend copies the database to `backups/pre-migrate-<date>.db` and applies one migration, `20261124120000_category_type_relation`: the type of a category becomes a foreign key to the list of category types. No category is refused, changed or lost. A type used by a category but missing from the list is created in gray, without translations; the backend already did this at every start, so on an instance in service the migration normally creates none. Category types whose name has spaces around it, or no name, can now be edited and deleted correctly from Categories > Manage Types. The backup screen now refuses an archive larger than 200 MB before sending it. Release notes: [`docs/releases/v1.15.0.md`](docs/releases/v1.15.0.md).

Instances older than v1.12.0: upgrade to v1.12.0 first, following the [v1.12.0 section](#v1120) (and the sections before it), check that it works, then apply this one.

**Testing a pre-release**: use `:1.15.0-rc.N` instead of `:1.15.0`.

Worth checking after the upgrade:

- **If the backend does not start**, its log names the failed migration and the `pre-migrate` copy to restore: follow [README › "Recovering from a failed migration"](README.md#recovering-from-a-failed-migration) and restore that copy. Do not run this migration again without restoring it.
- **Restoring a backup made before v1.15.0.** The restore screen asks to restart the backend: the migration runs at that restart, after a new `pre-migrate` copy. See [Restoring a backup from an older version](#restoring-a-backup-from-an-older-version).
- **Rolling back to v1.14.x.** Restore the `pre-migrate` copy made at the upgrade, then pin the images back to `:1.14`: [`docs/operations.md`](docs/operations.md#retour-arrière) ("Retour arrière") or [README › "Restoring a pre-migration backup"](README.md#restoring-a-pre-migration-backup). What was entered since the upgrade is lost, and the copy brings back its sessions: set a new `JWT_SECRET` afterwards, as in [Signing in after a restore](#signing-in-after-a-restore).

**If you download `docker-compose.prod.yml` again** (not needed for this release), put back the lines you added to the `environment` list of `carta-cocktail-backend`, such as `- SQLITE_WAL=false` after `- UPLOAD_DIR=/app/uploads` (database on a network share, see [README › "Database files and network shares"](README.md#database-files-and-network-shares)), `API_RATE_LIMIT`, `LOGIN_RATE_LIMIT` or `TRUST_PROXY`: the file does not have them. Compose files newer than v1.15.0 pass these variables from `.env`: with one of them, put them in `.env` instead (see [README › "Environment Variables"](README.md#environment-variables)).

## v1.14.0

No required action. `docker-compose.prod.yml` has not changed since v1.12.0: pin both images to `:1.14.0`, or `:1.14` to follow the 1.14.x patch releases (`:1.13` does not move to 1.14.0), then pull and restart. No migration: the database does not change. The frontend image now uses the official nginx image (nginx 1.31.x), still as uid 101 and on port 8080 only: reverse proxies need no change. Validation errors in the admin now name the field to fix. A few API answers now send `nameTranslations` as an object instead of a string, which only concerns scripts that call the API directly. Release notes: [`docs/releases/v1.14.0.md`](docs/releases/v1.14.0.md).

Instances older than v1.12.0: upgrade to v1.12.0 first, following the [v1.12.0 section](#v1120) (and the sections before it), check that it works, then apply this one.

**Testing a pre-release**: use `:1.14.0-rc.N` instead of `:1.14.0`.

**If you download `docker-compose.prod.yml` again** (not needed for this release), put back the lines you added to the `environment` list of `carta-cocktail-backend`, such as `- SQLITE_WAL=false` after `- UPLOAD_DIR=/app/uploads` (database on a network share, see [README › "Database files and network shares"](README.md#database-files-and-network-shares)), `API_RATE_LIMIT`, `LOGIN_RATE_LIMIT` or `TRUST_PROXY`: the file does not have them. Compose files newer than v1.15.0 pass these variables from `.env`: with one of them, put them in `.env` instead (see [README › "Environment Variables"](README.md#environment-variables)).

## v1.13.0

No required action. `docker-compose.prod.yml` has not changed since v1.12.0: pin both images to `:1.13.0`, or `:1.13` to follow the 1.13.x patch releases (`:1.12` does not move to 1.13.0), then pull and restart. No migration: the database does not change. The API now limits each client IP address (each /64 network for IPv6) to `API_RATE_LIMIT` requests per minute (600 by default, new optional variable) and answers `429` "Too many requests" beyond that; backup export and import together are limited to 10 per 15 minutes. Clients that share an address (a bar's Internet connection, a NAT, a proxy) share the count: raise `API_RATE_LIMIT` if guests get "Too many requests". If you published the backend port 3001 again, request bodies sent there no longer have a time limit (a slow restore upload is no longer cut after 5 minutes): keep that port unpublished, as `docker-compose.prod.yml` does. Release notes: [`docs/releases/v1.13.0.md`](docs/releases/v1.13.0.md).

Instances older than v1.12.0: upgrade to v1.12.0 first, following the [v1.12.0 section](#v1120) (and the sections before it), check that it works, then apply this one.

**Testing a pre-release**: use `:1.13.0-rc.N` instead of `:1.13.0`.

**If you download `docker-compose.prod.yml` again** (not needed for this release), put back the lines you added to the `environment` list of `carta-cocktail-backend`, such as `- SQLITE_WAL=false` after `- UPLOAD_DIR=/app/uploads` (database on a network share, see [README › "Database files and network shares"](README.md#database-files-and-network-shares)), `API_RATE_LIMIT`, `LOGIN_RATE_LIMIT` or `TRUST_PROXY`: the file does not have them. Compose files newer than v1.15.0 pass these variables from `.env`: with one of them, put them in `.env` instead (see [README › "Environment Variables"](README.md#environment-variables)).

## v1.12.0

**Breaking:** the backend container now runs as the `node` user (uid 1000) and never starts as root: every existing install must give its volumes or host folders to uid 1000 (or to `CARTA_UID`:`CARTA_GID` on a network share) before upgrading (step 3), otherwise the backend **stops at startup**. `docker-compose.prod.yml` changes (healthchecks) and no longer publishes the backend port 3001: scripts and reverse proxies that call port 3001 must go through nginx (step 5). At the first start, the backend copies the database to `backups/pre-migrate-<date>.db` and applies one migration (a new table). Release notes: [`docs/releases/v1.12.0.md`](docs/releases/v1.12.0.md).

Instances older than v1.8.0: upgrade to v1.8.0 first, following the [v1.8.0 section](#v180) (and the sections before it), check that it works, then apply this one.

Pin both images to `:1.12.0` (not `:latest`) so that the upgrade only happens once the steps below are done. From this release on, `:1.12` is published too, and follows the 1.12.x patch releases.

**Testing a pre-release**: use `:1.12.0-rc.N` instead of `:1.12.0` in the commands and in the compose file, and `v1.12.0-rc.N` instead of `v1.12.0` in the compose file URL (step 6).

### Before upgrading

The backend container now runs as the `node` user (uid 1000, gid 1000) and never starts as root. Earlier images ran as root, so the database and photos of every existing install belong to root.

**Mandatory for every existing install**:

1. Stop the backend: `docker compose -f docker-compose.prod.yml stop carta-cocktail-backend`.
2. Back up the database and the photos:
   - database: README › "Checking a production database before the first upgrade", steps 1 and 2;
   - photos:

     ```bash
     mkdir -p carta-uploads-copy
     docker run --rm --user "$(id -u):$(id -g)" -v <project>_uploads:/uploads:ro -v "$PWD/carta-uploads-copy":/out alpine cp -r /uploads/. /out/
     ```

     With a host folder, copy that folder.
3. Give the data to uid 1000. `<project>` is the folder of the compose file (`docker volume ls | grep db-data` shows the names):
   - **named volumes** (`docker-compose.prod.yml`):

     ```bash
     docker run --rm -v <project>_db-data:/data -v <project>_uploads:/uploads alpine chown -R 1000:1000 /data /uploads
     ```
   - **host folders** mounted on `/app/data` and `/app/uploads` (for example `./data` and `./uploads`):

     ```bash
     docker run --rm -v "$PWD/data":/data -v "$PWD/uploads":/uploads alpine chown -R 1000:1000 /data /uploads
     ```

     or, on the host, `sudo chown -R 1000:1000 data uploads`;
   - **compose file that sets `user:`** for the backend (for example `user: "1026:100"`): run the same command with that uid and gid instead of `1000:1000`;
   - **Docker rootless**: run the alpine command of your case with the rootless Docker. Root in the container changes the owner inside the user namespace. The host then shows a subordinate uid; this is expected. Not tested for this release (no rootless host).
   - **Database or photos on a network share (SMB/NFS)**: `chown` may be refused or have no effect. Set `CARTA_UID` and `CARTA_GID` in `.env` to the uid and gid the share gives to its files: the `uid=`/`gid=` mount options for CIFS; for NFS with `root_squash`, the owner of the exported folders, as `ls -n` shows it with NFSv3, or NFSv4 with matching idmap domains (`4294967294` or `65534` means nobody: fix the idmapping first); `anonuid`/`anongid` with `all_squash`. Or mount the share with `uid=1000,gid=1000` (CIFS; if the options show `uid=0`, remount rather than set `CARTA_UID=0`: never run the backend as root), or change the owner on the NAS. With NAS ACLs, give that uid read and write access. See [README › "Data folders and the node user"](README.md#data-folders-and-the-node-user). With a compose file of your own: `user: "<uid>:<gid>"` on the backend. With the named volumes, keep the default: they belong to 1000:1000, and another uid stops the backend until the printed `chown`.
4. **Integrity check** (when the notes ask for it): the old command `--entrypoint npx <image> tsx scripts/check-integrity.ts` no longer works (no `tsx`, no sources in the image). New command, on a copy (not `:ro`: SQLite writes `-shm` next to it):

   ```bash
   docker run --rm --user "$(id -u):$(id -g)" -v "$PWD/carta-db-copy:/data" -e DATABASE_URL=file:/data/carta_cocktail.db \
     --entrypoint node ghcr.io/lulu300/carta-cocktail/backend:1.12.0 dist/scripts/check-integrity.js
   ```

   From a checkout (after `npm ci` in `backend/`): `DATABASE_URL=file:/absolute/path/to/copy.db npx tsx src/scripts/check-integrity.ts`. The commands of `UPGRADING.md` (v1.8.0 section, "Restoring a backup from an older version") stay right for the images they name. For versions that include D-01 (v1.12.0 and later), they need the new command.

**If step 3 is forgotten**, the backend stops at startup (exit code 1, restarted in a loop by `restart: unless-stopped`) and logs `ERROR: the backend runs as uid 1000 and cannot write to /app/data.`, followed by the commands to run. Nothing is written. The same message appears for a folder that belongs to another uid or is mounted read-only. Run step 3, then start again.

5. **Backend port 3001**. With `docker-compose.prod.yml`, the backend API is no longer published on the host port 3001.
   - **Scripts and monitoring** that call `http://<host>:3001/api/...` or `http://<host>:3001/uploads/...`: call `http://<host>:<frontend port>/api/...` / `/uploads/...` instead, through nginx (the frontend service; port 80 by default).
   - **A reverse proxy (SWAG, Traefik…) that targeted port 3001**: point it at the frontend port instead. If `TRUST_PROXY` is a number, add 1: the requests now also go through nginx, and without the extra hop every client shares one login counter, so 10 failures lock everyone out, the admin included, for 15 minutes. The default `TRUST_PROXY` needs no change.
   - **A proxy that reaches `carta-cocktail-backend:3001` over a shared Docker network** is not affected: `expose` changes nothing between containers.
   - **Publishing the port again** in a `docker-compose.override.yml`, bound to the loopback address, only serves processes running on the host itself. A proxy in a container (its `127.0.0.1` is its own) or on another machine cannot reach it and answers 502: point those at the frontend port instead.
     ```yaml
     services:
       carta-cocktail-backend:
         ports:
           - "127.0.0.1:3001:3001"
     ```
   - **A custom compose file** copied from an older `docker-compose.prod.yml`: copy the new `healthcheck` blocks and the `depends_on` condition, and remove the backend `ports` entry (or bind it to `127.0.0.1`).
6. **New compose file.** `docker-compose.prod.yml` changed for the first time since v1.8.0 (step 5). Download it, then put your own changes back in it (ports, volumes, extra variables), and pin both images to `:1.12.0`. The new file runs the backend as `${CARTA_UID:-1000}:${CARTA_GID:-1000}`: if your file set `user:`, put the same values in `CARTA_UID` and `CARTA_GID` in `.env` instead.

   ```bash
   cp docker-compose.prod.yml docker-compose.prod.yml.bak
   curl -fsSLo docker-compose.prod.yml https://raw.githubusercontent.com/Lulu300/carta-cocktail/v1.12.0/docker-compose.prod.yml
   ```

   ```yaml
   image: ghcr.io/lulu300/carta-cocktail/backend:1.12.0
   image: ghcr.io/lulu300/carta-cocktail/frontend:1.12.0
   ```

   **If you had added `- SQLITE_WAL=false`** to the `environment` list of `carta-cocktail-backend` (database on a network share, see [README › "Database files and network shares"](README.md#database-files-and-network-shares)), the new file does not have it: add it again, after `- UPLOAD_DIR=/app/uploads`. Otherwise the database goes back to WAL mode, which does not work on SMB or NFS. The same goes for any variable you added there (`TRUST_PROXY`, `LOGIN_RATE_LIMIT`…): the compose files still do not pass them from `.env`. Compose files newer than v1.15.0 pass these variables from `.env`: with one of them, put them in `.env` instead (see [README › "Environment Variables"](README.md#environment-variables)).

   ```yaml
         - UPLOAD_DIR=/app/uploads
         - SQLITE_WAL=false
   ```

Then pull and start:

```bash
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d --wait
```

`--wait` needs Docker Compose v2.1.1 or later. With an older Compose, run `up -d`, then check `docker compose ps` until both services show `(healthy)`.

### After upgrading

1. `docker compose logs carta-cocktail-backend` shows `API running on port 3001`.
2. Optional: `docker compose exec carta-cocktail-backend ps -o user,args` shows `node` (or the `CARTA_UID` you set) for every process.
3. `docker compose up -d --wait` returns once both services are healthy (or fails if one is not).
4. `docker compose ps` shows `(healthy)` for both services.
5. `curl http://<host>:<frontend port>/api/health` answers `{"status":"ok","version":"…"}`.
6. If the backend fails to start, the frontend is not started either: read `docker compose logs carta-cocktail-backend`, fix the cause, then run `docker compose up -d` again.
7. With `SQLITE_WAL=false`, the startup log shows `SQLite journal mode: delete`.
8. **Check the Apéritifs and Digestifs menus**. A checked bottle now stays in them, or joins them, **empty or not** (hidden on the public page while empty). Creating or editing a bottle syncs that bottle only, and a bottle import adds the bottles it creates, empty ones included, without removing anything. Only "Synchronize" adds the checked bottles missing from its menu and removes the bottles that are not checked for its type, including bottles added by hand. Check both menus and remove, in the menu editor, the bottles that should not be there: a removed bottle stays out of that menu, and the "Removed bottles" section puts it back.

**After restoring a backup made with an earlier version**: restart the backend before using bottles and menus (`docker compose -f docker-compose.prod.yml restart carta-cocktail-backend`). The new table is created by the migrations at the next start; until then, creating or editing a bottle checked as aperitif or digestif, the bottle import, "Synchronize", and removing or putting back a bottle on the Apéritifs and Digestifs menus answer 500.

### Rolling back

- **Rollback**: after going back to a version before this one (README › "Restoring a pre-migration backup"), which runs as root, run step 3 again before upgrading again.
- An image older than this release has no `/api/health`: with the new compose file its backend stays `unhealthy` and the frontend never starts. When rolling back to an older image, go back to the previous compose file too (or drop the backend `healthcheck` and the `depends_on` condition). The same applies when using the new compose file with an older tag, or when taking it from `main` before the matching `latest` image is published.
- With the current compose file and an image of v1.11.x or older, also remove the `user` line of the backend: those images start as root.

The full procedure, with the `docker-compose.prod.yml.bak` kept at step 6: [README › "Running a previous version"](README.md#running-a-previous-version), then [README › "Restoring a pre-migration backup"](README.md#restoring-a-pre-migration-backup).

## v1.11.0

No required action. `docker-compose.prod.yml` has not changed since v1.8.0: pin both images to `:1.11.0` (`:1.11.0-rc.N` to test a pre-release), then pull and restart. At the first start, the backend copies the database to `backups/pre-migrate-<date>.db` and applies one migration (a new column in the `User` table). Release notes: [`docs/releases/v1.11.0.md`](docs/releases/v1.11.0.md).

Instances older than v1.8.0: upgrade to v1.8.0 first, following the [v1.8.0 section](#v180) (and the sections before it), check that it works, then apply this one.

Worth checking after the upgrade:

- **Restoring a backup made before v1.11.0.** Restart the backend afterwards (`docker compose -f docker-compose.prod.yml restart carta-cocktail-backend`). Until then, the admin pages answer with a server error; reloading the page signs you out (up to v1.12.x), and signing in then fails with "Internal server error", even with the right password. This applies to every backup made before v1.11.0, v1.8.0 to v1.10.0 included. The restore screen says so. See [Restoring a backup from an older version](#restoring-a-backup-from-an-older-version) for the cases where a restart is not enough.
- **Every restore signs out.** Restoring any backup ends every session, the one that ran the restore included: sign in again with the email and password stored in the backup. For a backup made before v1.11.0, this happens at the restart above. After putting a database back by hand (manual restore, `pre-migrate` or `pre-restore` copy), set a new `JWT_SECRET`: see [Signing in after a restore](#signing-in-after-a-restore).
- **Login limit.** After 10 failed logins from one IP address in 15 minutes (`LOGIN_RATE_LIMIT`; an IPv6 client counts for its /56 network in v1.11 and v1.12, for its /64 network from v1.13.0), the login answers "Too many failed login attempts: try again in a few minutes" for up to 15 minutes. Restarting the backend clears the counters. The login page now shows that message, and "Invalid email or password" only for wrong credentials. Behind a reverse proxy on a private network (SWAG, Traefik…), nothing to set. Read [README › "Login limit behind a reverse proxy"](README.md#login-limit-behind-a-reverse-proxy) if you use Docker rootless, Podman, Docker Desktop, or IPv6 clients relayed by `docker-proxy` when the Docker daemon has no IPv6: clients from the Internet already share one counter there, and a client can get around the limit; `TRUST_PROXY=1` or `2` removes that bypass without adding any risk of blocking the admin. In every install, do not publish the backend port 3001: remove the `ports` entry of `carta-cocktail-backend`, or bind it to `127.0.0.1:3001:3001`, as README shows (and nginx's port behind SWAG).
- **Admin profile.** Changing the password signs out every other browser and device. Changing the login email asks for the current password. A new password needs at least 12 characters; a shorter one set before still works.
- **New optional variables.** `LOGIN_RATE_LIMIT`, `TRUST_PROXY`, `JWT_EXPIRES_IN` and `CORS_ORIGIN`: the defaults suit a standard install, see [README › "Environment Variables"](README.md#environment-variables). The compose files do not pass them from `.env`: add the ones you set to the `environment` list of `carta-cocktail-backend`, without quotes. The backend refuses to start when `LOGIN_RATE_LIMIT`, `TRUST_PROXY` or `JWT_EXPIRES_IN` has a value it cannot read; `CORS_ORIGIN` is not checked. The API no longer accepts calls from other websites unless `CORS_ORIGIN` names that site; the app itself does not need it.

## v1.10.0

No required action. `docker-compose.prod.yml` has not changed since v1.8.0: pin both images to `:1.10.0` (`:1.10.0-rc.N` to test a pre-release), then pull and restart. Release notes: [`docs/releases/v1.10.0.md`](docs/releases/v1.10.0.md).

Instances older than v1.8.0: upgrade to v1.8.0 first, following the [v1.8.0 section](#v180) (and the sections before it), check that it works, then apply this one.

Worth checking after the upgrade:

- **Backup size.** A restore now refuses files larger than 200 MB (v1.9.0 accepted 500 MB), and the export does not warn. Check the size of your latest export: above 200 MB, restore it by hand, as described in the release notes ([Backups larger than 200 MB](docs/releases/v1.10.0.md#backups-larger-than-200-mb)). A restore also refuses archives that are too large once uncompressed, damaged or made by a newer version. It needs free disk space for the archive, a copy of the database and the photos, and keeps a copy of the replaced database in `/app/data/backups/pre-restore-<date>.db`, which is not deleted automatically.
- **Restoring a backup made before v1.8.0.** Restart the backend afterwards so that it applies the migrations, and read [Restoring a backup from an older version](#restoring-a-backup-from-an-older-version) first: some old backups stop the backend at startup.
- **Public menu.** A cocktail is now greyed out, marked "Unavailable" and cannot be opened by guests when it is switched off, short of stock, or uses an ingredient switched off (before, only the switch counted). Restock, or switch the ingredient on, to show it again. A recipe line shown as "--" because its source was deleted before v1.8.0 does not make the cocktail unavailable; the admin cocktail list still lists it under "❌ Manquant". A "--" on a bottle line can also mean an empty bottle (the form lists only bottles that are not empty): that cocktail stays unavailable until the bottle is restocked. Units are now converted with their own factor: a hand-made unit with a factor (a 40 ml "shot") counted 1 ml and now counts its factor, so servings can drop.

## v1.9.0

No required action. `docker-compose.prod.yml` has not changed since v1.8.0: pin both images to `:1.9.0` (`:1.9.0-rc.N` to test a pre-release), then pull and restart. The API now refuses invalid requests with a `400` "Validation error"; recipe lines already saved with a quantity of `0` or a deleted source are kept as they are. Release notes: [`docs/releases/v1.9.0.md`](docs/releases/v1.9.0.md).

Instances older than v1.8.0: upgrade to v1.8.0 first, following the [v1.8.0 section](#v180) (and the sections before it), check that it works, then apply this one.

If the backend logs a `[uploads] WARNING` at startup, follow the guide it links to: the photo folder is not a mount (photos stored there are lost when the container is recreated), or photos referenced by cocktails are missing from it.

## v1.8.0

**Breaking:** the frontend container now listens on port 8080 (non-root nginx), so the port mapping of the compose file changes (step 2). The backend **refuses to start** when two categories have exactly the same name, or two units the same abbreviation: check a copy of the database first (step 1). Deleting an item still in use is now refused. Release notes: [`docs/releases/v1.8.0.md`](docs/releases/v1.8.0.md).

Instances older than v1.7.0: upgrade to v1.7.0 first, following the [v1.7.0 section](#v170) (and the sections before it), check that it works, then apply this one.

Pin both images to `:1.8.0` (not `:latest`) so that the upgrade only happens once the steps below are done.

**Testing a pre-release**: use `:1.8.0-rc.N` instead of `:1.8.0` in the commands and in the compose file.

### Before upgrading

1. **Check the database for duplicates.** The v1.8.0 backend refuses to start when two categories have exactly the same name, or two units the same abbreviation. The check also reports names that differ only by case (exit code `1`): fix them too, since the admin now refuses them.

   1. Stop the backend and copy the database out of its volume, as in [README › "Checking a production database before the first upgrade"](README.md#checking-a-production-database-before-the-first-upgrade), steps 1 and 2. With a data folder mounted from the host, copy `carta_cocktail.db*` from that folder into `carta-db-copy`. Then start the backend again.
   2. Run the integrity check of the new image on the copy:

      ```bash
      docker run --rm -v "$PWD/carta-db-copy:/data" -e DATABASE_URL=file:/data/carta_cocktail.db \
        --entrypoint npx ghcr.io/lulu300/carta-cocktail/backend:1.8.0 tsx scripts/check-integrity.ts
      ```

      Exit code `0`: nothing blocks the upgrade. Exit code `1`: the output lists the duplicates. Exit code `2`: the copy was not found or could not be read.
   3. If there are duplicates, rename or merge them in the admin of the current version: move the bottles and the recipe lines to the item you keep, then delete the other one. Make a new copy and run the check again until it exits `0`.

   The other lines of the report (recipe lines without their source, unknown category types) do not block the upgrade, but are worth fixing.

2. **Frontend port.** In `docker-compose.prod.yml`, or in your own compose file, change the port mapping of the frontend from `"<port>:80"` to `"<port>:8080"`, and pin both images to `:1.8.0`:

   ```yaml
   carta-cocktail-frontend:
     image: ghcr.io/lulu300/carta-cocktail/frontend:1.8.0
     ports:
       - "80:8080"
   ```

   The host port (on the left) does not change. A reverse proxy that targets the frontend container directly (for example `http://carta-cocktail-frontend:80`) must target port `8080`.

3. **Only if `BACKEND_HOST` is not the backend service name.** It must be a name that the container's DNS resolves (a compose service or network alias, a public DNS name) or an IP address. A name defined only in `extra_hosts` or `/etc/hosts` (for example `host.docker.internal` on Linux) no longer works and gives a `502`. The compose files of the repository use the service name and are not affected.

Then pull and restart:

```bash
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

### After upgrading

1. Check that the public menu and the admin load, and that a backup restore (Settings > Backup) still works.

Deleting an item used by a recipe, or a category that still holds bottles, is now refused with the list of the cocktails concerned: remove the recipe lines or move the bottles first.

### Rolling back

To go back to v1.7.0, pin both images back to `:1.7.0`, change the frontend port mapping back to `"<port>:80"`, then start.

If the backend stopped at startup on `20261010173910_schema_integrity` (`P3018`, then `P3009` on each restart), fix the database first with one of the two procedures below, otherwise v1.7.0 stops on `P3009` too. Both procedures include the step above.

**Restore a copy.**

1. Stop the backend: `docker compose -f docker-compose.prod.yml stop carta-cocktail-backend`.
2. Restore the right `pre-migrate-<date>.db` copy over the database, with its `-wal`/`-shm` files, as in [README › "Restoring a pre-migration backup"](README.md#restoring-a-pre-migration-backup).
3. Pin both images back to `:1.7.0`, change the frontend port mapping back to `"<port>:80"`, then start.
4. Fix the duplicates, run the check again, then upgrade again.

The right copy is the one the entrypoint made **before the first failed start**. Under a restart policy, the next start makes another copy, which already records the failed migration: restoring it makes v1.7.0 stop on `P3009` too. The right copy has no `schema_integrity` row; to check:

```bash
docker run --rm -v <project>_db-data:/data alpine:3 sh -c 'apk add -q sqlite >/dev/null
  for f in /data/backups/pre-migrate-*.db; do
    echo "$f $(sqlite3 "$f" "SELECT count(*) FROM _prisma_migrations WHERE migration_name LIKE '"'"'%schema_integrity'"'"'")"
  done'
```

Restore the newest copy that prints `0`. With a data folder mounted from the host, mount that folder instead of the volume.

**Without restoring.**

1. Stop the backend while the compose file still names `:1.8.0`: `docker compose -f docker-compose.prod.yml stop carta-cocktail-backend`. Otherwise the restart policy runs the migration again and undoes step 2.
2. Mark the failed migration as rolled back, with the v1.8.0 image:

   ```bash
   docker compose -f docker-compose.prod.yml run --rm --no-deps --entrypoint npx carta-cocktail-backend \
     prisma migrate resolve --rolled-back 20261010173910_schema_integrity
   ```

3. Pin both images back to `:1.7.0`, change the frontend port mapping back to `"<port>:80"`, then start.
4. Fix the duplicates in the admin.
5. Stop the backend, copy the database out of its volume or data folder into `carta-db-copy` (README › "Checking a production database before the first upgrade", step 2), keep this copy, and run the integrity check on it. Repeat steps 4 and 5 until it exits `0`.
6. Upgrade again.

After `resolve --rolled-back`, the entrypoint makes **no** `pre-migrate` copy before the new attempt. If it fails again, restore the copy from step 5, not a `pre-migrate` copy: the newest `pre-migrate` copy predates the fixes made in the admin.

## v1.7.0

No required action with the published images. `docker-compose.prod.yml` has not changed since v1.5.0: pin both images to `:1.7.0` (`:1.7.0-rc.N` to test a pre-release), then pull and restart. The images now run on Node 24 LTS, and API errors get a JSON answer with the right HTTP status (400, 404, 409, 413) instead of 500 or an HTML page. **v1.7.0 does not run on 32-bit ARM hosts** (step 1). Release notes: [`docs/releases/v1.7.0.md`](docs/releases/v1.7.0.md).

Instances older than v1.6.0: upgrade to v1.6.0 first, following the [v1.6.0 section](#v160) (and the sections before it), check that it works, then apply this one.

### Before upgrading

1. **Only on a 32-bit ARM host.** Check the architecture Docker runs with:

   ```bash
   docker version --format '{{.Server.Arch}}'
   ```

   If it prints `arm` (armv6/armv7, for example Raspberry Pi OS 32-bit, even on a Raspberry Pi 4 or 5 where `uname -m` prints `aarch64`): v1.7.0 does not run on 32-bit ARM. The `node:24-alpine` base image cannot be pulled for this platform, so the build stops (`no match for platform in manifest`, or `no matching manifest for linux/arm/v7` with the legacy builder), and the published images are amd64 only. Stay on v1.6.0, or move the instance to a 64-bit system (amd64, or arm64, for example Raspberry Pi OS 64-bit on a Raspberry Pi 3 or newer) and build there. The build fails before any container is replaced, so the running v1.6.0 instance keeps working.

## v1.6.0

**Breaking:** the database schema is now versioned with migrations. On the first start, the backend backs up the database and checks that it matches the first migration, `0_init`: it **refuses to start** if it does not. Check a copy of your database before upgrading (step 4). Release notes: [`docs/releases/v1.6.0.md`](docs/releases/v1.6.0.md).

The database also switches to SQLite WAL mode: while the backend runs, the `db-data` volume holds `carta_cocktail.db-wal` and `carta_cocktail.db-shm` next to `carta_cocktail.db`. Never copy the `.db` file alone while the backend runs.

The volume is named `<project>_db-data`, where `<project>` is the folder of the compose file: `docker volume ls | grep db-data` shows it. A database in a folder of the host (`./data:/app/data`) is covered in step 3.

Recommended first: export a backup from Settings > Backup & Restore.

### Before upgrading

1. **Instances on v1.4.x or older: apply the v1.5.0 actions too.** The simplest path: apply the [v1.5.0 section](#v150) below, start v1.5.0 once and check that it works, then continue with step 2.

   From v1.4.x, you can also upgrade straight to v1.6.0: the database schema did not change between v1.4.0 and v1.5.0, so the database matches `0_init`. The v1.5.0 actions are still required. Do the v1.5.0 "Before upgrading" actions first, pinning the images to `:1.6.0` (step 5 below) instead of `:1.5.0`, then steps 3 to 6 below (skip step 2: the v1.5.0 actions already handle the photos). After the upgrade, do the v1.5.0 "After upgrading" actions as well as the ones below.

   Older instances must go through v1.5.0: it is the last version that aligns the database schema with `db push` before the `0_init` check.

2. **Check that the photos are on a mount.** On the running v1.5.0 instance, list the mounts of the backend:

   ```bash
   BACKEND=$(docker compose -f docker-compose.prod.yml ps -q carta-cocktail-backend)
   docker inspect "$BACKEND" --format '{{range .Mounts}}{{.Type}} {{.Source}} -> {{.Destination}}{{println}}{{end}}'
   ```

   One line must end with `-> /app/uploads` (or with the path in `UPLOAD_DIR`, if you set it). With the default compose file, it is the `uploads` volume: nothing to do.

   **If no line ends with `-> /app/uploads`**, the photos are inside the container, and replacing it with the v1.6.0 one deletes them. This happens to instances that mounted their photos on `/uploads` and followed the first version of the v1.5.0 notes, which copied them into the container. While the container still runs, copy them out:

   ```bash
   docker cp "$BACKEND":/app/uploads/. ./uploads-rescue/
   ls ./uploads-rescue
   ```

   Then, in step 5, mount the photo folder on `/app/uploads` as described in step 3 of the [v1.5.0 section](#v150) ("Photos mounted on `/uploads`"), and copy the photos back after the upgrade (step 2 of "After upgrading").

3. **Stop the backend and copy the database out of the volume.** Keep this copy until the upgrade is validated:

   ```bash
   docker compose -f docker-compose.prod.yml stop carta-cocktail-backend
   docker volume ls | grep db-data            # gives <project>_db-data
   mkdir -p carta-db-copy
   docker run --rm -v <project>_db-data:/data -v "$PWD/carta-db-copy":/out alpine sh -c 'cp /data/carta_cocktail.db* /out/ && ls -la /out'
   ```

   **Database in a folder of the host** (a bind mount such as `./data:/app/data`: the `docker inspect` command of step 2 (or of step 1 of the v1.5.0 section) prints `bind <folder> -> /app/data`): there is no volume, copy the files from that folder instead, with the backend stopped:

   ```bash
   docker compose -f docker-compose.prod.yml stop carta-cocktail-backend
   mkdir -p carta-db-copy
   cp ./data/carta_cocktail.db* carta-db-copy/ && ls -la carta-db-copy
   ```

   Replace `./data` with your folder. If `cp` answers `Permission denied` (files created by the container belong to root), copy through a container:

   ```bash
   docker run --rm -v "$PWD/data":/data -v "$PWD/carta-db-copy":/out alpine sh -c 'cp /data/carta_cocktail.db* /out/ && ls -la /out'
   ```

   In both cases, the backend stays stopped until the upgrade, and the next steps use `carta-db-copy`.

4. **Check a copy of the database with the new backend image.** Use a second copy, never the volume or the data folder itself:

   ```bash
   cp -R carta-db-copy carta-db-check
   docker run -d --name carta-check -v "$PWD/carta-db-check":/app/data \
     -e DATABASE_URL=file:/app/data/carta_cocktail.db -e JWT_SECRET="$(openssl rand -hex 32)" \
     ghcr.io/lulu300/carta-cocktail/backend:1.6.0
   docker logs -f carta-check                         # Ctrl+C after "API running"; on a refusal it ends by itself after the SQL
   docker exec carta-check npx prisma migrate status  # "Database schema is up to date!"
   docker rm -f carta-check
   ls carta-db-check/backups/                         # pre-migrate-<date>.db
   ```

   Expected log: `Database backed up to /app/data/backups/pre-migrate-<date>.db`, `Error: P3005` (normal: the database has no migration history yet), `Existing database matches 0_init: marking it as applied.`, `Migration 0_init marked as applied.`, `Seed completed successfully`, `SQLite journal mode: wal`, `Carta Cocktail API running on port 3001`.

   If the log shows `ERROR: the existing database at /app/data/carta_cocktail.db has no migration history and does not match migration 0_init.`, followed by SQL, the container has stopped: **do not upgrade**. Read the SQL and fix the database first, following "Database migrations" in [`README.md`](README.md#database-migrations).

   On Linux the container writes `carta-db-check/backups/` as root: clean up with `sudo rm -rf carta-db-check`.

   With Node 20 and a checkout of the `v1.6.0` tag, you can also compare the copy with `0_init` without Docker: see "Checking a production database before the first upgrade" in [`README.md`](README.md#checking-a-production-database-before-the-first-upgrade).

   Testing a pre-release (`v1.6.0-rc.N`): the `:1.6.0` image only exists after the final release. Use `ghcr.io/lulu300/carta-cocktail/backend:1.6.0-rc.N` instead (`:1.6.0-rc.1` for the first one).

5. **Pin both images to `:1.6.0`.** `docker-compose.prod.yml` has not changed since v1.5.0: if yours is the v1.5.0 one, only change the image tags. Otherwise, update it first, keeping your own changes (ports, for example, and the changes of step 3 of the v1.5.0 section: photos mounted on `/app/uploads`, secrets in an `env_file`):

   ```bash
   cp docker-compose.prod.yml docker-compose.prod.yml.bak
   curl -fsSLo docker-compose.prod.yml https://raw.githubusercontent.com/Lulu300/carta-cocktail/v1.6.0/docker-compose.prod.yml
   ```

   ```yaml
   image: ghcr.io/lulu300/carta-cocktail/backend:1.6.0
   image: ghcr.io/lulu300/carta-cocktail/frontend:1.6.0
   ```

   Testing a pre-release (`v1.6.0-rc.N`): the `v1.6.0` compose URL and the `:1.6.0` images only exist after the final release. Use `v1.6.0-rc.N` in the `curl` URL and pin the images to `:1.6.0-rc.N` instead (`v1.6.0-rc.1` and `:1.6.0-rc.1` for the first one).

6. **Only if the database is on a network share** (a bind mount on an SMB or NFS share, a NAS mount for example): WAL does not work there. In the `docker-compose.prod.yml` from step 5, add `SQLITE_WAL=false` to the existing `environment` list of `carta-cocktail-backend`, for example after `- UPLOAD_DIR=/app/uploads`. The compose files do not pass this variable from `.env`. Compose files newer than v1.15.0 do: with one of them, put `SQLITE_WAL=false` in `.env` instead (see [README › "Database files and network shares"](README.md#database-files-and-network-shares)). The default `db-data` named volume is local and needs nothing.

   ```yaml
         - UPLOAD_DIR=/app/uploads
         - SQLITE_WAL=false
   ```

### After upgrading

1. **Check the migration.**

   ```bash
   docker compose -f docker-compose.prod.yml logs carta-cocktail-backend | grep -i "backed up\|0_init\|journal mode\|ERROR"
   docker compose -f docker-compose.prod.yml exec carta-cocktail-backend npx prisma migrate status
   ```

   Expected: `Database backed up to /app/data/backups/pre-migrate-<date>.db`, `Migration 0_init marked as applied.`, `SQLite journal mode: wal` (`delete` with `SQLITE_WAL=false`), and `Database schema is up to date!`. `Error: P3005` is normal on this first start. Open the admin and the public menu. Once everything works, you can delete `carta-db-copy`.

   From now on, the volume (or the data folder) holds `carta_cocktail.db-wal` and `carta_cocktail.db-shm` next to the database while the backend runs. Never copy `carta_cocktail.db` alone while the backend runs: use the backup export, or stop the backend and copy all three files.

2. **Only if you rescued photos in step 2 of "Before upgrading": copy them back, then check the photos.**

   ```bash
   BACKEND=$(docker compose -f docker-compose.prod.yml ps -q carta-cocktail-backend)
   docker inspect "$BACKEND" --format '{{range .Mounts}}{{.Destination}}{{println}}{{end}}' | grep -x /app/uploads && docker cp ./uploads-rescue/. "$BACKEND":/app/uploads/
   PHOTO=$(docker exec "$BACKEND" ls /app/uploads | head -n 1)
   docker exec "$BACKEND" wget -q --spider "http://localhost:3001/uploads/$PHOTO" && echo "photo served"
   ```

   The second command must print `/app/uploads`, and only then copies the photos. If it prints nothing, `/app/uploads` is not a mount and nothing was copied: fix the mount (step 5 of "Before upgrading"), run `docker compose -f docker-compose.prod.yml up -d`, then run these commands again. The last line must print `photo served`. Check that the photos show on a cocktail page, then delete `./uploads-rescue/`.

3. **If something goes wrong, roll back.**
   - **The backend refuses to start** (`ERROR: the existing database … does not match migration 0_init` in the log, container restarting): the database was not modified. Pin the images back to `:1.5.0` and run `docker compose -f docker-compose.prod.yml up -d`, then fix the database as described in "Database migrations" in [`README.md`](README.md#database-migrations) before trying again.
   - **A problem shows after the migration:** pin the images back to `:1.5.0` in `docker-compose.prod.yml`, then restore the copy made before the migration. Changes made since the upgrade are lost. List the copies (the newest is last):

     ```bash
     docker compose -f docker-compose.prod.yml stop carta-cocktail-backend
     docker compose -f docker-compose.prod.yml run --rm --no-deps --entrypoint ls carta-cocktail-backend -l /app/data/backups/
     ```

     Restore the chosen copy, replacing `<date>` with its date, then start:

     ```bash
     docker compose -f docker-compose.prod.yml run --rm --no-deps --entrypoint sh carta-cocktail-backend -c '
       B=/app/data/backups/pre-migrate-<date>.db
       cp "$B" /app/data/carta_cocktail.db
       rm -f /app/data/carta_cocktail.db-wal /app/data/carta_cocktail.db-shm
       if [ -f "$B-wal" ]; then cp "$B-wal" /app/data/carta_cocktail.db-wal; fi'
     docker compose -f docker-compose.prod.yml up -d
     ```

     The copy made in step 3 of "Before upgrading" (`carta-db-copy`) holds the same data if the `backups` folder is not available.

## v1.5.0

**Breaking:** the backend no longer starts without a strong `JWT_SECRET`, and existing cocktail photos are deleted by the upgrade unless you copy them first (or, if your compose file mounts them on `/uploads`, move the mount to `/app/uploads`). Release notes: [`docs/releases/v1.5.0.md`](docs/releases/v1.5.0.md).

Recommended first: export a backup from Settings > Backup & Restore. A backup made with the old version contains the database and the photos.

### Before upgrading

1. **Find where the photos are, and copy them out of the running backend container if they are inside it.** Older versions write them to `/uploads` in the container. List the mounts of the running backend:

   ```bash
   BACKEND=$(docker compose -f docker-compose.prod.yml ps -q carta-cocktail-backend)
   docker inspect "$BACKEND" --format '{{range .Mounts}}{{.Type}} {{.Source}} -> {{.Destination}}{{println}}{{end}}'
   ```

   - **No line ends with `-> /uploads`** (the default compose file only mounts `/app/data` and `/app/uploads`): the photos are inside the container, and pulling the new image and recreating the container deletes them. Copy them out while the old container is still running:

     ```bash
     docker exec "$BACKEND" ls -la /uploads        # the photos to rescue
     docker cp "$BACKEND":/uploads/. ./uploads-rescue/
     ```

     If `/uploads` does not exist, no photo was uploaded since the container was last created: there is nothing to rescue. Photos uploaded before the last container recreation are already lost; restore them from a backup if you have one.

   - **A line ends with `-> /uploads`** (your compose file mounts a folder or a volume there, `./uploads:/uploads` for example): the photos are in that folder or volume and survive the upgrade. **Do not copy them with `docker cp`.** The new version reads and writes photos in `/app/uploads`, so the mount has to move in step 3 ("Photos mounted on `/uploads`"). Copied into the container instead, the photos would show at first, then disappear at the next container recreation, at the latest with the next update.

2. **Set `JWT_SECRET` in the `.env` file next to the compose file.** It must be at least 32 characters long and must not be one of the values published in this repository (`default-secret`, `change-me-to-a-random-secret`, `your-random-secret`, `test-secret`). If your `.env` already has a random `JWT_SECRET` of 32 characters or more, keep it.

   ```bash
   JWT_SECRET=<output of: openssl rand -hex 32>
   ```

   For a **new database** only (first start, empty `db-data` volume), also set `ADMIN_PASSWORD` (at least 12 characters, not `admin123`) and, optionally, `ADMIN_EMAIL` (default `admin@carta.local`). On an existing database the admin is kept as is and these two variables are ignored: an `ADMIN_PASSWORD` shorter than 12 characters already in `.env` does not stop the upgraded backend from starting. Step 2 of "After upgrading" deals with it.

   If your compose file reads the secrets from another file with `env_file:`, put `JWT_SECRET` in that file instead, and read step 3 ("Secrets in an `env_file`").

3. **Update `docker-compose.prod.yml` to the v1.5.0 version**, keeping your own changes (ports, for example). The new file refuses to start without `JWT_SECRET`, no longer sets `ADMIN_PASSWORD` to `admin123`, and passes `ADMIN_RESET_PASSWORD` to the backend (needed in step 2 of "After upgrading"). Then **pin both images to `:1.5.0`**:

   ```bash
   cp docker-compose.prod.yml docker-compose.prod.yml.bak
   curl -fsSLo docker-compose.prod.yml https://raw.githubusercontent.com/Lulu300/carta-cocktail/v1.5.0/docker-compose.prod.yml
   ```

   ```yaml
   image: ghcr.io/lulu300/carta-cocktail/backend:1.5.0
   image: ghcr.io/lulu300/carta-cocktail/frontend:1.5.0
   ```

   Testing a pre-release (`v1.5.0-rc.N`): the `v1.5.0` compose URL and the `:1.5.0` images only exist after the final release. Use `v1.5.0-rc.N` in the `curl` URL and pin the images to `:1.5.0-rc.N` instead.

   Two custom setups need more than that. With the default compose file and a `.env` file, skip them.

   - **Photos mounted on `/uploads`** (second case of step 1). Mount the same folder or volume on `/app/uploads` instead, in place of the `- uploads:/app/uploads` line of the new file:

     ```yaml
         volumes:
           - ./uploads:/app/uploads      # was ./uploads:/uploads
     ```

     The other option is to keep your mount and set `UPLOAD_DIR` to its path, by changing the `- UPLOAD_DIR=/app/uploads` line of the backend `environment` list (`- UPLOAD_DIR=/uploads`). The compose file sets this variable itself, so a value in `.env` has no effect. The mounted path and `UPLOAD_DIR` must always be the same. Prefer the first option: the commands of this guide use `/app/uploads`.

   - **Secrets in an `env_file`** (a file other than `.env`, named in an `env_file:` entry of the backend). The `- JWT_SECRET=${JWT_SECRET:?…}` and `- ADMIN_PASSWORD=${ADMIN_PASSWORD:-}` lines of the new file take their values from `.env` or from the shell, never from `env_file`, and a variable set in `environment` wins over the same variable in `env_file`. Copied as they are, the first line stops `docker compose` when `.env` has no `JWT_SECRET` (`required variable JWT_SECRET is missing a value`), and the second replaces your `ADMIN_PASSWORD` with an empty value. Keep your secrets in your `env_file` and do not copy these two lines. The same goes for the `ADMIN_EMAIL` line if you set `ADMIN_EMAIL` in your `env_file`. Wherever this guide says `.env` for `JWT_SECRET`, `ADMIN_PASSWORD` or `ADMIN_EMAIL`, use your `env_file`. Keep the `- ADMIN_RESET_PASSWORD=${ADMIN_RESET_PASSWORD:-false}` line as it is: it reads `.env` or the shell, so `ADMIN_RESET_PASSWORD` always goes there, never in your `env_file`, where the line would replace it with `false` (step 2 of "After upgrading").

### After upgrading

1. **Check that `/app/uploads` is a mount, copy the rescued photos into it, then check that a photo is served.** The container was recreated, so read its id again:

   ```bash
   BACKEND=$(docker compose -f docker-compose.prod.yml ps -q carta-cocktail-backend)
   docker inspect "$BACKEND" --format '{{range .Mounts}}{{.Destination}}{{println}}{{end}}' | grep -x /app/uploads && docker cp ./uploads-rescue/. "$BACKEND":/app/uploads/
   docker exec "$BACKEND" ls -la /app/uploads
   PHOTO=$(docker exec "$BACKEND" ls /app/uploads | head -n 1)
   docker exec "$BACKEND" wget -q --spider "http://localhost:3001/uploads/$PHOTO" && echo "photo served"
   ```

   No restart is needed. Photos mounted on `/uploads` before the upgrade (second case of step 1 of "Before upgrading") were not rescued: leave out the `&& docker cp …` part of the second command, they are already in the folder now mounted on `/app/uploads`.

   The second command must print `/app/uploads`, and only then copies the photos. The last one must print `photo served` (skip the last two on an instance without any photo). If the second command prints nothing, `/app/uploads` is not a mount and nothing was copied: fix the mount (step 3 of "Before upgrading"), run `docker compose -f docker-compose.prod.yml up -d`, then run these commands again. With `UPLOAD_DIR=/uploads`, replace `/app/uploads` with `/uploads` in these commands, except in the URL. Then check that the photos show on a cocktail page, and delete `./uploads-rescue/`. The photos now survive container recreations.

2. **Change the admin password if it is still `admin123`, or shorter than 12 characters.** Older versions reset the password to `ADMIN_PASSWORD` at every start, or to `admin123` when `ADMIN_PASSWORD` was not set, even after a change in the settings. If you never set `ADMIN_PASSWORD`, your password is `admin123`, and the backend log says so at each start. Log in (the new `JWT_SECRET` ended the previous sessions), then either:
   - change it in Settings > Admin Profile; it now survives restarts and updates; or
   - set `ADMIN_RESET_PASSWORD=true` and a new `ADMIN_PASSWORD` (at least 12 characters) in `.env`, run `docker compose -f docker-compose.prod.yml up -d`, check the log line `Admin credentials reset from environment (login email: …)`, then remove `ADMIN_RESET_PASSWORD` from `.env` and run `up -d` again. Otherwise every restart resets the password. With an `env_file` (step 3 of "Before upgrading"), put the new `ADMIN_PASSWORD` in your `env_file`, but `ADMIN_RESET_PASSWORD=true` in `.env`, or run `ADMIN_RESET_PASSWORD=true docker compose -f docker-compose.prod.yml up -d` once and then a plain `up -d`: set in the `env_file`, it is replaced by `false` and the reset silently does not happen.

   If `.env` sets an `ADMIN_PASSWORD` shorter than 12 characters, it is your current password, for the same reason. The new version starts with it, because an existing admin is left as is, but refuses it to create or reset the admin. Change the password in Settings > Admin Profile, choosing at least 12 characters, then remove `ADMIN_PASSWORD` from `.env` or set it to at least 12 characters.

3. **Assign the cocktails to their sections again.** Saving a cocktail menu with an older version moved every cocktail back to "Without a section", and these assignments cannot be recovered. In Admin > Menus, open each cocktail menu that uses sections and assign its cocktails again. From this version on, sections are kept.

## Restoring a backup from an older version

This section applies to every version. Read it before restoring, in Settings > Backup & Restore, a backup made by an older version of Carta Cocktail.

### Update the database after the restore

A backup whose database schema is older than the one of the installed version restores, but the database keeps its old schema until it is updated. The restore screen says so ("Restart the backend before going on"). A backup made by a version with the same schema needs nothing: the screen then shows no warning.

- **With Docker**, restart the backend: the container updates the database when it starts (`prisma migrate deploy`), after copying it to `backups/pre-migrate-<date>.db`.

  ```bash
  docker compose -f docker-compose.prod.yml restart carta-cocktail-backend
  ```

- **Without Docker**, from `backend/`, run `npm run db:deploy`, then restart the backend. For a backup from v1.5.0 or older, see below first.

Then open the sign-in page with the "Sign in again once the backend has restarted" button of the restore screen ("Reload the page once the backend has restarted" in older versions), and sign in with the email and password stored in the backup (see [Signing in after a restore](#signing-in-after-a-restore)).

Until the database is updated, the app may answer with server errors. From v1.11.0 on, restoring a backup made before v1.11.0 breaks the admin pages and, in a browser where the admin is signed in, the public menu. Reloading the page shows "Your session could not be checked" with "Internal server error" (before v1.13.0: it signed you out), and signing in fails with the same error, even with the right password. These failures count for the login limit: after 10 attempts the login answers "Too many failed login attempts" until the restart, which clears the counters. Guests can still see the public menu.

### Signing in after a restore

From v1.11.0 on, a restore signs out every session, the one that ran it included. Sign in again with the admin email and password stored in the backup: a password changed after the backup was made no longer works. If you do not know that password any more, reset it as in [README › "Recovering the admin account"](README.md#recovering-the-admin-account) (`ADMIN_RESET_PASSWORD`).

For a backup made before v1.11.0, the sign-out happens at the next start, once the database is updated. The restore writes a `.session-floor` file next to the database (`/app/data/carta_cocktail.db.session-floor` with `docker-compose.prod.yml`), and the next start applies it, then deletes it. Leave it in place.

- If the file cannot be read, the backend refuses to start and its log names it. Set a new `JWT_SECRET` in `.env` (this signs out every session), delete the file, then start again. With `docker-compose.prod.yml` (the container restarts in a loop until then):

  ```bash
  docker compose -f docker-compose.prod.yml stop carta-cocktail-backend
  docker compose -f docker-compose.prod.yml run --rm --no-deps --entrypoint rm carta-cocktail-backend /app/data/carta_cocktail.db.session-floor
  docker compose -f docker-compose.prod.yml up -d
  ```

  Without Docker, delete the file next to the database named by `DATABASE_URL`.
- Without Docker, a start before `npm run db:deploy` stops with a message that asks for it. The file is kept until then.

Putting a database back by hand skips this: the README procedure for a backup made before migrations, the manual restore of a backup larger than 200 MB ([v1.10.0 notes](docs/releases/v1.10.0.md#backups-larger-than-200-mb)), or a `pre-migrate-<date>.db` or `pre-restore-<date>.db` copy put back. The database comes back with its sessions, including those revoked since it was made. Afterwards, set a new `JWT_SECRET` in `.env` (`openssl rand -hex 32`), then run `docker compose -f docker-compose.prod.yml up -d`: this signs out every session.

### When a restart is not enough

In these cases, the database update fails and the backend does not start (with `docker-compose.prod.yml`, the container restarts in a loop):

- **A backup from v1.0.x.** Its schema does not match the first migration, `0_init`. With Docker, the log shows `ERROR: the existing database at … has no migration history and does not match migration 0_init.` The database is not modified.
- **A backup from before v1.8.0 with two categories of the same name or two units with the same abbreviation.** The `schema_integrity` migration refuses them (`P3018`, then `P3009` on each restart). See the [v1.8.0 section](#v180) for the check and the fix.
- **Without Docker only, a backup from v1.1 to v1.5.0.** It has no migration history, so `npm run db:deploy` stops on `P3005`. With Docker, the container handles it. Without Docker, first check that the backup matches `0_init`, as in [README › "Checking a production database before the first upgrade"](README.md#checking-a-production-database-before-the-first-upgrade) (step 3; a v1.0.x backup does not match), then, from `backend/`, mark the database and update it:

  ```bash
  npx prisma migrate resolve --applied 0_init
  npm run db:deploy
  ```

  This is the baseline step of [README › "Database migrations"](README.md#database-migrations).

### Going back to the database you had before the restore

Before switching, the restore copied the database it replaced to `backups/pre-restore-<date>.db`, next to the database (`/app/data/backups/` in the `db-data` volume of `docker-compose.prod.yml`). To go back to it, stop the backend and put that copy back as in [README › "Restoring a pre-migration backup"](README.md#restoring-a-pre-migration-backup), with `pre-restore-<date>.db` in place of `pre-migrate-<date>.db`, then start the backend. Without Docker, copy it over the database file named by `DATABASE_URL`, after removing its `-wal` and `-shm` files. A `.session-floor` file left by the restore is applied at that start: it only signs you out. Then set a new `JWT_SECRET`, as in [Signing in after a restore](#signing-in-after-a-restore).

That copy holds the database only: the photos stay those of the restored backup. To get the photos back as well, once the backend runs on that copy, restore a backup you exported with the installed version.

To use the old backup anyway, fix it on the version that made it, then export it again:

1. Start a separate instance of the version that made the backup, with its own data. For a v1.0.x backup, use v1.5.0: it brings the database to `0_init` with `db push` at each start.
2. Restore the backup there. With v1.5.0, restart the backend afterwards so that it updates the database.
3. Fix it: for duplicates, rename or merge them in the admin, as in step 1 of the [v1.8.0 section](#v180) (move the bottles and recipe lines to the item you keep, then delete the other one).
4. Export a new backup from that instance, then restore it on this one.

To check a backup for duplicates before restoring it, unzip it, copy its `database.db` to `carta-db-copy/carta_cocktail.db`, and run the integrity check of the [v1.8.0 section](#v180) (step 1.2) on it. From v1.12.0 on, the installed image runs the check with another command, given in step 4 of the [v1.12.0 section](#v1120). Without Docker, from `backend/` in a checkout of the installed version (after `npm ci`):

```bash
# v1.12.0 and later
DATABASE_URL=file:/absolute/path/to/database.db npx tsx src/scripts/check-integrity.ts
# v1.8.0 to v1.11.x
DATABASE_URL=file:/absolute/path/to/database.db npx tsx scripts/check-integrity.ts
```

Exit code `0`: no duplicates. Exit code `1`: the output lists them.
