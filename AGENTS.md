# Carta Cocktail

One admin manages stock, recipes and published menus. Guests see the public menu.
Run commands at the repository root with Node 26 unless a package is named. See [operations](docs/operations.md) for installs, backups and recovery.

## Start a task

- Coordinator, fetch `origin/develop`, run `node docs/plan/build.mjs --ready` and check [parallel work](docs/plan/README.md#travailler-en-parallèle) and open PRs.
- Before creating a branch, run `node scripts/workflow/task.mjs ID`. The [task files](docs/plan/tasks/) are authoritative.
- Read the assigned task, its cited sections, the [author steps](docs/plan/README.md#auteur) and only the relevant [backend](backend/AGENTS.md) or [frontend](frontend/AGENTS.md) guide.
- Check **Points d’attention** manually even if selected. Stop and ask the human for any required human action, `mixed` or `human` owner, or product decision.
- While waiting for a human, set `status: blocked`, `owner: mixed` or `human`. Put the question and resumption condition in the Journal.
- Assign one author sub-agent, one dedicated worktree from `origin/develop`, one branch and one PR per task. Never work in another agent's checkout.
- For plan work use `<type>/<ID>-<slug>` (`fix`, `feature`, `chore`, `docs`). Otherwise use `fix/...` or `feature/...`.

## Change and verify

- Respect `touches` plus associated tests. Record essential extensions in `touches` and the Journal. File unrelated findings as separate tasks.
- Write code, comments, Conventional Commits and PRs in English. Use French for plan and review documents. Translate user text and errors via en/fr i18n.
- Search for existing helpers, components and queries first. Reuse shared logic, keep functions small and names explicit, explain why, remove dead code.
- Add or update tests for every feature and fix. Format changed packages with `npm run format` before committing. Keep unrelated files untouched.
- For a plan task, iterate with `node scripts/workflow/verify.mjs ID --targeted`. Use `--dry-run` to preview. Neither proves full validation.
- For that task, run `node scripts/workflow/verify.mjs ID --full --json` on the clean final commit. Keep logs outside the worktree. See [prerequisites and report](scripts/workflow/README.md).
- Both packages must pass lint, formatting, types, build and tests. Each package must cover at least 90% of lines, 85% of branches, 60% of functions, 60% of statements and 80% of changed lines.

## Handoff

- **Author** pushes the branch and opens an English PR (`ID: summary` for plan tasks) to `develop` using the [template](.github/pull_request_template.md) and a release label.
- Finish the task file in the last commit. Report evidence for that SHA in the PR and stop there. Handle requested fixes on the same PR. Never merge or tag.
- **Independent review sub-agent** checks the diff, criteria, correctness, tests, duplication and conventions. Record verdict and reviewed SHA on the PR.
- Every new commit voids approval. Repeat verification and independent review. Multiple agents sharing one GitHub account count as one account.
- **Coordinator** rechecks the base, head, evidence, approval and green CI [before merging](docs/plan/README.md#relecture-et-fusion). Use a merge commit only, then rerun `--ready`.
- Never push directly to `develop` or `main`. Only the human changes protections or bypasses them in an emergency. Agents never use `gh pr merge --admin`.
- Only the human decides on releases and must agree to **each tag**. Follow [release and bench rules](docs/plan/README.md#releases) and [publication steps](README.md#release).

## Shared machine

- Keep dependencies, test databases and build outputs in your worktree. Use distinct ports for [development](README.md#development).
- Use `mktemp "${TMPDIR:-/tmp}/carta.XXXXXX"` (add `-d` for directories). Remove only your own temporary paths by exact name, never by wildcard.
- Run `node scripts/test-stack/run.mjs smoke` or `node scripts/test-stack/run.mjs e2e` with the [isolated launcher](scripts/test-stack/README.md). Never target a running stack. Follow the [Playwright conventions](docs/agents/frontend.md#playwright).
- For manual Compose use `docker compose -p <project>` on every call, including teardown. Use a unique lowercase `carta-<task>` project.
- Never prune, force removal, clear npm or BuildKit caches, delete base images, touch other sessions or modify `~/carta-fixtures/`.
- Follow [resource naming and cleanup](docs/agents/cleanup.md) before using Docker or the [upgrade bench](scripts/upgrade-test/README.md#fixture) and before every final report.
- Only the coordinator cleans shared batch resources and may run the bench's `--clean-all` when no bench is running.
