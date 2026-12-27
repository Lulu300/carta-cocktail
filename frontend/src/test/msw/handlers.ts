import { http, HttpResponse, type DefaultBodyType, type PathParams, type StrictRequest } from 'msw';
import type { CocktailExportFormat } from '../../types';
import { readJsonObject } from './responses';
import {
  buildAvailability,
  buildBottle,
  buildCategory,
  buildCategoryListItem,
  buildCategoryTypeListItem,
  buildCocktail,
  buildCocktailDetail,
  buildIngredient,
  buildIngredientListItem,
  buildMenu,
  buildMenuBottle,
  buildMenuSection,
  buildPublicCocktail,
  buildPublicMenu,
  buildMenuOverview,
  buildMenuSummary,
  buildSiteSettings,
  buildAdminSiteSettings,
  buildUnit,
  buildUnitListItem,
} from '../factories';

/**
 * Default answers of the backend, one handler per endpoint of `services/api.ts`.
 * A test changes an answer with `server.use(...)` or the helpers of `./utils`;
 * `server.resetHandlers()` restores these defaults after each test.
 *
 * Default data is built with fixed ids (or names): a request never uses up a
 * number of the factory sequences, so the ids a test builds do not depend on
 * when the page loaded.
 *
 * Paths are relative: MSW resolves them on the jsdom origin, like `fetch('/api/…')`.
 */

export const ADMIN_USER = { id: 1, email: 'admin@carta.local' };

/** A small OpenAPI document, in the shape of the backend's: one admin route. */
export const OPENAPI_DOCUMENT = {
  openapi: '3.1.1',
  info: { title: 'Carta Cocktail API', version: 'test' },
  paths: {
    '/api/units': {
      get: {
        operationId: 'listUnits',
        summary: 'List the units',
        tags: ['Units'],
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'OK' } },
      },
    },
  },
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
  },
};

function exportedRecipe(name: string): CocktailExportFormat {
  return {
    version: 1,
    exportedAt: '2026-01-15T10:00:00.000Z',
    cocktail: { name, description: null, notes: null, tags: [], ingredients: [], instructions: [] },
  };
}

/** The export of the default cocktail `id`: its file name and its content. */
function exportedCocktailFile(id: number): { filename: string; data: CocktailExportFormat } {
  return { filename: `cocktail-${id}.json`, data: exportedRecipe(buildCocktail({ id }).name) };
}

/** The single export of the default cocktail `id`, named in Content-Disposition as the backend does. */
function exportAttachment(id: number): Response {
  const { filename, data } = exportedCocktailFile(id);
  return HttpResponse.json(data, {
    headers: { 'Content-Disposition': `attachment; filename="${filename}"` },
  });
}

const FIRST_CREATED_ID = 1000;
let createdId = FIRST_CREATED_ID;

/** Restarts the ids given to created objects: run after each test, like `resetFactories`. */
export function resetCreatedIds(): void {
  createdId = FIRST_CREATED_ID;
}

/** POST on a collection: the server answers with what it received plus a new id. */
async function echoCreated({ request }: { request: StrictRequest<DefaultBodyType> }) {
  createdId += 1;
  return HttpResponse.json({ ...(await readJsonObject(request)), id: createdId }, { status: 201 });
}

/** PUT on `/:id`: the server answers with what it received, under that id. */
async function echoUpdated({
  request,
  params,
}: {
  request: StrictRequest<DefaultBodyType>;
  params: PathParams;
}) {
  return HttpResponse.json({ ...(await readJsonObject(request)), id: Number(params.id) });
}

const deleted = () => HttpResponse.json({ message: 'Deleted' });
/** What a deletion changes when nothing uses the item and no menu lists it. */
const NO_IMPACT = { cocktails: [], bottles: [], menus: [] };
/** DELETE of an item recipes or menus can use (C-07, E-72): nothing used it, so nothing else changed. */
const deletedUnused = () =>
  HttpResponse.json({ message: 'Deleted', deleted: true, impact: NO_IMPACT });
const noImpact = () => HttpResponse.json(NO_IMPACT);

/** A saved change of a menu built by `buildMenu`: the server says which version it replaced. */
const COMPOSED = {
  message: 'OK',
  composition: { previousVersion: 'version-1', version: 'version-2' },
};
const composed = () => HttpResponse.json(COMPOSED);

const authHandlers = [
  http.post('/api/auth/login', () => HttpResponse.json({ token: 'test-token', user: ADMIN_USER })),
  http.get('/api/auth/me', () => HttpResponse.json(ADMIN_USER)),
];

const categoryTypeHandlers = [
  http.get('/api/category-types', () =>
    HttpResponse.json([
      buildCategoryTypeListItem({ name: 'SPIRIT', color: 'blue' }),
      buildCategoryTypeListItem({ name: 'SYRUP', color: 'purple' }),
    ]),
  ),
  http.post('/api/category-types', async ({ request }) =>
    HttpResponse.json(await readJsonObject(request), { status: 201 }),
  ),
  http.put('/api/category-types/:name', async ({ request, params }) =>
    HttpResponse.json({ ...(await readJsonObject(request)), name: params.name }),
  ),
  http.delete('/api/category-types/:name', deleted),
  // The empty name of old data goes in the query (`?name=`), see categoryTypeUrl in services/api.ts.
  http.put('/api/category-types', async ({ request }) =>
    HttpResponse.json({
      ...(await readJsonObject(request)),
      name: new URL(request.url).searchParams.get('name'),
    }),
  ),
  http.delete('/api/category-types', deleted),
];

const categoryHandlers = [
  http.get('/api/categories', () =>
    HttpResponse.json([buildCategoryListItem({ id: 1 }), buildCategoryListItem({ id: 2 })]),
  ),
  http.get('/api/categories/:id', ({ params }) =>
    HttpResponse.json(buildCategory({ id: Number(params.id) })),
  ),
  http.post('/api/categories', echoCreated),
  http.put('/api/categories/:id', echoUpdated),
  http.delete('/api/categories/:id', deletedUnused),
];

const bottleHandlers = [
  http.get('/api/bottles', () =>
    HttpResponse.json([buildBottle({ id: 1 }), buildBottle({ id: 2 })]),
  ),
  http.post('/api/bottles/export', () =>
    HttpResponse.text('name,category\n', {
      headers: { 'Content-Disposition': 'attachment; filename="bottles.csv"' },
    }),
  ),
  http.get('/api/bottles/:id/deletion-impact', noImpact),
  http.get('/api/bottles/:id', ({ params }) =>
    HttpResponse.json(buildBottle({ id: Number(params.id) })),
  ),
  http.post('/api/bottles', echoCreated),
  http.put('/api/bottles/:id', echoUpdated),
  http.delete('/api/bottles/:id', deletedUnused),
];

const ingredientHandlers = [
  http.get('/api/ingredients', () =>
    HttpResponse.json([buildIngredientListItem({ id: 1 }), buildIngredientListItem({ id: 2 })]),
  ),
  http.get('/api/ingredients/availability-impact', () =>
    HttpResponse.json({ ingredientIds: [], cocktails: [] }),
  ),
  http.get('/api/ingredients/:id', ({ params }) =>
    HttpResponse.json(buildIngredient({ id: Number(params.id) })),
  ),
  http.post('/api/ingredients/bulk-availability', () =>
    HttpResponse.json({ message: 'OK', updated: 0, ids: [] }),
  ),
  http.post('/api/ingredients', echoCreated),
  http.put('/api/ingredients/:id', echoUpdated),
  http.delete('/api/ingredients/:id', deletedUnused),
];

const unitHandlers = [
  http.get('/api/units', () =>
    HttpResponse.json([buildUnitListItem({ id: 1 }), buildUnitListItem({ id: 2 })]),
  ),
  http.get('/api/units/:id', ({ params }) =>
    HttpResponse.json(buildUnit({ id: Number(params.id) })),
  ),
  http.post('/api/units', echoCreated),
  http.put('/api/units/:id', echoUpdated),
  http.delete('/api/units/:id', deleted),
];

const cocktailHandlers = [
  http.get('/api/cocktails', () =>
    HttpResponse.json([buildCocktail({ id: 1 }), buildCocktail({ id: 2 })]),
  ),
  http.get('/api/cocktails/:id', ({ params }) =>
    HttpResponse.json(buildCocktailDetail({ id: Number(params.id) })),
  ),
  http.get('/api/cocktails/:id/export', ({ params }) => exportAttachment(Number(params.id))),
  http.get('/api/cocktails/:id/deletion-impact', noImpact),
  http.post('/api/cocktails/export', async ({ request }) => {
    const { ids } = await readJsonObject(request);
    return HttpResponse.json(
      Array.isArray(ids) ? ids.map((id) => exportedCocktailFile(Number(id))) : [],
    );
  }),
  http.post('/api/cocktails', echoCreated),
  http.put('/api/cocktails/:id', echoUpdated),
  http.delete('/api/cocktails/:id', deletedUnused),
  http.post('/api/cocktails/:id/image', ({ params }) =>
    HttpResponse.json(
      buildCocktail({
        id: Number(params.id),
        imagePath: `/uploads/cocktail-${String(params.id)}.jpg`,
      }),
    ),
  ),
];

const menuHandlers = [
  http.get('/api/menus', () =>
    HttpResponse.json([buildMenuOverview({ id: 1 }), buildMenuOverview({ id: 2 })]),
  ),
  http.get('/api/menus/:id', ({ params }) =>
    HttpResponse.json(buildMenu({ id: Number(params.id) })),
  ),
  http.post('/api/menus', echoCreated),
  http.put('/api/menus/:id', echoUpdated),
  http.delete('/api/menus/:id', deleted),
];

const menuBottleHandlers = [
  http.get('/api/menu-bottles/menu/:menuId', ({ params }) =>
    HttpResponse.json([buildMenuBottle({ id: 1, menuId: Number(params.menuId) })]),
  ),
  http.get('/api/menu-bottles/menu/:menuId/exclusions', () => HttpResponse.json([])),
  http.post('/api/menu-bottles/menu/:menuId/exclusions', composed),
  http.post('/api/menu-bottles/menu/:menuId/exclusions/restore', composed),
  http.delete('/api/menu-bottles/menu/:menuId/exclusions/:bottleId', composed),
  http.post('/api/menu-bottles/menu/:menuId/sync', () =>
    HttpResponse.json({ ...COMPOSED, added: 0, removed: 0 }),
  ),
  http.post('/api/menu-bottles/menu/:menuId/reorder', composed),
  http.put('/api/menu-bottles/menu/:menuId/entries', composed),
  http.post('/api/menu-bottles/menu/:menuId/entries', composed),
  http.post('/api/menu-bottles/menu/:menuId/entries/remove', composed),
  http.post('/api/menu-bottles', echoCreated),
  http.put('/api/menu-bottles/:id', echoUpdated),
  http.delete('/api/menu-bottles/:id', composed),
];

const menuSectionHandlers = [
  http.get('/api/menu-sections/menu/:menuId/sections', ({ params }) =>
    HttpResponse.json([buildMenuSection({ id: 1, menuId: Number(params.menuId) })]),
  ),
  http.post('/api/menu-sections/menu/:menuId/sections/reorder', composed),
  http.post('/api/menu-sections/menu/:menuId/sections', echoCreated),
  http.put('/api/menu-sections/sections/:id', echoUpdated),
  http.delete('/api/menu-sections/sections/:id', composed),
];

const publicHandlers = [
  http.get('/api/public/menus', () => HttpResponse.json([buildMenuSummary({ id: 1 })])),
  http.get('/api/public/menus/:slug', ({ params }) =>
    HttpResponse.json(buildPublicMenu({ id: 1, slug: String(params.slug) })),
  ),
  http.get('/api/public/cocktails/:id', ({ params }) =>
    HttpResponse.json(buildPublicCocktail({ id: Number(params.id) })),
  ),
  http.get('/api/public/cocktails/:id/export', ({ params }) => exportAttachment(Number(params.id))),
  http.get('/api/public/settings', () => HttpResponse.json(buildSiteSettings())),
  http.get('/api/public/units', () =>
    HttpResponse.json([buildUnit({ id: 1 }), buildUnit({ id: 2 })]),
  ),
];

const stockHandlers = [
  // No shortage by default: a test that needs one says so.
  http.get('/api/shortages', () => HttpResponse.json([])),
  http.get('/api/availability/cocktails', () =>
    HttpResponse.json({
      1: buildAvailability({ cocktailId: 1 }),
      2: buildAvailability({ cocktailId: 2 }),
    }),
  ),
  http.get('/api/availability/cocktails/:id', ({ params }) =>
    HttpResponse.json(buildAvailability({ cocktailId: Number(params.id) })),
  ),
];

const settingsHandlers = [
  http.get('/api/settings', () => HttpResponse.json(buildAdminSiteSettings())),
  http.put('/api/settings', async ({ request }) =>
    HttpResponse.json({ ...(await readJsonObject(request)), id: 1 }),
  ),
  http.put('/api/settings/code-mode', async ({ request }) => {
    const { enabled } = await readJsonObject(request);
    return HttpResponse.json(buildAdminSiteSettings({ codeModeEnabled: enabled === true }));
  }),
  http.put('/api/settings/profile', async ({ request }) => {
    const body = await readJsonObject(request);
    return HttpResponse.json({
      ...ADMIN_USER,
      ...(typeof body.email === 'string' ? { email: body.email } : {}),
    });
  }),
  http.get('/api/backup/export', () =>
    HttpResponse.arrayBuffer(new ArrayBuffer(8), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="backup.zip"',
      },
    }),
  ),
];

const apiTokenHandlers = [
  // No token by default: a test that lists some says so.
  http.get('/api/api-tokens', () => HttpResponse.json([])),
  http.post('/api/api-tokens', async ({ request }) => {
    const body = await readJsonObject(request);
    createdId += 1;
    return HttpResponse.json(
      {
        id: createdId,
        name: body.name,
        scope: body.scope ?? 'READ_ONLY',
        lastFour: 'Wxyz',
        createdAt: '2026-11-27T10:00:00.000Z',
        expiresAt: '2027-02-25T10:00:00.000Z',
        lastUsedAt: null,
        token: `carta_${'x'.repeat(39)}Wxyz`,
      },
      { status: 201 },
    );
  }),
  http.delete('/api/api-tokens/:id', () => HttpResponse.json({ message: 'API token revoked' })),
];

const systemHandlers = [
  // No upgrade notice by default: a test that needs one says so.
  http.get('/api/system/upgrade-notice', () => new HttpResponse(null, { status: 204 })),
  http.post(
    '/api/system/upgrade-notice/acknowledge',
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.get('/api/openapi/full.json', () => HttpResponse.json(OPENAPI_DOCUMENT)),
];

export const handlers = [
  ...authHandlers,
  ...categoryTypeHandlers,
  ...categoryHandlers,
  ...bottleHandlers,
  ...ingredientHandlers,
  ...unitHandlers,
  ...cocktailHandlers,
  ...menuHandlers,
  ...menuBottleHandlers,
  ...menuSectionHandlers,
  ...publicHandlers,
  ...stockHandlers,
  ...settingsHandlers,
  ...apiTokenHandlers,
  ...systemHandlers,
];
