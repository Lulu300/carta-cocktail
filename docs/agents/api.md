# API development

## Routes

Use the [units router](../../backend/src/routes/units.ts) as a working example.

1. Mount routers in `src/app.ts` with plain `app.use(path, ...middleware, router)` after `rememberMountPaths(app)`. This records paths for OpenAPI and keeps rate limiters visible to CodeQL.
2. Select [authentication](#authentication) and rate limits. Document each route with [OpenAPI](#openapi) middleware before validation.
3. Put request schemas in `src/validation/<resource>.ts`. Reuse `common.ts` primitives. Keep Prisma out. Use `z.object` to drop unrecognized fields. Coerce path and query strings only. Leave JSON bodies uncoerced.
4. Call `validate(schemas)`, read typed values from `valid<typeof schemas>(res)` and return a [documented response](#response-contracts). Invalid input returns 400 with `details[]` entries containing `path`, `code` and `message`. Only `routes/public.ts` reads params directly for slug lookup and the deliberate 404 on an invalid cocktail ID.
5. Throw the classes from `src/errors.ts` with translated keys. Let Express 5 and `middleware/errorHandler.ts` map failures to `{ error, details? }`. Prisma P2025 maps to 404, P2002 to 409, P2003 to 409 on DELETE or 400 otherwise, validation errors to 400. Handle errors locally only for callbacks outside the promise, such as stream errors or multer destinations.
6. Cover success, validation and access in [integration tests](backend.md#test-conventions). For tools, also check the [MCP catalog and snapshot](mcp.md).

## Database errors

When an external SQLite lock prevents an ordinary API write, the server immediately returns HTTP 503 with only a translated `error` (`errors.databaseBusy`). There is no `Retry-After` or automatic resend. The admin can try again manually. Keep all requested changes in one transaction, including menu versions, and discard new photo files on failure. Token usage and password rehash are independent, best-effort writes. A failed usage update does not deny access, and a successful one can precede a refused modification.

The SQLite adapter reports a busy statement as P1008. For raw SQL (P2010) check the nested driver cause. A refused COMMIT can expose the driver error directly. Keep earlier validation, access and conflict errors. Reads retain their own errors even when an exclusive lock blocks them. Restore maintenance shares the OpenAPI 503 component. Backup and health keep their own responses.

Waiting for the [server connection](backend.md#sqlite-locks) is different. Authentication can queue behind a transaction. An interactive transaction that then waits too long to start (2 s) or expires after starting (5 s, 30 s for bottle import) still returns P2028 internally and HTTP 500 to the client. Never retry either write automatically.

## Response contracts

Every JSON response needs a `z.strictObject` schema alongside its request schemas. Use `Timestamp` for ISO dates and `StoredTranslations` for translated values. Check real responses with `expectContract()` in `src/routes/responseContracts.test.ts`. Backup restore and upgrade notice contracts use their route tests because of custom setup.

List frontend types in `src/contracts/frontendTypes.ts` with `z.output` for responses, `z.input` for bodies and the constants for unions. Run `npm run contracts:generate` in `backend/` and commit the updated `frontend/src/types/generated.ts` with the schemas. The frontend keeps its own form validation. `generateFrontendTypes.test.ts` detects stale types.

## OpenAPI

Use `apiDocs(tag)` from `src/openapi/routeDoc.ts`. Give the operation a unique `operationId`, an English summary, success schemas and route-specific errors. For non-JSON responses use `{ description, content, headers }`. For multipart uploads supply `upload` with the [size limit](backend.md#file-uploads). Public routes without `validate()` declare `pathParams`.

`collectApiRoutes()` reads method, path, request, authentication and limits from the app. Middleware contributes its own errors (400, 401, 403, 413, 429). Zod converts exported response schemas to named components and writes request schemas inline with `io: 'input'`. Use the shared `ApiError` schema for errors.

Keep the public `GET /api/openapi.json` separate from the admin's `GET /api/openapi/full.json` so caches never mix them. Mark intentional exclusions such as HTML link previews with `excludedFromApiDocs(reason)`. Check `src/openapi/openapi.test.ts` for valid OpenAPI 3.1 and declaration coverage. For every new route file add a real request checked with `expectDocumentedResponse()` in `documentedResponses.test.ts`.

## Authentication

- Middleware in `auth.ts` extends `Request` as `AuthRequest` with `userId?: number`
- Public routes: `/api/auth/login`, `/api/public/*`, `/api/health` (mounted before the rate limiter, answers status and version only), `/api/openapi.json` and the photos under `/uploads` (no middleware)
- Protected routes: all others (authMiddleware applied in `app.ts`, or in `routes/auth.ts` for `/me` and `/logout-all`)
- JWT token in `Authorization: Bearer <token>` header, HS256, 7-day expiry by default (`JWT_EXPIRES_IN`)
- Tokens are issued by `signToken()` and checked by `verifyToken()` (`middleware/auth.ts`) only. A token carries
  `User.tokenVersion` (`tv`): changing the password or `POST /api/auth/logout-all` increments it, which revokes every
  older token. A token of a deleted user is refused too. Restoring a backup made with v1.11.0 or later raises the
  restored version above both the backup's and the live one (`backupService.ts`), so every session ends, the restoring
  one included. A backup made before v1.11.0 has no column: the restore writes the live version to
  `<database>.session-floor`, and the next start applies it after the migrations (`services/sessionFloor.ts`, C-30)
- API tokens (F-16, `services/apiTokenService.ts`): `Authorization: Bearer carta_<43 base64url characters>`. Only
  the SHA-256 hash is stored (`ApiToken.tokenHash`, unique): the secret has 256 bits, a slow hash would only slow
  every request. `authMiddleware` tells a token from a JWT by its `carta_` prefix; an unknown (revoked) or expired
  token gets 401, a `READ_ONLY` token 403 on any method but `GET` and `HEAD` (`errors.apiTokenReadOnly`).
  `lastUsedAt` is written at most once a minute per token. Revoking a token deletes its row;
  `POST /api/auth/logout-all` deletes them all, and so does a backup restore. An export never carries them (deleted
  from the snapshot with `secure_delete`). `SESSION_ONLY_ROUTES` in `app.ts` lists the routes a token may never call,
  whatever its scope (`refuseApiTokens`, 403 `errors.apiTokenSessionOnly`): `/api/api-tokens`,
  `/api/settings/profile`, `/api/settings/code-mode`, `/api/auth/logout-all`, `/api/availability/evening` and
  `/api/backup`. A new route of that kind goes in that list
- The MCP endpoint (`/api/mcp`) sits behind `protocolAuthMiddleware`: same 401 as `authMiddleware`, but a read-only
  token may POST, since every MCP request is a POST; `req.canWrite` tells the endpoint which tools to list
- `POST /api/auth/login` allows `LOGIN_RATE_LIMIT` failed attempts (default 10) per client IP in 15 minutes, then
  answers 429. Every `/api` route except `/api/health` allows `API_RATE_LIMIT` requests (default 600) per client IP
  in one minute, counted before the body parsers and `authMiddleware`; `/api/backup` also allows 10 authenticated
  requests in 15 minutes, counted after `authMiddleware`. Build a limiter with `createRateLimiter()`
  (`middleware/rateLimit.ts`), never `rateLimit()` directly; tests that send many requests to a strict limiter call
  `resetRateLimits()` in `beforeEach`. Clients that share an address share the counters; an IPv6 client counts
  for its /64 network (`ipv6Subnet: 64` in the factory, C-51). `trust proxy`
  (`TRUST_PROXY`) trusts the proxies on loopback and private networks by default: the
  client IP is the last public address forwarded by nginx and any reverse proxy in front of it. A successful login
  rehashes a password hash made at another cost (`needsRehash`)
- One password rule (`src/bootstrap/password.ts`): `hashPassword()` (bcrypt cost 12) and `MIN_PASSWORD_LENGTH` (12),
  used by `ensureAdmin` and `PUT /api/settings/profile`. Never call `bcrypt.hash` elsewhere
- CORS is closed by default (same-origin app); `CORS_ORIGIN` allows one origin
