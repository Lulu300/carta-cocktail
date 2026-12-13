# Maintainability review

The [informational workflow](../../.github/workflows/quality.yml) posts a GitHub Actions
job summary for PRs that touch an application, E2E or this check. It has read access
and makes no edits. Confirm the consumer of a symbol before removing anything.
A repeated block may represent different behavior that needs to evolve separately.

## Reproduce a report

Run at the repository root with Node 26, Git history for both refs and `tar`.

```sh
npm --prefix scripts/quality ci --ignore-scripts
npm --prefix scripts/quality test
node scripts/quality/report.mjs origin/develop
```

Supply the PR base SHA to reproduce CI exactly. The report compares **committed HEAD**
with its merge base, ignoring local edits. Setting the argument to `HEAD` checks an empty
diff. Tool versions and native binaries come from the [isolated lockfile](../../scripts/quality/package-lock.json).
No application install, generators or database are needed. Findings exit successfully.
A tool error exits nonzero and the optional job can fail without blocking the PR.

The [comparison](../../scripts/quality/report.mjs) scans temporary Git archives and
reuses results for identical package trees. It counts occurrences by category, path and
symbol, mapping Git renames before matching. Line shifts do not change identity.
Moving and extensively rewriting a file can defeat Git's rename detection.
The table counts all findings at each revision. Only new findings and changed complex
functions get locations below it. The elapsed time excludes install and tests.

## How to triage

- **Reachability.** Knip follows literal imports, including lazy pages, translations and
  service worker registration. A test consumer counts as use. Findings are grouped by
  definition path, with Vitest files, `src/test/` and Playwright in tests. Unused
  development dependencies of application packages appear under tooling.
  A second pass counts references within the defining file. For an export used
  internally only, review whether the export modifier is needed. An unreachable
  file has no known entry path. Check computed paths and external callers first.
- **Exact clones.** jscpd compares TypeScript and TSX together within each package,
  separately for production and tests. The minimum is 10 lines and 80 tokens.
  Compare both ranges and decide whether the code has a common reason to change.
  The report counts distinct occurrences of each block by file. A rename can
  change which file jscpd pairs with the others. Each additional occurrence
  appears once, alongside a surviving copy when available.
- **Complex functions.** The TypeScript syntax tree gives each function a starting
  score of one. Each `if`, loop, `case`, `catch`, ternary and short-circuit expression
  (`&&`, `||`, `??`) adds one. Nested functions score separately. A score above ten
  invites a look at branches and missing tests. Edits inside the function, including
  formatting, can bring it back into the report even if the score stays the same.

## Indirect consumers and exclusions

Keep the [entry points and exceptions](../../scripts/quality/inspect.mjs) in sync with
these consumers. The CLI reads configs as source without installing their plugins.

| Consumer | Reason |
| --- | --- |
| Backend process, Docker, upgrade checks and contract generation | The server, seed, migration state, integrity check, contract generator and Docker scripts run independently. The MCP sandbox starts `sandboxWorker.ts` by a computed path. |
| Frontend HTML and Workbox | The HTML starts `main.tsx` and `theme-init.js`. Workbox imports `sw-frame-navigations.js` at runtime. |
| Vitest, Playwright and config loaders | Test files, setup modules and configs serve as roots. Loaders consume config exports, Vitest global hooks and the virtual PWA stub by convention. |
| Generated and ambient code | Prisma owns `src/generated/`. API contracts own `src/types/generated.ts`. Ambient `*.d.ts` files can be used without imports. Change their inputs or declarations manually. |
| Backend dependencies | The generated client uses `@prisma/client`. The Prisma adapter loads `better-sqlite3`. Development commands and the source worker invoke `tsx`. |
| Frontend dependencies | CSS imports `tailwindcss`. Vitest loads `jsdom` by name. Testing Library uses `@testing-library/dom` as a peer. Frontend and E2E invoke `prettier` as a CLI. |

On `1fbbbbf`, the initial dependency scan reported eight indirect uses across the
three manifests. The scoped exceptions above removed all eight. One production
clone remained in `CocktailsPage.tsx` and `IngredientsPage.tsx` (21 lines, 98 tokens),
alongside 15 test clones. An empty diff took about four seconds locally. Recheck
false positives on real PRs before considering a required check.
