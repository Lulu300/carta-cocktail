# Backend storage, tests and packaging

## Test conventions

- Test files live next to their source: `routes/bottles.test.ts`, `services/availabilityService.test.ts`
- Use the shared helpers from `src/test/helpers.ts` (DB lifecycle, auth, seed factories). Build test data with the factories (`seedFullCocktail`, `seedMenu`, `seedMenuSection`, `addCocktailToMenu`, `addBottleToMenu`, `seedBottle`…) rather than `prisma.*.create`, and extend them when a test needs more
- Each test file follows: `setupTestDatabase()` in `beforeAll`, `cleanDatabase() + seedRequiredData()` in `beforeEach`, `teardownTestDatabase()` in `afterAll`
- Tests run against a real SQLite test DB (`prisma/test/test.db`, defined in `src/test/testDatabase.ts` only), not mocks. It has a folder of its own, so that the copies a restore keeps in `backups/` never mix with those of the developer database in `prisma/backups/`. `src/test/globalSetup.ts` empties and creates this folder once per run and deletes it entirely at the end; `cleanDatabase()` empties every table of the schema
- The test database is shared by every test file of a run: a test that alters the schema (trigger, index, extra table) must restore it in `finally` (or `afterEach`/`afterAll`)
- `vitest.config.ts` pins the reporter, so the console of passing tests shows the same under an AI agent as in a terminal or in CI (Vitest would otherwise pick its `minimal` reporter under an agent)

## Database

- SQLite file at `prisma/carta_cocktail.db`. A relative `file:` path in `DATABASE_URL` starts from `prisma/` (`resolveDatabasePath()`, `src/lib/databasePath.ts`), for the application and for the Prisma CLI (`prisma.config.ts`) alike. URL parameters are ignored
- Prisma 7 client (`prisma-client` generator), generated into `src/generated/prisma/` by `npm install` (`postinstall`) or `npx prisma generate`. Import models, `Prisma` and `PrismaClient` types from there, never from `@prisma/client`
- One shared `PrismaClient` (`prisma` in `src/lib/prisma.ts`), also used by the seed, the scripts and the test helpers. Any other client (backup restore, tests on a temporary file) comes from `createPrismaClient(url)`: never call `new PrismaClient` elsewhere
- Queries outside a transaction wait until the open interactive transaction ends, as with Prisma 6 (`src/lib/serializedAdapter.ts`). Inside a `$transaction(async (tx) => …)` callback, use `tx` only: a call to the shared `prisma` would wait for the transaction itself, until it times out
- The client talks to SQLite through `@prisma/adapter-better-sqlite3` on one connection. It stores `DateTime` as Unix milliseconds as Prisma 6 did (`timestampFormat: 'unixepoch-ms'`). ISO strings would sort apart from existing rows
- The CLI reads `.env` through `prisma.config.ts`; `src/lib/prisma.ts` loads `backend/.env` itself. `npm run db:check` sets its own `DATABASE_URL` (Prisma 7 needs a datasource to replay the migrations, and silently finds no difference without one)
- WAL journal mode, set at startup; `SQLITE_WAL=false` keeps the rollback journal, required when the database sits on a network share (SMB/NFS)
- Cascading deletes on most relations
- Unique constraints on slugs, name pairs, menu-entity pairs
- Seed creates: 1 admin, 3 category types (SPIRIT/SYRUP/SOFT), 18 units, 2 system menus (aperitifs/digestifs), site settings

### SQLite locks

The driver allows up to 5 s for a file lock at startup, during seed and on clients preparing a staged restore. After startup writes, before listening, and on every reconnect after a restore or rollback, call `serveWithoutLockWait()`. It sets `busy_timeout = 0` on the serving connection. Waiting inside this synchronous driver would freeze every request. SQLite can refuse even a brief conflict, including at COMMIT when a reader holds the rollback journal database. Keep `rollbackIfOpen()` in the adapter so the next request cannot see or commit those changes.

An ordinary API write refused with `SQLITE_BUSY` gets [503](api.md#database-errors). A stale WAL snapshot can fail the same way after the other writer commits. The timeout also applies to reads. A reserved writer normally allows them, but an exclusive lock without WAL can make them fail immediately.

After staging, a blocked WAL checkpoint stops the restore. If SQLite reports `DELETE`, the restore sets `busy_timeout = 0` on a dedicated connection before `BEGIN IMMEDIATE`. Roll back any reservation and call `$disconnect()` in `finally`. Either lock conflict returns a generic 500 before changing live sessions or replacing the database or photos. Only the matching log message confirms that refusal. Neither check covers later access. Keep one backend in exclusive control of the database, journals and photos throughout [restore and recovery](../operations.md#contrôler-la-restauration-et-reprendre-après-un-refus).

The server queue is separate. An authentication query arriving during a transaction waits for it without a start deadline. Once authenticated, an interactive transaction can fail to start after 2 s (`maxWait`). A transaction that started can instead expire after 5 s (`timeout`, 30 s for bottle import). Both return P2028 and HTTP 500. A timer or network wait inside the holder lets the start deadline fire. A chain of synchronous SQLite queries can keep the event loop busy past that deadline.

## Ingredient Source Types

`CocktailIngredient.sourceType` determines which FK is populated:

- `BOTTLE` → `bottleId` (specific bottle)
- `CATEGORY` → `categoryId` (any bottle from category)
- `INGREDIENT` → `ingredientId` (free ingredient like lime, sugar)

For `CATEGORY` sources, `CocktailPreferredBottle` records can specify preferred bottles.

## Availability Calculation

`availabilityService.ts` computes how many servings a cocktail can make:

- `loadStock()` loads bottles, categories, ingredients and recipes in a fixed number of queries, whatever the number of cocktails
- That number is fixed, not the volume: each call reads every bottle. The [performance tool](../../scripts/performance/README.md) measures what a public menu costs as the cellar and the recipes grow
- `computeAvailability()` is pure: volumes come from `Unit.conversionFactorToMl` (`null` = not measured, the line only needs some stock), lines sharing a bottle or a category add up before dividing
- A line naming a bottle also counts in the demand on its category when another line asks for that category: 30 ml of a bottle and 30 ml of its category need 60 ml when it is the only one. The bottle keeps its own limit, so another bottle only makes up for the category line (C-77)
- A category counts all its non-empty bottles; `preferredAvailable` only warns when no preferred bottle is left. A preferred bottle moved to another category keeps its link but no longer counts: an update may keep such a link, a new one is refused (C-75)
- An orphan line (known `sourceType` whose source key is NULL or names a missing row, shown "--" in the admin form) stays unavailable with its `reason` and in `missingIngredients`, but does not make the cocktail unavailable. A line with an unknown `sourceType` still does
- A recipe with an orphan line, or a line of an unknown `sourceType`, cannot be exported: the import could not read the file. The export routes answer 409, with the lines in `details` for the admin (`MissingExportSources`) and without details for a guest
- An empty recipe is unavailable, with 0 servings (E-66); a recipe whose lines are all orphans or not measured keeps 999, with `unlimitedServings` true. A measured stock can also give 999 or more, so read that field and never compare the number (C-78). Both fields stay in the admin responses: guests only get `available`
- A missing line carries its `sourceId` and its `missingReason` (`noBottle`, `emptyBottles` with the `emptyBottleNames` of a category, `unavailable`, `notEnough`), a low stock resource its `sourceType` and `sourceId`: the admin names the cause and links to the source
- `withManualSwitch()` adds `offered` (the manual switch, `Cocktail.isAvailable`) and `availableToGuests` (switch on and at least one serving in stock): the admin pages show it and the public endpoints answer it as `available`, one rule for both

## Menu composition

The composition of a menu is its sections, cocktails and bottles, with their order, section and visibility. `Menu.compositionVersion` changes with each of them (C-76):

- A request that sends a whole list, or a complete order, requires the version its client read. Write it in `services/menuComposition.ts`, on top of `claimComposition()`, which checks and replaces the version in one statement. Call it first in the transaction
- Any other write calls `recordCompositionChange()` in its transaction, once per menu it changes, even through a cascade or from another resource, and answers `composition`. A write that changes nothing in the menu leaves the version: `compositionAfter()` decides which. An accepted sort always changes it, even to the same order
- `PUT /menus/:id` without a list checks and answers no version: its client may not have read the current composition. Never add `compositionVersion` to that answer
- Read a menu with its version through `readMenuDetail()`, outside a transaction: Prisma reads the row of the menu before its relations, so the version is never newer than the items
- Never read `updatedAt` for this: it moves the public list of menus, and a section does not touch it. Guests never receive the version
- Read sections and items with `MENU_ORDER`, for the admin and guests alike: two of them can share a position

## Recipe version

`Cocktail.recipeVersion` covers every field and list `PUT /cocktails/:id` writes, the photo excluded (C-102). It shares `services/rowVersion.ts` with the composition of menus:

- Replacing `ingredients` or `instructions`, even with an empty list, requires the version its client read. Call `claimRecipe()` first in the transaction, before any read: SQLite refuses a write made after a read another connection outdated, and the client would get a 503 instead of the 409
- Check defects and preferred bottles in that same transaction. A refusal then also gives the version back
- An update of the other fields calls `recordRecipeChange()` when a value really changes, and answers no version: its client may not have read the current recipe
- A deletion that removes lines or preferred bottles finds its recipes with `findChangedRecipes()` before it deletes, calls `recordRecipeChanges()` in its transaction and answers `recipes`. Any new indirect write must do the same
- Read a recipe for its editor through `readCocktailDetail()`. Prisma reads each list with a query of its own, so only its interactive transaction ties the lines to the version. An array of one query gets no transaction from Prisma. Its long `maxWait` lets the read queue behind an import. `GET /cocktails` has no such transaction: it can give newer lines with an older version, which a replacement then refuses
- Only reads of a whole recipe and answers to a versioned write give the version. Menus, photo uploads and guests never receive it

## Translations

Entity names support multi-language via JSON strings stored in SQLite (`'{"fr": "Rhum", "en": "Rum"}'`).
Never `JSON.stringify` or `JSON.parse` them by hand: use the helpers of `src/utils/translations.ts`:

- `serializeTranslations(body.nameTranslations)` writes the value the `Translations` schema checked
  (`undefined` leaves the column untouched, blank languages are left out, nothing left clears it);
- `parseNameTranslations(entity)` turns the strings of an entity and of its relations into objects
  before `res.json()` (`nameTranslations`, and the `pluralNameTranslations` and
  `abbreviationTranslations` of a unit): every response sends objects, never strings;
- `parseTranslations(raw)` reads one column (exports).

The forms accept `fr` and `en` only. Older rows may hold other languages, which exports write. The
recipe import (C-84) and the bottle import (C-89) read them all. For an entity to create, the
confirmation accepts another language only with the text of the file for that entity, and refuses the
request otherwise, even if an existing row ends up being used (`importedTranslations`,
`src/services/importedTranslations.ts`). Data sent with another choice (`use_existing`) is ignored.
What is stored follows the usual rules: texts are trimmed and composed (NFC), blank ones are left out.

The confirmation keeps nothing from the preview. "The file" is what the same request says it holds:
`recipe`, or the `payload.categories` entries whose lowercased name is the key of the choice. The
check finds a choice that contradicts the request. It does not prove where the request comes from.

A bottle file whose translations are not texts keeps its category: the preview leaves out what it
cannot read, never converts it, and lists it in `warnings` (`unreadableTranslations`). A recipe file
is still refused in that case (C-91).

The names and translations of categories, units and ingredients, and the translations of category
types, go through `nameToStore` / `translationsToStore` (`src/utils/storedNames.ts`) before they are
written: a new value is stored composed (NFC), a value sent back exactly as stored is kept. An
optional name (a unit's plural) goes through `optionalNameToStore`.

A unit's `menuDisplay` (E-69) tells how the public recipe writes a quantity: `ABBREVIATION`
("2 cl"), `NAME` ("8 feuilles", with `pluralName` and its translations) or `NONE` ("½ citron vert").
A unit created without it gets `defaultMenuDisplay()` (`src/utils/unitMenuDisplay.ts`): the
abbreviation for a unit converted to ml, the name otherwise.

## File Uploads

Every upload goes through multer, whose `limits.fileSize` is the largest file accepted, that size included: multer (2.5.0) passes `fileSize + 1` to busboy, which stops as soon as a file reaches the limit it is given. A file of exactly the limit is therefore accepted, one byte more gives `LIMIT_FILE_SIZE` and a 413. One exported constant per limit, used by multer and by the tests at the boundary (limit - 1, limit, limit + 1):

| Upload         | Constant                                                 |
| -------------- | -------------------------------------------------------- |
| Cocktail photo | `MAX_IMAGE_BYTES` (`services/cocktail/cocktailImage.ts`) |
| Bottle import  | `MAX_BOTTLE_IMPORT_BYTES` (`utils/bottlesImport.ts`)     |
| Backup restore | `MAX_BACKUP_UPLOAD_BYTES` (`services/backupService.ts`)  |

nginx (`frontend/nginx.conf.template`) limits the whole multipart body, so its `client_max_body_size` keeps a margin above each limit for the multipart envelope. `src/uploadLimits.test.ts` reads the template and fails when a file of exactly a backend limit, with its envelope, would no longer fit under the limit of its nginx location. The admin page checks the backup size before sending it (`frontend/src/pages/admin/SettingsPage.tsx`).

## Image Upload

- Limit: `MAX_IMAGE_BYTES` (see File Uploads)
- Accepted: jpg, jpeg, png, webp. multer keeps the file in memory; sharp (`services/cocktail/imageVariants.ts`) decodes it once (`MAX_INPUT_PIXELS`, 100 Mpx, bounds the memory), applies the EXIF orientation, drops every metadata block (GPS included) and writes `<uuid>.webp` (1600 px wide at most, the name stored in `imagePath`), `<uuid>-960.webp`, `<uuid>-480.webp` and `<uuid>-og.jpg` (1200 px, the `og:image` of link previews). The upload itself is never kept (decision of 2026-11-27); a file sharp cannot read, or one over the pixel limit, gets a 400 (`errors.invalidImage`)
- Every copy is named after `imagePath` (`derivedVariantNames()`). `frontend/src/utils/uploads.ts` interpolates the photo and the 480 and 960 WebP candidates. The share route encodes the whole JPEG preview name. Keep the interpolated candidates in `ambiguousUploads()` in sync. Call `removeImageFile()` after the recipe change commits (C-117). It checks every candidate against remaining main photos by exact name and file identity, including case and Unicode aliases. A shared main photo keeps its copies until its last reference goes. Different photos of the same stem lose their shared copies with the first photo unless a recipe uses a copy as its main photo (C-115)
- Check raw references before filtering paths. A failed database or volume check, a shared identity with multiple hard links or a remaining name ambiguous in a URL or `srcset` (`ambiguousReference()`, C-100) logs a warning and keeps all old files. A retained file can block restore under C-110 if it occupies a missing, reproducible copy’s place under another spelling. See [recovery](../operations.md#fichier-de-casse-différente-à-la-place-dune-copie-réduite). Failed uploads still discard their fresh files directly
- Check candidates before references to avoid unlinking a copy that appeared between lookups. Export keeps possible root aliases of UUID copies alongside literal filenames. A simple nested path or query mention alone does not claim the root copy. Keep this check local to export. Restore and offline cleanup share `photoReferences()`. Never remove an entry needed by either URL. A C-110 refusal involving an alias for the retained photo has a separate [offline reassignment procedure](../operations.md#réattribuer-une-photo-encore-servie-sur-une-copie-isolée)
- No request can assign an existing filename to a recipe, and `maintenance.ts` makes restore wait for cleanup. Preserve both properties when adding ways to set `imagePath`. Ordinary writes can overlap, so a backfill already in progress may still leave extra copies
- Photos stored before the copies existed keep their original file, never rewritten. `backfillImageVariants()` adds the missing copies in the background at startup (`src/index.ts`) and after a backup restore; until then the public pages and link previews use the photo itself
- Stored at the root of `config.uploadDir`: `UPLOAD_DIR`, or `<repo>/uploads` when it is not set. The Docker image and both compose files set `UPLOAD_DIR=/app/uploads` (the `uploads` volume)
- A backup restore usually flattens `uploads/` (C-05). A nested file keeps its path when a recipe requests that path (C-117) or when the volume takes it for a missing root copy that its photo can make again (C-107). Choose requested roots independently of nested basenames. Compare decoded requests in memory only. For every archive, require both the literal original and access at its main `src` URL before switching. Probe close root spellings with fixed names on the staging volume. Require a unique match for a main photo alias even for root-only archives. Reject an absent, hidden or undecodable target before flattening or backfill can supply a namesake. A hypothetical `srcset` token need not exist. A missing WebP width can fall back to the original. Check that a flattened file or the first folder of a retained path cannot occupy that unresolved width. Keep these priorities separate from C-110 ownership. Only archive entries validated by `ownPathSegments()` supply paths to `writeToOwnFolders()`. A path that cannot be made, or a folder left where backfill writes a copy or its `partialName()` while missing, refuses the whole restore before the switch (400). That folder check covers legacy and shared copies too
- Any archive, sub-folders or not, is also refused (400) when the target volume takes a root file for a copy that the archive lacks under its exact name and that at least one of its photos can make again (C-109, C-110). `canMakeVariants()` encodes the missing copies as the backfill would: legacy, shared and larger photos count. The file is kept when no photo can make the copy, when the volume tells the names apart, or when it is itself a referenced photo or the exact copy of one. A flattened nested file never triggers this refusal. Photos of one stem (`a.jpg` and `a.webp`, or `A.jpg` and `a.png` on a case-insensitive volume) have one file for their copies, so one recipe can show the thumbnail of the other. No rule detects this (C-115)
- Served statically at `/uploads/*`
- Tests build real images with `src/test/images.ts` (`testImage()`, `jpegOfSize()`, `writeStoredPhoto()`)

## Installation and runtime

**Install scripts**: npm 12 skips the install scripts of dependencies that `allowScripts` in `package.json` does not list (npm 11.19 only warns). Only `better-sqlite3` is allowed: without its script the native binary is missing. `esbuild`, `prisma`, `@prisma/engines` and `fsevents` are denied (`false`): their binaries come from platform packages or from `prisma generate` (the project `postinstall`). Keys have no version, so a Dependabot bump keeps working. A new dependency whose script is needed must be added to `allowScripts` (`npm install-scripts approve <pkg> --no-allow-scripts-pin`), otherwise denied (`npm install-scripts deny <pkg>`), so that `npm ci` prints no `install-scripts` warning. The `prod-deps` stage of the `Dockerfile` opens `better-sqlite3` and encodes an image with `sharp`, and fails the build when either binary is missing. It prunes with `--omit=dev` only: `--omit=optional` would drop the binary of sharp, so the optional peers of the dev tooling (typescript, magicast) are cut by `docker/prune-unused-deps.mjs` instead.

The Docker image holds the runtime dependencies only and runs as the `node` user (uid 1000): code that runs there (server, seed, scripts) lives in `src/` and is compiled by `npm run build`. It never relies on `tsx`. The image has no `src/`: the Dockerfile bundles `prisma.config.ts` with `src/lib/databasePath.ts` into `dist/lib/prisma.config.js` (esbuild), which `docker/prisma.config.js` loads, so `databasePath.ts` imports Node built-ins only. A new file in `src/scripts/` stays a thin entry point and is added to the coverage exclusions (`vitest.config.ts` and [the shared delta rules](../../scripts/workflow/delta.mjs)).
