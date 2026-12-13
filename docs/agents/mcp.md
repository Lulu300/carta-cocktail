# MCP server

`POST /api/mcp` serves the Model Context Protocol over Streamable HTTP with `@modelcontextprotocol/server` (SDK v2):
the 2026-07-28 revision, and the stateless form of the 2025 ones (`initialize`); no sessions, so GET and DELETE answer 405. Each request gets its own `McpServer` (`createCartaMcpServer`, `src/mcp/server.ts`).

- **Tools** are API operations: `src/mcp/catalog.ts` lists them by `operationId`, with a name, a title, a
  description with an example and, when the method does not tell, hints. Nothing else is written there:
  `buildOperationTools()` (`src/mcp/operationTools.ts`) reads each route from the app (`collectApiRoutes()`, as the
  OpenAPI document does). The input schema is the path parameters, query and body of `validate()` side by side, the
  output schema the JSON success response (`{ items }` for a list), both written in full without `$ref`
  (`inputSchema()`, `standaloneOutputSchema()`). It throws for an unknown operation, a DELETE route, a route that is
  not admin, or arguments that collide.
- **A tool call** is an HTTP request to the server itself, at the address that received the MCP request
  (`callOperation()`), with the same `Authorization` and `Accept-Language`, and the client address in
  `X-Forwarded-For`: the route runs its own validation, scope check, rate limit and errors. A tool call counts twice
  against `API_RATE_LIMIT` (under the backend's own address when `TRUST_PROXY` does not trust it). Before building
  the URL, the path parameters are checked with the route's `params` schema, and an empty value, `.` or `..` (which
  the URL would resolve into another route) is refused: 400 in the form of the API's errors. The API request waits
  `OPERATION_TIMEOUT_MS` (30 s) at most, then the tool answers 504 (`errors.mcpToolTimeout`). The SDK does not validate the arguments (`advertisedOnly()`): an error answers the API's
  status, message and `details` as the text of an `isError` result.
- **Scope**: a read-only token does not see the tools whose method writes (calling one answers "tool not found"),
  and the API route would refuse it anyway. Deletions, the backup restore and "log out everywhere" are never tools.
- Tests: `src/mcp/mcp.test.ts` (SDK client: handshake, both revisions, scope, every tool, errors) keeps what a client
  sees in `src/mcp/__snapshots__/tools.json`: after a deliberate change of a schema the tools use, run
  `npx vitest run src/mcp/mcp.test.ts -u` and commit the file. `operationTools.test.ts` covers the refusals.
  `connectMcpClient()` (`src/test/helpers.ts`) connects an SDK client to the app listening on loopback.

## Code Mode

`SiteSettings.codeModeEnabled`, off by default, adds Cloudflare's two Code Mode tools (`src/mcp/codeMode.ts`), with the
names and shapes of `openApiMcpServer()`: `search({ code })` runs the agent's async arrow function with
`codemode.spec()` (the OpenAPI document of what the token may call, `$ref` resolved inline), `execute({ code })` also
with `codemode.request({ method, path, query, body })`. `routes/mcp.ts` reads the setting at each request; only the
session may change it (`PUT /api/settings/code-mode`, in `SESSION_ONLY_ROUTES`).

- **Reach**: `codemode.request()` resolves the method and path against the documented routes, in Express's order, and
  refuses (in the form of the API's errors) any `DELETE`, a session-only route, a route that is not admin, a route that
  takes a file, a write of a read-only token, and a path with `?`, `#` or `\`, whatever the token, the session
  included. The request then goes through `requestOperation()` (`callOperation.ts`), like a tool call: path parameter
  check, same headers, `OPERATION_TIMEOUT_MS`.
- **Sandbox**: QuickJS compiled to WebAssembly (`quickjs-emscripten-core` with the
  `@jitl/quickjs-wasmfile-release-sync` variant), never Node's `vm`, in a **worker thread per run**
  (`runInSandbox()`, `src/mcp/sandbox.ts`). The main thread holds every limit of time and ends the worker with
  `terminate()`, which stops it wherever it is, in a native function of QuickJS that never checks for an interruption
  too (`"a".repeat(2 ** 24).indexOf(…)`): the event loop of the server never waits for the code. CPU time is the time
  the worker is busy, from a message of the main thread to its next `idle`. `SANDBOX_LIMITS`: wall time (10 s), CPU
  (1 s), QuickJS heap (64 MB), WebAssembly memory (96 MB, a `WebAssembly.Memory` with a maximum: some allocations of
  QuickJS escape its own limit), stack (128 KiB, on a worker stack of 4 MB), 50 host calls per run
  (`codemode.spec()` included), 24,000 characters of answer and 5 MB of argument. `MAX_CONCURRENT_RUNS` (2) run at
  once and `MAX_QUEUED_RUNS` (4) wait; the next ones are refused at once (`busy`, 429 `errors.codeModeBusy`), and a
  queued run whose tool call the client cancels leaves the queue without running. A worker starts with an empty
  environment (`SANDBOX_WORKER_OPTIONS`): it never holds `JWT_SECRET` or `ADMIN_PASSWORD`. The
  image runs `dist/mcp/sandboxWorker.js`; from the TypeScript sources (tests, `npm run dev`) the worker loads
  `sandboxWorker.ts` with `--import tsx`.
- **Guest side** (`src/mcp/sandboxGuest.ts`, run by the thin entry `sandboxWorker.ts`, excluded from the coverage):
  the code sees the built-ins and `codemode` only. A prelude, run first, keeps the host's `call` and `done` and the
  built-ins it uses, then evaluates the code, awaits it and hands `done` the JSON of its result (or the description of
  its error) cut at `outputChars`. The host reads strings only, and only short enough ones (`stringOf()`): never a
  promise, a getter or `dump` of the guest's objects. Host calls cross as JSON messages; a value such as
  `codemode.spec()` crosses once per run; past `maxHostCalls`, or once the run is over, nothing crosses any more. The
  JavaScript heap of a worker keeps Node's defaults: a worker past a heap limit can take the process down, so what
  crosses from QuickJS is bounded instead. `GuestRun` is tested in the test process (`sandboxGuest.test.ts`).
- A backup restore turns Code Mode off (`turnCodeModeOff()`, `backupService.ts`), as it deletes the API tokens.
- Tests: `sandbox.test.ts` (hostile code through real workers: loops, a native search, getters and `toJSON` that loop,
  a `then` of the guest, memory measured in the worker, recursion, globals, prototypes, promises that never settle,
  host calls, concurrency; each checks that the event loop kept turning) and `codeMode.test.ts` (through the MCP
  endpoint: the setting, `search`, `execute`, requests outside the reach above, a full sandbox).
