# Backend

Follow the [root workflow](../AGENTS.md). Run package commands in `backend/` with Node 26.

## API changes

- Follow the [route and contract steps](../docs/agents/api.md#routes). Mount Express routers directly in `src/app.ts` and declare each operation with `apiDocs()`.
- Validate params, query and body via zod `validate()` and read `valid(res)`. Preserve the public cocktail 404 for invalid IDs.
- Throw translated errors from `src/errors.ts`. Express 5 forwards rejections to the shared handler.
- Enforce [session and API token scope](../docs/agents/api.md#authentication), including `SESSION_ONLY_ROUTES`. Check [MCP tools and Code Mode](../docs/agents/mcp.md) when changing exposed operations.
- Add strict response schemas and contract tests. Run `npm run contracts:generate` and commit updated frontend types.
- [File Uploads](../docs/agents/backend.md#file-uploads) accept a file exactly at the limit. Test both sides and keep nginx's multipart margin.

## Storage and tests

- Use the shared `prisma` in `src/lib/prisma.ts`. Inside interactive transactions use only `tx` to avoid waiting on yourself.
- Follow [SQLite and Prisma conventions](../docs/agents/backend.md#database) and [migration steps](../README.md#changing-the-schema-development). Commit reviewed SQL with the schema and run `npm run db:check`. No `db push` outside tests.
- Keep system menus non-deletable. Respect bottle flags, exclusions and item positions during sync.
- Use [translation helpers](../docs/agents/backend.md#translations) for stored JSON and NFC names. Keep [availability rules](../docs/agents/backend.md#availability-calculation) shared across admin and public menus.
- Add adjacent integration tests with [shared factories and real SQLite](../docs/agents/backend.md#test-conventions). Restore schema changes in teardown.
- Run `npm run typecheck` and `npm test -- <file>` for focused checks. For dependencies or container changes see [installation and runtime](../docs/agents/backend.md#installation-and-runtime).
