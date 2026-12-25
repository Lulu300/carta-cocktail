# Shared-machine cleanup

Other projects and Carta sessions use the same Docker daemon and temporary folder.
Before your final report, remove only what you created for this task.
If ownership or activity is unclear, leave the resource in place and tell the coordinator.

## Isolation

- Record exact temporary paths from `mktemp "${TMPDIR:-/tmp}/carta.XXXXXX"` or `mktemp -d "${TMPDIR:-/tmp}/carta.XXXXXX"`. Use the physical path on systems with symlinked temporary roots.
- Delete your files and fixture copies by exact path only. Never delete by pattern, even `carta.*` or `carta-uploads-*`.
- Keep `node_modules`, `dist` and `coverage` inside the assigned worktree until the coordinator removes it.
- Leave everything outside this repository's worktrees, your own temporary files and your identified Docker resources alone. Never delete, edit, publish or commit the private fixture in `~/carta-fixtures/`.
- Never run any Docker prune, `npm cache clean`, force removal (`-f`) or clear the shared BuildKit cache. Leave all base images, including Node, nginx and Alpine, in place.

## Docker

Use [the launcher](../../scripts/test-stack/README.md) for Smoke and Playwright. It owns the generated projects, ports, credentials and teardown. After a hard stop, follow [its ownership checks](../../scripts/test-stack/README.md#recovery-after-a-hard-stop) before cleanup.

For manual work choose an unused project `carta-<lowercase task ID>` (e.g. `carta-a-02`), images `carta-<lowercase task ID>-<name>` or `carta-review-<PR number>` for review. Keep an inventory of what you build or pull. Pass `-p <project>` on **every** Compose call, including teardown. Exports do not persist across shell calls and a default-project `down -v` would destroy local data.

Finish a manual run with `docker compose -p <project> down -v --remove-orphans --rmi local`. Remove only the remaining images built or pulled for the task, by exact name or ID, excluding batch images below. Check `carta-*` and `ghcr.io/lulu300/carta-cocktail/*`, including images pulled by digest with a `<none>` tag. Leave any untagged image these filters do not show.

## Upgrade bench

A [bench run](../../scripts/upgrade-test/README.md#report-and-cleanup) normally removes its own resources, including after Ctrl+C. After `--keep` or SIGKILL remove only the stopped run's `carta-ut-<run id>` containers, volumes and networks by name. Leave `carta-upgrade-test-sqlite:1` in place. Only the coordinator may use `node scripts/upgrade-test/run.mjs --clean-all`, after confirming that no bench is running.

## Coordinator at batch end

- Remove this batch's finished worktrees and branches, and empty the batch scratchpad.
- Remove the batch's shared `carta-upgrade-test/*:local`, bench pulls from `ghcr.io/lulu300/carta-cocktail/*` and reviewers' `carta-review-*` images by name or ID. Keep anything another session uses.
- Identify abandoned `carta-uploads-*` test directories older than a day in the system temp folder. Verify each is from an interrupted backend test and inactive before removing it by exact path.
- Repeat the inventory below.

## Inventory after each cleanup

```sh
docker ps -a --filter name=carta
docker volume ls --filter name=carta
docker network ls --filter name=carta
docker images -a --digests --filter reference='carta*' --filter reference='carta*/*' --filter reference='ghcr.io/lulu300/carta-cocktail/*'
```
