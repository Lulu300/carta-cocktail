# Maintainability review

The [informational workflow](../../.github/workflows/quality.yml) posts a GitHub Actions
job summary for PRs that touch an application, E2E or this check. It has read access
and makes no edits. Confirm the consumer of a symbol before removing anything.
A repeated block may represent different behavior that needs to evolve separately.

## Script checks

Application formatting, ESLint and TypeScript checks stop at their package
boundaries. E2E checks formatting and types. These commands do not cover the
repository's `scripts/` or `.github/scripts/` trees. After installing the quality
tools, `npm --prefix scripts/quality run format` formats that package's top-level
`.mjs` files and manifest. There is no repository-wide format, lint or type check
for Node scripts. The separate [workflow lint job](../../.github/workflows/workflow-lint.yml)
checks workflows and shell scripts.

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

[Full local verification](../../scripts/workflow/README.md#workflow-parity) requires
the locked install and tool tests above. It leaves out the exclusions summary and
complexity report. Neither finding counts nor complexity scores gate a change.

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
| Backend process, Docker, upgrade checks and contract generation | The server, seed, migration state, integrity check, offline photo cleanup, contract generator and Docker scripts run independently. The MCP sandbox starts `sandboxWorker.ts` by a computed path. |
| Frontend HTML and Workbox | The HTML starts `main.tsx` and `theme-init.js`. Workbox imports `sw-frame-navigations.js` at runtime. |
| Vitest, Playwright and config loaders | Test files, setup modules and configs serve as roots. Loaders consume config exports, Vitest global hooks and the virtual PWA stub by convention. |
| Playwright reporters | [`playwright.config.ts`](../../e2e/playwright.config.ts) names `support/journeys.ts` and, for the browser matrix, `support/summary.ts`. Both are E2E entries and Playwright consumes their default export. Their other exports are still checked. Update the list when a reporter is added, renamed or removed. |
| Generated and ambient code | Prisma owns `src/generated/`. API contracts own `src/types/generated.ts`. Ambient `*.d.ts` files can be used without imports. Change their inputs or declarations manually. |
| Backend dependencies | The generated client uses `@prisma/client`. The Prisma adapter loads `better-sqlite3`. Development commands and the source worker invoke `tsx`. |
| Frontend dependencies | CSS imports `tailwindcss`. Vitest loads `jsdom` by name. Testing Library uses `@testing-library/dom` as a peer. Frontend and E2E invoke `prettier` as a CLI. |

On `1fbbbbf`, the initial dependency scan reported eight indirect uses across the
three manifests. The scoped exceptions above removed all eight. One production
clone remained in `CocktailsPage.tsx` and `IngredientsPage.tsx` (21 lines, 98 tokens),
alongside 15 test clones. An empty diff took about four seconds locally. Recheck
false positives on real PRs before considering a required check.

## Test relevance

The optional report also compares test declarations and assertions by file and
call. It flags new focused tests (`.only`, including table tests), disabled cases
(`.skip`, `.skipIf`, `.runIf`, `.todo`, `.fixme`) and discarded async assertions.
The scanner follows tagged `.each` tables and literal Vitest options such as
`{ only: true }` and `{ skip: true }`. Computed options need manual review.
Put a specific `// skip: reason` on the preceding line or pass the reason as the
second argument to Playwright's conditional `test.skip` or `test.fixme`.
Confirm the reason and the condition for restoring the test in review.

The [syntax check](../../scripts/quality/assertions.mjs) recognizes direct calls
such as `expect(p).rejects.toThrow()`, `expect.poll`, `waitFor` and Playwright's
retrying matchers used as statements. Await the assertion or return its promise.
The check does not trace aliases, helpers or promises stored for later use.
A clean report cannot establish that the tests cover every behavior.

### Coverage thresholds

Vitest and [full verification](../../scripts/workflow/verify.mjs) check each
package separately. The global minimums are 90% for lines, 85% for branches
and 60% each for functions and statements. A report at the minimum passes.
For example, 84.99% branch coverage fails even if the other package reaches 100%.

### Coverage exclusions

After installing the quality tools, run `node scripts/quality/exclusions.mjs`.
It compares literal Vitest exclusions with [the shared delta rules](../../scripts/workflow/delta.mjs)
and checks tracked TypeScript files against both sets of patterns. The report
reads the current checkout. Equivalent globs with different spelling can appear
on both sides. Patterns outside `src/` that match no source files are immaterial.
The delta already excludes tests and declarations. The expected Vitest-only
`backend/src/generated/**` excludes Prisma output that Git never sees.

Both checks exclude the seed process entry point `backend/src/scripts/seed.ts`.
It starts the seed, reports success or failure and disconnects the client.
Keep database decisions in `backend/src/bootstrap/seedDefaults.ts`, which both
checks measure along with `defaultUnits.ts` and `ensureAdmin.ts`.

The Backend and Frontend jobs show the [changed-line report](../../.github/scripts/delta-coverage.mjs)
after coverage. It prints each measured file, then excluded files with the matching
glob or reason, even for an entirely excluded diff. A missing source file in the
coverage data counts as uncovered. For example, 10 covered lines and an untested
two-line file give 83.3% overall and a visible 0% row. Only the package total
determines the 80% delta check, both locally and in CI.

### Manual servings mutations

Run at the repository root with Node 26, npm, Git history and tar on macOS or Linux.
Use trusted commits only. The pilot runs their frontend test code.

```sh
node scripts/quality/mutate.mjs b6f210c HEAD
```

With no argument the [pilot](../../scripts/quality/mutate.mjs) checks committed
HEAD. The manual Maintainability workflow runs the comparison above and includes
the JSON in its summary. PRs never launch this pilot. Each revision has a
two-minute time limit, a fresh frontend archive and its own locked install with
lifecycle scripts disabled. Each variant starts from the original module.
The pilot forwards interruption to the active process group and removes its
archive on completion, failure, Ctrl+C or SIGTERM. SIGKILL prevents cleanup.

The JSON lists each commit, the suite, baseline test names, changes, failed
assertions and durations in milliseconds. Revision duration includes installation.
An invalid baseline, missing or ambiguous mutation site, changed test selection
or runner failure stops the comparison. The [reporter](../../scripts/quality/mutation-reporter.mjs)
uses Vitest error types. Each failed test must have at least one error, all of
type `AssertionError`. Unhandled errors and module or nested suite errors make
the result inconclusive, even when an assertion also failed.
A rule rewritten since the audit lists one form per version in the pilot. Each
revision must contain exactly one of them.
A survivor is informational. Review
whether the change is equivalent on valid inputs, exposes a gap in tests for
a known rule, or needs the rule clarified before adding an assertion.

These local runs of D-61 predate C-78.

| Revision | Baseline | `<= 3` → `< 3` | `>= 999` → `=== 999` | Local duration |
| --- | --- | --- | --- | ---: |
| `b6f210c` (audit) | 11 passed | 3 failed | 11 passed | 8.87 s |
| `09f78cb` (develop) | 11 passed | 3 failed | 11 passed | 7.16 s |

The three failures in `frontend/src/utils/servings.test.ts` check the tone at
three servings, the full description and the low-stock flag. A survivor there
would be a test gap. The other comparison changed the result above 999. The suite
of the time checked 998 and 999 and left larger measured quantities unresolved, so
the pilot still classifies this survivor of the older revisions as a rule to clarify.

[C-78](../plan/tasks/C-78-finite-servings.md) settled the rule. The frontend no longer
compares servings to 999: it reads `unlimitedServings`, or the lines of a response from
before that flag, unlimited only when no line has a count. In these revisions the pilot
changes `ingredients.every(` to `ingredients.some(`, which would call a cocktail with one
measured line unlimited. A survivor there would be a test gap.
