# Frontend conventions

## Styling Conventions

Keep the guest's choice in `localStorage` under `theme`. Apply `data-theme` on `<html>` in both `utils/theme.ts` and `public/theme-init.js` so the first paint matches. The CSP forbids inline scripts. Keep admin pages dark in both modes.

- Art direction "Comptoir" (E-64): walnut, brass and cream. Colors only through the tokens of `index.css`, never a Tailwind palette color (`text-green-400`, `bg-gray-600`, `bg-white`): `canvas` (page), `surface` (cards, header, sidebar), `surface-2` (fields, chips, hover), `line` (decorative separators), `line-strong` (outlines of fields and controls, 3:1), `fg`, `fg-soft` (recipe text), `fg-muted` (secondary text), `accent`, `on-accent` and the four states. `src/theme.test.ts` checks the contrast of every pair in both themes: a new pair or a changed value goes through it. The palette's own exceptions: the user-picked colors of category types (`utils/colors.ts`) and the scrims of modals and drawers (`bg-black/50`)
- The accent is rare: the brass marks the primary action, the active item (section, sidebar entry, switch, selected choice), the focus and the decorative rules, nothing else. Titles are in `fg`, eyebrows in `eyebrow` (small capitals in `fg-muted`), tags and ingredient lists in plain text joined by " · ", quantities in `fg` 600 with tabular figures. Secondary buttons have a `line-strong` border and `fg` text, ghost buttons `fg-muted` text; a link that looks like a button takes `buttonClasses()` (`components/ui/buttonClasses.ts`). No green for an "on" or "positive" state: a switch is brass when on, a neutral state (a sealed bottle) is `fg-muted`
- Typography: titles in Cormorant Garamond (`font-serif`), at 500 or 600 and never under 20 px (its strokes are thin); everything else in Inter (`font-sans`). Sizes from the fluid scale: `text-display` (menu, home and cocktail titles), `text-title` (admin page titles, `PageTitle`), `text-section`, `text-card`, `text-lead`, `text-body`, `text-small`, `text-meta` (card details), `text-eyebrow`; no arbitrary size (`text-[0.8125rem]`)
- Shapes: two radii, `rounded-card` (14 px: cards, modals, photos) and `rounded-control` (10 px: buttons, fields), plus `rounded-full` for pills. Cards: `bg-surface border-line shadow-card`; their hover is one effect, `hover:border-line-strong` and a 2 px lift under `motion-safe:`. Fields: `bg-surface-2 border-line-strong`, focus by a brass border and a halo (`fieldFocusClasses`). A photo gets the inner frame of `photo-frame` on its wrapper, which sets a light picture apart from a light card
- All text via i18n keys, never hardcoded strings: `npm run lint` rejects literal JSX text (`i18next/no-literal-string`; symbols, digits and emojis are allowed)
- Responsive layout with sidebar navigation on admin. Public pages take their widths and card grids from `pages/public/publicLayout.ts` (88rem container with a fluid gutter, `auto-fill` grid of 16.5rem columns: four at 1280 px, 72rem cocktail page); the menu's grid or list view comes from `utils/menuViewMode.ts` (rows below `sm`, unless the guest picked a view)
- Never a tinted `/10` or `/20` tone (`bg-success/10 text-success`, the default `Badge` tones) over a photo: the picture shows through and colored text falls to 1.3:1 on a light or saturated image. A badge laid over a photo is `<Badge onMedia>`: an opaque `bg-canvas/90` pill with `text-fg` and a `ring`, whose tone is a 6 px dot; it keeps the dark colors in the light theme (`on-media` in `index.css`), since it sits on the picture, not on the page. In a compact row, where a pill would be too loud, a badge is `<Badge bare>`: the dot and the text. Servings badges go through `ServingsBadge` (`utils/servings.ts`: one rule for the public menu and the admin, warning at 3 servings or fewer, "No stock limit" from `unlimitedServings` or, in an older response without it, when no line has a count; never from the number, C-78)
- Admin page widths: every page is a `PageContainer` (`components/admin/`), `width="form"` (48rem) for a form page, `width="list"` (whole width) for a list or a table. Both start at the left edge, so the title never moves from one page to the next. Admin table cells use the classes of `components/ui/tableClasses.ts` (`px-4 py-3`, numbers on one line in tabular figures, `secondary` columns dropped below 96rem)
- Touch targets: an icon button is an `IconButton`, at least 44×44 px. On a phone (under `sm`), a row of actions goes to a second line rather than overflowing the 375 px screen; header labels may shrink to an icon with the text kept in `max-sm:sr-only`

## Accessibility

`index.css` draws the keyboard focus on every element (`:focus-visible`), never remove it with `outline-none`. Form fields go through `Field`/`Input` or get an `aria-label`; icon-only buttons through `IconButton`. Dropdowns use `useDisclosure` (Escape, click outside, `aria-expanded`), autocompletes `useComboboxKeyboard` with `ComboboxListbox`. Informative text uses `text-fg-muted` or lighter, never `text-gray-500`/`600`; transitions get `motion-reduce:transition-none` and scale effects `motion-safe:`

Page tests check serious and critical axe violations with `expect(await axe(container)).toHaveNoViolations()` from `src/test/axe.ts`. Check color pairs in `src/theme.test.ts` and verify contrast in a browser with Lighthouse. jsdom cannot check rendered colors.

## Test conventions

- Test files live next to their source: `utils/colors.test.ts`, `pages/admin/BottlesPage.test.tsx`
- Use the shared test utilities from `src/test/test-utils.tsx` (custom render with BrowserRouter)
- Setup file `src/test/setup.ts` provides jest-dom matchers and a matchMedia mock, loads the real i18next instance, starts the MSW server and resets handlers, factory ids and `localStorage` after each test
- i18n is the real instance, loaded as the app has it once the admin is open (`i18n/index.ts` and `i18n/admin.ts`, so both bundles), in English at the start of each test: never mock `react-i18next`. Assertions read the English texts the user sees, by role and accessible name where possible (`getByRole('button', { name: 'Add Unit' })`), not translation keys. Props that carry a key for the component to translate (`messages: { created: 'units.created' }`) keep the key. A plural is checked with the form the test's count picks (`'1 bottle'`, `'5 bottles'`). A text shared by two elements is told apart by role, `within` or position. A test of another language switches the real instance (`await i18n.changeLanguage('fr')`, in a `beforeEach`) and reads the French texts; `setup.ts` goes back to English after each test. A key found in no bundle fails the test that displays it (`src/test/missingKeys.ts`); only `missingKeys.test.ts` may invent one. The one local mock left, `LanguageSelectorFallback.test.tsx`, fakes `i18n.language` for values the real instance never yields
- Environment: jsdom via Vitest
- API calls go through the real `services/api.ts` to an MSW fake backend (`src/test/msw/handlers.ts`, one default handler per endpoint). Do not `vi.mock('services/api')`: set the answers a test needs with `mockApiResponse`, `mockApiError`, `mockApiPending`, `mockNetworkError`, `holdApiResponse` (answers when the test releases it), `mockItemInUse` (a DELETE refused with the impact of an item in use, accepted with `?force=true`), and check what the page sent with `captureRequest` (`src/test/msw/utils.ts`), called after the answers of the same endpoint (MSW tries the handler added last first). A request without a handler fails the test. A stateful page (menu editors, import wizards) gets its own `server.use(...)` handlers that store the data and record each request, built with the shared `readJsonObject`, `errorResponse` and `pendingResponse` of `src/test/msw/utils.ts`
- Build test data with the typed factories of `src/test/factories.ts` (`buildBottle`, `buildCategory`…), never with `as never` casts. The public routes send other shapes than the admin ones: build them with `buildPublicMenu`, `buildPublicMenuCocktail`, `buildPublicMenuBottle`, `buildPublicCocktail`, `buildPublicMenuSummary`
- Real providers and components rather than mocks: wrap in `AppProviders` (`src/test/appProviders.tsx`: the real `AuthProvider` and `SiteSettingsProvider`) when a page or hook reads the session or the site settings; store a token in `localStorage` for the admin case. Mock a component only when it has its own tests and the page only needs its outcome (the import wizards, `exportZip`)
- A file download goes through `mockDownload()` (`src/test/download.ts`), which records the saved file names. `rejectNextFetch(value)` covers code that guards against a non-Error throw. Both undo their stubs when the test ends
- Run with coverage locally: `npm test -- --coverage`

## Playwright

Run [the isolated E2E launcher](../../scripts/test-stack/README.md) for browser and server behavior. Playwright checks English text and roles in Chromium, including a Pixel 7 profile for `*.public.spec.ts`. Each profile has its own stack and API quota. Keep labels in sync. Journeys do not count toward Vitest coverage.

The browser matrix replays the journeys tagged `@matrix` in French at 375 px. `E2E_BROWSER` picks its engine, `chromium`, `firefox` or `webkit`. Launch once per engine, so each gets its own stack, session and API quota:

Install the e2e dependencies first (`npm ci` in `e2e/`): the block below only adds the browser.

```sh
export PLAYWRIGHT_BROWSERS_PATH=0 PLAYWRIGHT_SKIP_BROWSER_GC=1
(cd e2e && npx playwright install webkit)
E2E_BROWSER=webkit node scripts/test-stack/run.mjs e2e
```

The two variables keep the browser in the worktree, as explained in [the launcher instructions](../../scripts/test-stack/README.md).

- A `@matrix` journey takes its texts from the `labels` fixture. Add both languages to `support/labels.ts`, written out so that a wrong translation fails.
- Tag a journey `@matrix-only` to keep it out of the main suite.
- Check the width with `expectFitsScreen` (`support/layout.ts`), axe and rendered colors with `expectAccessible` (`support/a11y.ts`).
- Playwright's WebKit is recent. It does not stand in for a check on Safari 16.

- Import `test` from `../support/test` so Playwright verifies the stack URL. Use `AdminApi` in `support/api.ts` and `uniqueName()` to create the scenario. Click through the UI only for the behavior under test.
- Every API request counts toward 600 a minute for the whole stack. Before adding a journey, [measure what is left](../../scripts/test-stack/README.md#adding-a-journey). The launcher fails on any HTTP 429, even one the page hides.
- The back/forward cache needs the full Chromium, `channel: 'chromium'`, as in `bfcache.public.spec.ts`. The headless shell has none, and `page.goBack()` never ends on a page restored from it.
- Search for the item because the database retains data from other journeys. Never reset it. Fix flaky tests without retries.
- The admin signs in once in `auth.setup.ts`. Restoring a backup ends every session, so that journey signs in again. Remember the failed-login limit and the backup limit of 10 requests per 15 minutes. A fresh launcher invocation gets a new backend.
- On failure, inspect the Playwright report, trace, screenshot and container logs.

## Auth Flow

1. `AuthContext` loads token from `localStorage` on mount
2. Calls `GET /api/auth/me` to validate token. Only a 401 ends the session; any other failure (rate limit, server or network error) keeps the token and sets `sessionError`, and `ProtectedRoute` shows a screen with the server message, "Retry" (`retrySession`), "Sign in again" (`logout`, then the redirect to `/login`) and "Back to home"
3. On login, stores token and user in state + localStorage
4. `ProtectedRoute` in `App.tsx` redirects to `/login` if no user

## Locale bundles

Messages are split in two bundles so guests do not download the admin texts. A key goes in `locales/public/` when a file of the first load (reached from `main.tsx` through static imports) uses it, otherwise in `locales/admin/`; `src/i18n/bundles.test.ts` checks the split and fails with the keys to move. A new lazy chunk behind `/login` or `/admin`, or shown by a public page to the signed-in admin only (the preview banner of an unpublished menu, `MenuPublicPage`), goes through `lazyWithAdminMessages` (`i18n/lazyWithAdminMessages.ts`). Each lazy chunk adds its name and its preload list to the entry chunk: `build.modulePreload.resolveDependencies` (`vite.config.ts`) leaves out of those lists the chunks of the public shell, which are loaded already. A new language with its own message files goes in `TRANSLATED_LANGUAGES` (`i18n/index.ts`, from which `SUPPORTED_LANGUAGES` derives), in the message maps of `i18n/index.ts` and `i18n/admin.ts` (typed by `TRANSLATED_LANGUAGES`, so `tsc` fails until both list it), in `LANGUAGE_NAMES` (`utils/localization.ts`, the names `LanguageSelector` lists), in `CONTENT_LANGUAGE_NAMES` (same file, the labels of the entity name fields of `TranslationFields`) and in `flagComponents` (`LanguageSelector`). Language names are endonyms, never translated. A regional variant without files (`en-GB`) goes in `SUPPORTED_LANGUAGES`, `LANGUAGE_NAMES` and `flagComponents` only (plus `buttonLabels` when its code does not fit the selector's button: `UK`): it has no entry in the message maps and i18next serves it the messages of its base language, and entity names use the translation of its base language. The detector keeps a supported regional code (`en-GB`) and reduces the others to their base language (`en-AU` -> `en`). Only a language picked in `LanguageSelector` is stored (`storeLanguageChoice`, `utils/languageChoice.ts`): the detector caches nothing, so a language nobody picked is detected again at each start. Every language, regional variant included, also gets its date format in `DATE_FORMATS` (`utils/dates.ts`); without one it uses the format of its base language, then English.

## Dates

Dates follow the app's language (`i18n.language`), never the browser's: a date field is a `DateInput` (`components/ui/DateInput.tsx`, not `<input type="date">`), which shows and reads the language's format and hands the form an ISO `yyyy-mm-dd` value, and a displayed date goes through `formatDate` (`utils/dates.ts`). Dates are stored at midnight UTC, so `formatDate` reads their UTC day.

## TailwindCSS v4

Uses `@import "tailwindcss"` syntax (not `@tailwind` directives). The design tokens of the "Comptoir" art direction (E-64) are in the `@theme { }` block of `index.css`: colors, the two radii, the fluid type scale. The light theme redefines the same variables under `:root[data-theme='light']`. Patterns shared by several components are `@utility` blocks of the same file (`shadow-card`, `eyebrow`, `rules-around`, `rule-after`, `photo-frame`, `quantity-list`): their CSS stays out of the JavaScript of the first load. A media query in `rem` follows the default font size of the browser, never a size set on `<html>`: check both, as only the first one puts the names of `quantity-list` under their quantities. Above that, the list may go past the recipe, up to the edge of the window, before it wraps a quantity or breaks a word. For this, `recipe-page` (`index.css`) runs to the right edge on a screen and gives a margin to everything else: a new block of the recipe page belongs in an `article > section`, in the `article` or beside `#recipe-card`, or its width must be checked. Measure the room with percentages, never with `100vw`, which counts the scrollbar. In Playwright, `Page.setFontSizes` (CDP, Chromium only) changes the default size. How each phone enlarges text differs: check it there before relying on it. On paper, the titles, the ingredients and the steps are in points, but text with a size class keeps its `rem` and grows with the text of the page, such as the number of glasses and its label (`text-sm`). Write a gap that must not grow in points too (`print:gap-[18pt]`).

## Supported browsers

Safari and iOS 16.0+, Chrome and Edge 107+, Firefox 104+ (`build.target` in `vite.config.ts`, the targets of v1.11; Vite 8's default would require Safari 16.4). Old tablets serve as menu displays and for the admin. Do not remove the target: Tailwind writes its breakpoints as range media queries (`width>=40rem`), which Safari before 16.4 ignores, and only this target makes the minifier rewrite them as `min-width`. CI checks the built CSS with `.github/scripts/css-media-ranges.mjs`. The target lowers syntax, not APIs: guard a browser API newer than any of these targets (`URL.canParse`, `Object.groupBy`, `Promise.withResolvers`, or `Array.prototype.toSorted`: Chrome 110, Firefox 115…) or avoid it. Avoid container queries: Firefox reads them from 110 only. A container also contained layout before Chrome and Edge 129, Firefox 133 and Safari 18.4, so an absolute list that leaves it may not scroll into view.

## Progressive web app

`vite-plugin-pwa` (`vite.config.ts`) writes `dist/manifest.webmanifest` and a Workbox service worker, `dist/sw.js`, in `autoUpdate` mode: a new deployment's worker takes over at once, in every tab. `src/pwa/registerServiceWorker.ts` then reloads a public page, but never an admin or login page (`ADMIN_PAGES`, `src/pwa/adminPages.ts`), where a form may be in progress: there `UpdateAvailableBanner` (`components/admin/`, rendered by `AdminLayout` and `LoginPage`) offers a Reload button, through the small store of `src/pwa/updateAvailable.ts`. `main.tsx` imports that module after the `load` event, so the first load of the public menu carries none of it, and only in production (`npm run dev` has no service worker).

- **Precache**: the public shell only, listed by the `publicShell` plugin of `vite.config.ts` from the chunk graph (the entry chunk and its static imports, the registration chunk, the Latin fonts, the icons). Chunks reached through `import()` (login, admin, jszip) stay out. The fonts come from `globPatterns`: the variable Latin files, plus the Cormorant italic, which has a pattern of its own; a new font or style needs its pattern. `bundle-budget.mjs` fails the CI if the precache holds admin code, misses a chunk of the first load or misses a Latin font of the stylesheet.
- **Runtime caches**: `NetworkFirst` (3 s) on `/api/public/` requests other than page loads (the link preview pages of `/api/public/share/` stay out), `CacheFirst` (200 entries, 30 days) on `/uploads/`, nothing else. A request with an `Authorization` header (the admin) is never cached nor answered from the cache. The first visit loads the menu before the worker exists: `registerServiceWorker.ts` requests those URLs again once the worker controls the page. Its list of cached paths repeats the one of `vite.config.ts`, whose matchers are copied into `sw.js` and cannot import it.
- **Navigation**: offline, any page but `/admin`, `/login` (`ADMIN_PAGES`, also imported by `vite.config.ts`), `/api/` and `/uploads/` gets the precached `index.html`.
- **Iframes**: `public/sw-frame-navigations.js`, imported by `sw.js` before the Workbox routes, sends every navigation of a frame to the network. The precached `index.html` carries the headers of `/index.html` (`frame-ancestors 'none'`): served in a frame, it would block an embedded menu (F-10).
- **nginx**: `/sw.js` and `/manifest.webmanifest` are served with `Cache-Control: no-cache`, the manifest as `application/manifest+json` (`nginx.conf.template`); the smoke test checks both. The CSP needs nothing more: `worker-src` and `manifest-src` fall back to `default-src 'self'`.
- **Tests**: Vitest does not load the plugin; `vitest.config.ts` points `virtual:pwa-register` to the stand-in `src/test/pwaRegister.ts`.
- **Icons**: `pwa-icons/icon.svg` and `maskable.svg` (the glass inside the safe zone, 80% of the width), rendered at 512 px with headless Chrome, which cannot render a smaller window: `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --hide-scrollbars --window-size=512,512 --screenshot=../public/pwa-512.png icon.svg` from `pwa-icons/` (then `maskable.svg` to `pwa-maskable-512.png`). The 192 px icon and the 180 px `apple-touch-icon.png` are scaled down from `pwa-512.png` (`sips -z 192 192 pwa-512.png --out pwa-192.png` on macOS).
- **Stuck worker**: [The operations guide](../operations.md#désinscrire-un-service-worker-bloqué) gives the steps to unregister it in each browser. A service worker needs HTTPS (or `localhost`).

## API page

`/admin/api` (`pages/admin/ApiDocsPage.tsx`) shows the OpenAPI document of every route (`GET /api/openapi/full.json`, read with the session through `services/api.ts`) with Scalar (`components/admin/ApiReference.tsx`). The viewer weighs about 2 MB with Vue: it is a lazy chunk of its own, loaded by the page only, and `bundle-budget.mjs` fails if `node_modules/@scalar/` reaches the first load or the precache. Its settings (`apiReferenceConfiguration.ts`) hand it the session token for its "Test Request" button and turn off everything that calls scalar.com (fonts, AI agent, MCP, telemetry): the CSP is not widened, and `e2e/tests/api-docs.spec.ts` checks the page under nginx's CSP. Scalar has its own translations: its locale follows the app's language. In jsdom, Scalar renders its content once per test file: a second page test checks the page around it, not the viewer.

## Import/Export

- Single cocktail: JSON export/import with dependency resolution wizard
- Batch: ZIP export of multiple cocktails via `exportZip.ts` using JSZip
- Import wizard: 3 steps (upload, resolve dependencies, confirm)

## Install scripts

npm 12 skips the install scripts of dependencies that `allowScripts` in `package.json` does not list (npm 11.19 only warns). None is needed here: `fsevents` (optional, macOS) is denied because its binary ships prebuilt in the package, and `vue-demi` (a dependency of Scalar) because its script only switches to Vue 2, and its published files already target Vue 3. A new dependency whose script is needed must be added to `allowScripts` (`npm install-scripts approve <pkg> --no-allow-scripts-pin`, no version so that a Dependabot bump keeps working), otherwise denied (`npm install-scripts deny <pkg>`), so that `npm ci` prints no `install-scripts` warning.
