import http from 'http';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { type Client, type ClientOptions, SdkHttpError } from '@modelcontextprotocol/client';
import { appVersion } from '../config';
import i18next from '../i18n';
import { resetRateLimits } from '../middleware/rateLimit';
import {
  setupTestDatabase,
  teardownTestDatabase,
  cleanDatabase,
  seedRequiredData,
  request,
  authHeader,
  getAuthToken,
  seedApiToken,
  seedBottle,
  seedCategory,
  seedUnit,
  seedIngredient,
  seedFullCocktail,
  seedMenu,
  addBottleToMenu,
  findSystemMenu,
  listenOnLoopback,
  type ListeningServer,
  prisma,
  connectMcpClient,
} from '../test/helpers';
import { TOOL_CATALOG } from './catalog';
import { type Caller, callOperation } from './callOperation';
import { type OperationTool, operationToolsOf } from './operationTools';
import app from '../app';

let server: ListeningServer;
let endpoint: URL;
const clients: Client[] = [];

beforeAll(async () => {
  await setupTestDatabase();
  server = await listenOnLoopback();
  endpoint = new URL(`http://127.0.0.1:${server.port}/api/mcp`);
});
afterAll(async () => {
  server.close();
  await teardownTestDatabase();
});
beforeEach(async () => {
  await cleanDatabase();
  await seedRequiredData();
  await resetRateLimits();
});
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

type Headers = Record<string, string>;

/** An MCP client of the endpoint, connected with these headers (the 2025 handshake by default). */
function connect(headers: Headers, options: ClientOptions = {}): Promise<Client> {
  return connectMcpClient(endpoint, headers, clients, options);
}

async function readOnlyHeader(): Promise<Headers> {
  return (await seedApiToken({ scope: 'READ_ONLY' })).header;
}

async function readWriteHeader(): Promise<Headers> {
  return (await seedApiToken({ scope: 'READ_WRITE' })).header;
}

async function toolNames(client: Client): Promise<string[]> {
  return (await client.listTools()).tools.map((tool) => tool.name);
}

// The tools whose route is a GET, in the order of the catalog: a read-only token sees these only
const READ_TOOLS = [
  'list_cocktails',
  'get_cocktail',
  'list_cocktail_availability',
  'get_cocktail_availability',
  'list_shortages',
  'list_bottles',
  'get_bottle',
  'list_categories',
  'list_ingredients',
  'list_units',
  'list_menus',
  'get_menu',
];
const ALL_TOOLS = TOOL_CATALOG.map((tool) => tool.name);

function toolNamed(name: string): OperationTool {
  const tool = operationToolsOf(app).find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`No tool ${name}`);
  return tool;
}

/** A caller of callOperation() outside an MCP request, in English. */
function callerWith(authorization: string, origin = endpoint.origin): Caller {
  const t = i18next.getFixedT('en');
  return {
    origin,
    authorization,
    clientIp: '127.0.0.1',
    translate: (key) => t(key),
  };
}

/** The error a tool answered: the JSON of its text content. */
function errorOf(result: { isError?: boolean; content?: unknown }): unknown {
  expect(result.isError).toBe(true);
  const [content] = result.content as { text: string }[];
  return JSON.parse(content!.text);
}

/** Walks a JSON value and lists every `$ref`. */
function refsIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(refsIn);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, entry]) =>
    key === '$ref' ? [String(entry)] : refsIn(entry),
  );
}

describe('protocol', () => {
  it('should answer the 2025 handshake with the server, its version and its tools', async () => {
    const client = await connect(await readOnlyHeader());

    expect(client.getProtocolEra()).toBe('legacy');
    expect(client.getServerVersion()).toMatchObject({
      name: 'carta-cocktail',
      version: appVersion(),
    });
    expect(client.getServerCapabilities()?.tools).toBeDefined();
    expect(client.getInstructions()).toContain('Carta Cocktail');
  });

  it('should serve the 2026-07-28 revision too', async () => {
    const client = await connect(await readOnlyHeader(), {
      versionNegotiation: { mode: { pin: '2026-07-28' } },
    });

    expect(client.getProtocolEra()).toBe('modern');
    expect(await toolNames(client)).toEqual(READ_TOOLS);
    const result = await client.callTool({ name: 'list_units', arguments: {} });
    expect(result.isError).toBeFalsy();
  });

  it('should answer 405 to GET and DELETE: there are no sessions', async () => {
    const { header } = await seedApiToken({ scope: 'READ_ONLY' });

    expect((await request.get('/api/mcp').set(header)).status).toBe(405);
    expect((await request.delete('/api/mcp').set(header)).status).toBe(405);
  });
});

describe('tokens and scope', () => {
  it('should refuse a request without a token with the API error', async () => {
    const res = await request.post('/api/mcp').send({ jsonrpc: '2.0', id: 1, method: 'ping' });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized' });
  });

  it('should refuse a revoked token', async () => {
    const { id, header } = await seedApiToken({ scope: 'READ_ONLY' });
    await request.delete(`/api/api-tokens/${id}`).set(authHeader()).expect(200);

    const refused = await connect(header).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(SdkHttpError);
    expect((refused as SdkHttpError).status).toBe(401);
  });

  it('should refuse an expired token', async () => {
    const { header } = await seedApiToken({
      scope: 'READ_WRITE',
      expiresInDays: 30,
      createdAt: new Date(Date.now() - 31 * 24 * 60 * 60_000),
    });

    const refused = await connect(header).catch((error: unknown) => error);
    expect((refused as SdkHttpError).status).toBe(401);
  });

  it('should list only the tools that read to a read-only token', async () => {
    const client = await connect(await readOnlyHeader());

    expect(await toolNames(client)).toEqual(READ_TOOLS);
    expect(READ_TOOLS).toContain('list_cocktails');
    expect(READ_TOOLS).not.toContain('update_bottle');
  });

  it('should refuse a tool that writes to a read-only token, and change nothing', async () => {
    const bottle = await seedBottle({ remainingPercent: 100 });
    const client = await connect(await readOnlyHeader());

    await expect(
      client.callTool({ name: 'update_bottle', arguments: { id: bottle.id, remainingPercent: 0 } }),
    ).rejects.toThrow(/update_bottle not found/);
    expect(
      (await prisma.bottle.findUniqueOrThrow({ where: { id: bottle.id } })).remainingPercent,
    ).toBe(100);
  });

  it('should leave the scope to the API too: its route refuses the write of a read-only token', async () => {
    const bottle = await seedBottle({ remainingPercent: 100 });
    const { header } = await seedApiToken({ scope: 'READ_ONLY' });
    const response = await callOperation(
      callerWith(header.Authorization!),
      toolNamed('update_bottle'),
      { id: bottle.id, remainingPercent: 0 },
    );

    expect(response).toEqual({
      status: 403,
      body: {
        error: 'This API token is read-only: create a read and write token to change data',
      },
    });
  });

  it('should list every tool to a read and write token, and to the session of the admin', async () => {
    expect(await toolNames(await connect(await readWriteHeader()))).toEqual(ALL_TOOLS);
    expect(await toolNames(await connect({ Authorization: `Bearer ${getAuthToken()}` }))).toEqual(
      ALL_TOOLS,
    );
  });
});

describe('tool schemas', () => {
  it('should give every tool an object input and output schema without references', async () => {
    const { tools } = await (await connect(await readWriteHeader())).listTools();

    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.outputSchema?.type).toBe('object');
      expect(refsIn(tool)).toEqual([]);
      expect(tool.description).toContain('Example:');
    }
  });

  it('should keep the tools a client sees: a change of an API schema shows here', async () => {
    // Update with `npx vitest run src/mcp/mcp.test.ts -u` after a deliberate change of the API
    const { tools } = await (await connect(await readWriteHeader())).listTools();

    await expect(`${JSON.stringify(tools, null, 2)}\n`).toMatchFileSnapshot(
      './__snapshots__/tools.json',
    );
  });
});

describe('tool calls', () => {
  // Each test of this block records the tools it calls: the last one checks none was forgotten
  const called = new Set<string>();
  let client: Client;

  beforeEach(async () => {
    client = await connect(await readWriteHeader());
  });

  /** Calls a tool that must succeed, and returns its structured result. */
  async function call(name: string, args: Record<string, unknown> = {}) {
    called.add(name);
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
    const structured = result.structuredContent as Record<string, unknown>;
    expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(structured) }]);
    return structured;
  }

  it('should read cocktails and what the stock allows', async () => {
    const cocktail = await seedFullCocktail({ name: 'Daiquiri' });

    expect(await call('list_cocktails')).toMatchObject({ items: [{ id: cocktail.id }] });
    expect(await call('get_cocktail', { id: cocktail.id })).toMatchObject({ name: 'Daiquiri' });
    expect(await call('list_cocktail_availability')).toMatchObject({
      [cocktail.id]: { cocktailId: cocktail.id, isAvailable: true },
    });
    expect(await call('get_cocktail_availability', { id: cocktail.id })).toMatchObject({
      cocktailId: cocktail.id,
      maxServings: expect.any(Number),
    });
  });

  it('should read the stock and the shortages', async () => {
    const rum = await seedCategory({ name: 'Rum', type: 'SPIRIT', desiredStock: 2 });
    const syrup = await seedCategory({ name: 'Syrup', type: 'SYRUP' });
    const bottle = await seedBottle({ name: 'Havana', categoryId: rum.id, remainingPercent: 40 });
    await seedBottle({ name: 'Orgeat', categoryId: syrup.id });
    await seedIngredient({ name: 'Lime' });

    expect(await call('list_bottles', { type: 'SPIRIT' })).toMatchObject({
      items: [{ id: bottle.id, name: 'Havana' }],
    });
    expect(await call('list_bottles', { categoryId: syrup.id })).toMatchObject({
      items: [{ name: 'Orgeat' }],
    });
    expect(await call('get_bottle', { id: bottle.id })).toMatchObject({ remainingPercent: 40 });
    expect(await call('list_shortages')).toMatchObject({
      items: [{ category: { id: rum.id }, totalPercent: 40, requiredPercent: 130 }],
    });
    expect((await call('list_categories')).items).toHaveLength(2);
    expect(await call('list_ingredients')).toMatchObject({ items: [{ name: 'Lime' }] });
    expect((await call('list_units')).items).toEqual(expect.any(Array));
  });

  it('should adjust the stock of a bottle', async () => {
    const bottle = await seedBottle({ remainingPercent: 100 });

    expect(await call('update_bottle', { id: bottle.id, remainingPercent: 35 })).toMatchObject({
      id: bottle.id,
      remainingPercent: 35,
    });
    expect(
      (await prisma.bottle.findUniqueOrThrow({ where: { id: bottle.id } })).remainingPercent,
    ).toBe(35);
  });

  it('should create and update a cocktail', async () => {
    const unit = await seedUnit();
    const category = await seedCategory({ name: 'Rum' });

    const created = await call('create_cocktail', {
      name: 'Daiquiri',
      tags: ['classic'],
      ingredients: [
        { sourceType: 'CATEGORY', categoryId: category.id, quantity: 6, unitId: unit.id },
      ],
      instructions: ['Shake with ice'],
    });
    expect(created).toMatchObject({ name: 'Daiquiri', tags: 'classic' });

    const updated = await call('update_cocktail', { id: created.id, isAvailable: false });
    expect(updated).toMatchObject({ id: created.id, isAvailable: false, ingredients: [{}] });
  });

  it('should compose and publish a menu', async () => {
    const cocktail = await seedFullCocktail();
    const menu = await seedMenu({ isPublic: false });

    expect(await call('list_menus')).toMatchObject({
      items: expect.arrayContaining([expect.objectContaining({ id: menu.id })]),
    });
    const { compositionVersion } = await call('get_menu', { id: menu.id });
    await call('update_menu', {
      id: menu.id,
      isPublic: true,
      compositionVersion,
      cocktails: [{ cocktailId: cocktail.id }],
    });
    expect(await call('get_menu', { id: menu.id })).toMatchObject({
      isPublic: true,
      cocktails: [{ cocktailId: cocktail.id }],
    });
  });

  it('should remove bottles from a system menu and put them back', async () => {
    const aperitifs = await findSystemMenu('aperitifs');
    const bottle = await seedBottle({ isApero: true });
    await addBottleToMenu(aperitifs.id, bottle.id);

    await call('exclude_menu_bottles', { menuId: aperitifs.id, bottleIds: [bottle.id] });
    expect(await prisma.menuBottle.count({ where: { menuId: aperitifs.id } })).toBe(0);

    await call('restore_menu_bottles', { menuId: aperitifs.id, bottleIds: [bottle.id] });
    expect(await prisma.menuBottle.count({ where: { menuId: aperitifs.id } })).toBe(1);
  });

  it('should preview a cocktail import without writing anything', async () => {
    const preview = await call('preview_cocktail_import', {
      version: 1,
      cocktail: {
        name: 'Negroni',
        ingredients: [
          { sourceType: 'CATEGORY', sourceName: 'Gin', quantity: 3, unit: { abbreviation: 'cl' } },
        ],
      },
    });

    expect(preview).toMatchObject({ cocktail: { name: 'Negroni', alreadyExists: false } });
    expect(await prisma.cocktail.count()).toBe(0);
  });

  it('should have called every tool of the catalog', () => {
    expect([...called].sort()).toEqual([...ALL_TOOLS].sort());
  });
});

describe('tool errors', () => {
  it('should answer the status and the message of the API', async () => {
    const client = await connect(await readOnlyHeader());

    const result = await client.callTool({ name: 'get_cocktail', arguments: { id: 999 } });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      { type: 'text', text: JSON.stringify({ status: 404, error: 'Resource not found' }) },
    ]);
  });

  it('should refuse a list without the version of the menu, or with an outdated one', async () => {
    const cocktail = await seedFullCocktail();
    const menu = await seedMenu();
    const client = await connect(await readWriteHeader());
    const read = await client.callTool({ name: 'get_menu', arguments: { id: menu.id } });
    const { compositionVersion } = read.structuredContent as { compositionVersion: string };
    const update = (args: Record<string, unknown>) =>
      client.callTool({ name: 'update_menu', arguments: { id: menu.id, ...args } });
    const cocktails = [{ cocktailId: cocktail.id }];

    expect(errorOf(await update({ cocktails }))).toMatchObject({
      status: 400,
      details: { reason: 'compositionVersionMissing' },
    });
    expect((await update({ cocktails, compositionVersion })).isError).toBeFalsy();
    expect(errorOf(await update({ cocktails: [], compositionVersion }))).toMatchObject({
      status: 409,
      error: expect.stringContaining('Read it again'),
      details: { reason: 'compositionVersionStale' },
    });
    expect(await prisma.menuCocktail.count({ where: { menuId: menu.id } })).toBe(1);
  });

  it('should refuse the lines of a recipe without its version, or with an outdated one', async () => {
    const { id } = await seedFullCocktail({ instructions: ['Shake'] });
    const client = await connect(await readWriteHeader());
    const read = await client.callTool({ name: 'get_cocktail', arguments: { id } });
    const { recipeVersion } = read.structuredContent as { recipeVersion: string };
    const update = (args: Record<string, unknown>) =>
      client.callTool({ name: 'update_cocktail', arguments: { id, ...args } });
    const steps = async () =>
      (await prisma.cocktailInstruction.findMany({ where: { cocktailId: id } })).map(
        ({ text }) => text,
      );

    expect(errorOf(await update({ instructions: ['Stir'] }))).toMatchObject({
      status: 400,
      details: { reason: 'recipeVersionMissing' },
    });
    expect(await steps()).toEqual(['Shake']);
    expect((await update({ instructions: ['Stir'], recipeVersion })).isError).toBeFalsy();
    expect(errorOf(await update({ instructions: [], recipeVersion }))).toMatchObject({
      status: 409,
      error: expect.stringContaining('Read it again'),
      details: { reason: 'recipeVersionStale' },
    });
    expect(await steps()).toEqual(['Stir']);
  });

  it.each(['API', 'MCP'])(
    'should keep the recipe the %s saved first and refuse the other one',
    async (first) => {
      const { id } = await seedFullCocktail();
      const headers = await readWriteHeader();
      const client = await connect(headers);
      const read = await client.callTool({ name: 'get_cocktail', arguments: { id } });
      const { recipeVersion } = read.structuredContent as { recipeVersion: string };
      const writers = {
        API: async () =>
          (
            await request
              .put(`/api/cocktails/${id}`)
              .set(headers as Record<string, string>)
              .send({ instructions: ['API'], recipeVersion })
          ).status,
        MCP: async () => {
          const answer = await client.callTool({
            name: 'update_cocktail',
            arguments: { id, instructions: ['MCP'], recipeVersion },
          });
          return answer.isError ? (errorOf(answer) as { status: number }).status : 200;
        },
      };
      const order = first === 'API' ? (['API', 'MCP'] as const) : (['MCP', 'API'] as const);

      const statuses = [await writers[order[0]](), await writers[order[1]]()];

      expect(statuses).toEqual([200, 409]);
      expect(
        await prisma.cocktailInstruction.findMany({ where: { cocktailId: id } }),
      ).toMatchObject([{ text: first }]);
    },
  );

  it('should not give an outdated agent a version when it publishes the menu', async () => {
    const cocktail = await seedFullCocktail();
    const menu = await seedMenu();
    const client = await connect(await readWriteHeader());
    const update = (args: Record<string, unknown>) =>
      client.callTool({ name: 'update_menu', arguments: { id: menu.id, ...args } });
    const read = await client.callTool({ name: 'get_menu', arguments: { id: menu.id } });
    const { compositionVersion } = read.structuredContent as { compositionVersion: string };
    const cocktails = [{ cocktailId: cocktail.id }];
    const replaced = await update({ cocktails, compositionVersion });

    const published = await update({ isPublic: true });
    const sentAgain = await update({ cocktails: [], compositionVersion });

    const { composition } = replaced.structuredContent as { composition: { version: string } };
    expect(composition.version).toBeTruthy();
    expect(published.isError).toBeFalsy();
    expect(JSON.stringify(published)).not.toContain(composition.version);
    expect(errorOf(sentAgain)).toMatchObject({
      status: 409,
      details: { reason: 'compositionVersionStale' },
    });
    expect(await prisma.menuCocktail.count({ where: { menuId: menu.id } })).toBe(1);
  });

  it('should answer the validation details of the API, in the language of the request', async () => {
    const bottle = await seedBottle();
    const client = await connect({ ...(await readWriteHeader()), 'Accept-Language': 'fr' });

    const result = await client.callTool({
      name: 'update_bottle',
      arguments: { id: bottle.id, remainingPercent: 150 },
    });

    expect(errorOf(result)).toMatchObject({
      status: 400,
      error: 'Erreur de validation',
      details: [{ path: 'body.remainingPercent', code: 'too_big' }],
    });
  });

  it.each(['.', '..', '', 'abc', '1/..', '-1'])(
    'should refuse the path parameter %j before it reaches the URL, as the API would',
    async (id) => {
      await seedFullCocktail();
      const client = await connect(await readOnlyHeader());

      const result = await client.callTool({ name: 'get_cocktail', arguments: { id } });

      // `.` and `..` would otherwise call GET /api/cocktails/ or GET /api/ and answer a list
      expect(errorOf(result)).toMatchObject({
        status: 400,
        error: 'Validation error',
        details: [{ path: 'params.id' }],
      });
    },
  );

  it('should refuse a missing path parameter, in the language of the request', async () => {
    const client = await connect({ ...(await readOnlyHeader()), 'Accept-Language': 'fr' });

    const result = await client.callTool({ name: 'get_cocktail', arguments: {} });

    expect(errorOf(result)).toMatchObject({
      status: 400,
      error: 'Erreur de validation',
      details: [{ path: 'params.id' }],
    });
  });

  it('should refuse a dot segment even where the schema of the route would take it', async () => {
    // A string parameter: only the segment check stands between ".." and another route
    const tool = { ...toolNamed('get_cocktail'), paramsSchema: undefined };

    const response = await callOperation(callerWith(`Bearer ${getAuthToken()}`), tool, {
      id: '..',
    });

    expect(response).toEqual({
      status: 400,
      body: {
        error: 'Validation error',
        details: [{ path: 'params.id', code: 'custom', message: 'Must not be empty, "." or ".."' }],
      },
    });
  });

  describe('an API that does not answer', () => {
    let silent: ListeningServer;

    beforeAll(async () => {
      // Accepts the connection and never answers
      silent = await listenOnLoopback(http.createServer(() => undefined));
    });
    afterAll(() => silent.close());

    it('should answer 504 once the timeout of the tool is over', async () => {
      const caller = callerWith(`Bearer ${getAuthToken()}`, `http://127.0.0.1:${silent.port}`);

      const response = await callOperation(caller, toolNamed('list_units'), {}, undefined, 50);

      expect(response).toEqual({
        status: 504,
        body: { error: 'The API took too long to answer the tool: try again' },
      });
    });

    it('should let the cancellation of the tool call by the client through', async () => {
      const caller = callerWith(`Bearer ${getAuthToken()}`, `http://127.0.0.1:${silent.port}`);
      const cancelled = new AbortController();
      const call = callOperation(caller, toolNamed('list_units'), {}, cancelled.signal);
      cancelled.abort();

      await expect(call).rejects.toThrow(/abort/i);
    });
  });
});

describe('requests to the server itself', () => {
  it('should ignore the host a client claims: the API request goes to the local address', async () => {
    // Forged headers would send an API request built from them, token included, elsewhere (SSRF)
    await seedUnit({ name: 'Centiliter' });
    const { header } = await seedApiToken({ scope: 'READ_ONLY' });

    const res = await request
      .post('/api/mcp')
      .set(header)
      .set('Host', 'attacker.example')
      .set('X-Forwarded-Host', 'attacker.example')
      .set('X-Forwarded-Proto', 'https')
      .set('Accept', 'application/json, text/event-stream')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'list_units', arguments: {} },
      });

    expect(res.status).toBe(200);
    expect(res.text).not.toContain('isError');
    expect(res.text).toContain('Centiliter');
  });
});
