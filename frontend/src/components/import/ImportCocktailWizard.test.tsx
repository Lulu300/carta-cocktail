import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { render, screen, fireEvent, waitFor, within } from '../../test/test-utils';
import userEvent from '@testing-library/user-event';
import { createQueryClient } from '../../queries/queryClient';
import {
  buildBottle,
  buildBottleRef,
  buildCategory,
  buildCategoryRef,
  buildCategoryType,
  buildCocktail,
  buildIngredient,
  buildIngredientRef,
  buildUnit,
  buildUnitRef,
} from '../../test/factories';
import { server } from '../../test/msw/server';
import {
  captureRequest,
  errorResponse,
  mockApiError,
  mockApiResponse,
  rejectNextFetch,
  type CapturedRequest,
} from '../../test/msw/utils';
import type {
  CocktailExportFormat,
  EntityResolutionAction,
  ImportPreviewResponse,
} from '../../types';
// Registers the admin messages the details of a refused confirmation are written with
import '../../i18n/admin';
import i18n from '../../i18n';
import ImportCocktailWizard from './ImportCocktailWizard';

const mockLoadAsync = vi.fn();

// vi.mock also intercepts the dynamic import('jszip') of the upload step
vi.mock('jszip', () => ({
  default: { loadAsync: (...args: unknown[]) => mockLoadAsync(...args) },
}));

/** The lists of existing entities the resolve step matches the recipe against. */
const LIST_PATHS = [
  '/api/units',
  '/api/categories',
  '/api/bottles',
  '/api/ingredients',
  '/api/category-types',
];

function recipe(name: string): CocktailExportFormat {
  return {
    version: 1,
    exportedAt: '2026-10-12T00:00:00.000Z',
    cocktail: { name, description: null, notes: null, tags: [], ingredients: [], instructions: [] },
  };
}

/** A recipe whose only dependency is a rum the backend already knows. */
function matchedPreview(name: string): ImportPreviewResponse {
  return {
    cocktail: { name, description: null, tags: [], alreadyExists: false },
    units: [],
    categories: [
      {
        ref: buildCategoryRef({ name: 'Rhum' }),
        existingMatch: buildCategory({ id: 10, name: 'Rhum' }),
        status: 'matched',
      },
    ],
    bottles: [],
    ingredients: [],
    negativeQuantities: [],
  };
}

const bottleToCreatePreview: ImportPreviewResponse = {
  ...matchedPreview('Daiquiri'),
  bottles: [{ ref: buildBottleRef({ name: 'Havana 3' }), existingMatch: null, status: 'missing' }],
};

function nameOf(recipeToPreview: CocktailExportFormat): string {
  return recipeToPreview.cocktail.name;
}

function fileInput(): HTMLInputElement {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('No file input');
  return input;
}

function uploadJson(recipeToLoad: CocktailExportFormat) {
  fireEvent.change(fileInput(), {
    target: {
      files: [
        new File([JSON.stringify(recipeToLoad)], 'recipe.json', { type: 'application/json' }),
      ],
    },
  });
}

function uploadZip(names: string[]) {
  const files = Object.fromEntries(
    names.map((name) => [
      `${name}.json`,
      { dir: false, async: vi.fn().mockResolvedValue(JSON.stringify(recipe(name))) },
    ]),
  );
  mockLoadAsync.mockResolvedValue({ files });
  fireEvent.change(fileInput(), {
    target: { files: [new File(['zip'], 'recipes.zip', { type: 'application/zip' })] },
  });
}

// --- Fake backend: previews and confirmations answer per recipe name ---

interface ImportConfirmation {
  recipe: CocktailExportFormat;
  resolutions: Record<string, Record<string, EntityResolutionAction>>;
}

function isRecipe(body: unknown): body is CocktailExportFormat {
  return typeof body === 'object' && body !== null && 'cocktail' in body;
}

function isConfirmation(body: unknown): body is ImportConfirmation {
  return (
    typeof body === 'object' &&
    body !== null &&
    'recipe' in body &&
    isRecipe(body.recipe) &&
    'resolutions' in body
  );
}

/** Confirmations received, in order. */
let confirmations: ImportConfirmation[];
/** How the server answers the preview of a recipe, by name. */
let answerPreview: (name: string) => Response;
/** How the server answers a confirmation; `attempt` counts from 1. */
let answerConfirm: (name: string, attempt: number) => Response;
let listReads: CapturedRequest[];

/** The first preview fails with `message`, the next ones answer as usual. */
function failFirstPreview(message: string) {
  answerPreview = () => {
    answerPreview = (name) => HttpResponse.json(matchedPreview(name));
    return errorResponse(503, message);
  };
}

function installFakeBackend() {
  confirmations = [];
  answerPreview = (name) => HttpResponse.json(matchedPreview(name));
  answerConfirm = (name, attempt) => HttpResponse.json(buildCocktail({ id: 99 + attempt, name }));
  mockApiResponse('get', '/api/units', []);
  mockApiResponse('get', '/api/categories', [buildCategory({ id: 10, name: 'Rhum' })]);
  mockApiResponse('get', '/api/bottles', []);
  mockApiResponse('get', '/api/ingredients', []);
  mockApiResponse('get', '/api/category-types', []);
  listReads = LIST_PATHS.map((path) => captureRequest('get', path));
  server.use(
    http.post('/api/cocktails/import/preview', async ({ request }) => {
      const body: unknown = await request.json();
      return isRecipe(body) ? answerPreview(nameOf(body)) : errorResponse(400, 'Invalid recipe');
    }),
    http.post('/api/cocktails/import/confirm', async ({ request }) => {
      const body: unknown = await request.json();
      if (!isConfirmation(body)) return errorResponse(400, 'Invalid confirmation');
      confirmations.push(body);
      return answerConfirm(nameOf(body.recipe), confirmations.length);
    }),
  );
}

const user = userEvent.setup();

async function goToConfirmation() {
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  await user.click(await screen.findByRole('button', { name: 'Next' }));
}

/** From the resolve step of the next recipe of a batch. */
async function goToConfirmationFromResolve() {
  await user.click(await screen.findByRole('button', { name: 'Next' }));
}

async function confirmImport() {
  await user.click(await screen.findByRole('button', { name: 'Confirm import' }));
}

beforeEach(() => {
  mockLoadAsync.mockReset();
  installFakeBackend();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** The modal header has its own "Close" button: the one of the screen comes after it. */
function closeButtonOfScreen() {
  return screen.getAllByRole('button', { name: 'Close' }).at(-1)!;
}

describe('ImportCocktailWizard', () => {
  it('imports a single JSON recipe and sends no NaN', async () => {
    answerPreview = () => HttpResponse.json(bottleToCreatePreview);
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Daiquiri'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));

    // The capacity of the bottle to create is emptied: the import is blocked
    const capacity = await screen.findByLabelText(/Capacity \(ml\)/);
    await user.clear(capacity);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.getByText('1 dependency to resolve')).toBeInTheDocument();

    await user.type(capacity, '750');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await confirmImport();

    expect(await screen.findByText('Cocktail imported successfully!')).toBeInTheDocument();
    // JSON turns a NaN into null: every number of the resolutions must come out as sent
    expect(confirmations[0]!.resolutions.bottleOccurrences).toEqual({
      '0': {
        action: 'create',
        explicit: true,
        data: { name: 'Havana 3', categoryName: 'Rhum', capacityMl: 750, remainingPercent: 100 },
      },
    });
    expect(JSON.stringify(confirmations[0]!.resolutions)).not.toContain('null');
    expect(screen.getByRole('link', { name: 'Edit cocktail' })).toHaveAttribute(
      'href',
      '/admin/cocktails/100',
    );
  });

  // The preview gives an old file without a target the default of 1
  it.each([0, 1, 3])('confirms a new category with the previewed stock of %i', async (stock) => {
    answerPreview = (name) =>
      HttpResponse.json({
        ...matchedPreview(name),
        categories: [
          {
            ref: buildCategoryRef({ name: 'Gin', desiredStock: stock }),
            existingMatch: null,
            status: 'missing',
          },
        ],
      } satisfies ImportPreviewResponse);
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Gimlet'));
    await goToConfirmation();
    await confirmImport();

    await waitFor(() => expect(confirmations).toHaveLength(1));
    expect(confirmations).toMatchObject([
      { resolutions: { categories: { gin: { action: 'create', data: { desiredStock: stock } } } } },
    ]);
  });

  it('keeps preferences separate and blocks a duplicate on the same row', async () => {
    const category = buildCategory({ id: 10, name: 'Rhum' });
    const matches = [31, 32].map((id) =>
      buildBottle({ id, name: 'Maison', category, remainingPercent: 80 }),
    );
    answerPreview = () =>
      HttpResponse.json({
        ...matchedPreview('Daiquiri'),
        bottles: [0, 1].map((preferredIndex) => ({
          ref: buildBottleRef({
            name: 'Maison',
            key: `1/${preferredIndex}`,
            line: 1,
            preferredIndex,
          }),
          status: 'ambiguous',
          existingMatch: null,
          ambiguousMatches: matches,
        })),
      });
    render(<ImportCocktailWizard onClose={vi.fn()} />);
    uploadJson(recipe('Daiquiri'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    const [first, second] = await screen.findAllByLabelText('Existing entry');
    const next = screen.getByRole('button', { name: 'Next' });
    expect(next).toBeDisabled();
    expect(first).toHaveValue('');
    expect(second).toHaveValue('');
    expect(screen.getByText('Maison · Rhum · Row 2, preference 1')).toBeInTheDocument();
    expect(screen.getByText('Maison · Rhum · Row 2, preference 2')).toBeInTheDocument();
    await user.selectOptions(first!, '32');
    expect(next).toBeDisabled();
    await user.selectOptions(second!, '32');
    expect(screen.getByText(/Choose different preferred bottles/)).toBeInTheDocument();
    expect(next).toBeDisabled();
    await user.selectOptions(second!, '31');
    await user.click(next);
    expect(screen.getByText(/#32/).closest('li')).toHaveTextContent('Row 2, preference 1');
    expect(screen.getByText(/#31/).closest('li')).toHaveTextContent('Row 2, preference 2');
    await confirmImport();
    expect(await screen.findByText('Cocktail imported successfully!')).toBeInTheDocument();
    expect(confirmations[0]!.resolutions.bottleOccurrences).toEqual({
      '1/0': { action: 'use_existing', existingId: 32, explicit: true },
      '1/1': { action: 'use_existing', existingId: 31, explicit: true },
    });
  });

  it('recomputes the bottle in the chosen category, replacing an earlier creation', async () => {
    const category = buildCategory({ id: 10, name: 'Rhum' });
    const local = buildBottle({ id: 42, name: 'Maison', category });
    mockApiResponse('get', '/api/bottles', [
      local,
      buildBottle({ id: 43, name: 'Maison', categoryId: 11 }),
    ]);
    answerPreview = () =>
      HttpResponse.json({
        ...matchedPreview('Punch'),
        categories: [
          { ref: buildCategoryRef({ name: 'Rum' }), status: 'missing', existingMatch: null },
        ],
        bottles: [
          {
            ref: buildBottleRef({ name: 'Maison', categoryName: 'Rum' }),
            status: 'missing',
            existingMatch: null,
          },
        ],
      });
    render(<ImportCocktailWizard onClose={vi.fn()} />);
    uploadJson(recipe('Punch'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    const capacity = await screen.findByLabelText(/Capacity/);
    await user.clear(capacity);
    await user.type(capacity, '800');
    const [categoryButton] = screen.getAllByRole('button', { name: 'Use existing' });
    await user.click(categoryButton!);
    expect(await screen.findByRole('option', { name: /Maison · Rhum .*#42/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /#43/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Capacity/)).not.toBeInTheDocument();
    await goToConfirmationFromResolve();
    await confirmImport();
    expect(await screen.findByText('Cocktail imported successfully!')).toBeInTheDocument();
    expect(confirmations[0]!.resolutions.bottleOccurrences).toEqual({
      0: { action: 'use_existing', existingId: 42 },
    });
  });

  it('shares a creation explicitly and invalidates the reuse if its source is skipped', async () => {
    answerPreview = () =>
      HttpResponse.json({
        ...matchedPreview('Punch'),
        bottles: [0, 1].map((line) => ({
          ref: buildBottleRef({ name: 'Maison', key: String(line), line }),
          status: 'ambiguous',
          existingMatch: null,
          ambiguousMatches: [],
        })),
      });
    render(<ImportCocktailWizard onClose={vi.fn()} />);
    uploadJson(recipe('Punch'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    const [create] = await screen.findAllByRole('button', { name: 'Create' });
    const reuse = () =>
      screen.getByRole('button', { name: /Reuse new bottle from Maison .*Row 1/ });
    await user.click(create!);
    await user.click(reuse());
    const next = screen.getByRole('button', { name: 'Next' });
    expect(next).toBeEnabled();
    await user.click(screen.getAllByRole('button', { name: 'Skip' })[0]!);
    expect(next).toBeDisabled();
    await user.click(create!);
    await user.click(reuse());
    await user.click(next);
    expect(screen.getByText(/Reuse new bottle from Maison .*Row 1/)).toBeInTheDocument();
    await confirmImport();
    expect(await screen.findByText('Cocktail imported successfully!')).toBeInTheDocument();
    expect(confirmations[0]!.resolutions.bottleOccurrences).toMatchObject({
      0: { action: 'create', explicit: true },
      1: { action: 'reuse_created', createdKey: '0', explicit: true },
    });
  });

  it('refreshes stale stock in the second recipe of a batch without losing other edits', async () => {
    const category = buildCategory({ id: 10, name: 'Rhum' });
    let refreshed = false;
    answerPreview = (name) => {
      if (name === 'Mojito') return HttpResponse.json(matchedPreview(name));
      const current = buildBottle({ name: 'Maison', id: refreshed ? 2 : 1, category });
      return HttpResponse.json({
        ...matchedPreview(name),
        bottles: [
          { ref: buildBottleRef({ name: 'Maison' }), status: 'matched', existingMatch: current },
          {
            ref: buildBottleRef({ name: 'Reserve', key: '1', line: 1 }),
            status: 'missing',
            existingMatch: null,
          },
        ],
      });
    };
    answerConfirm = (name, attempt) => {
      if (attempt === 2) {
        refreshed = true;
        return errorResponse(400, 'Stale stock');
      }
      return HttpResponse.json(buildCocktail({ name }));
    };
    render(<ImportCocktailWizard onClose={vi.fn()} />);
    uploadZip(['Mojito', 'Punch']);
    await screen.findByText(/^.+ cocktails found in ZIP$/);
    await goToConfirmation();
    await confirmImport();
    const capacity = await screen.findByLabelText(/Capacity/);
    await user.clear(capacity);
    await user.type(capacity, '800');
    await goToConfirmationFromResolve();
    await confirmImport();
    await user.click(await screen.findByRole('button', { name: 'Refresh matches' }));
    expect(await screen.findByLabelText(/Capacity/)).toHaveValue(800);
    await goToConfirmationFromResolve();
    await confirmImport();
    expect(await screen.findByText('Batch import complete')).toBeInTheDocument();
    expect(confirmations[1]!.resolutions.bottleOccurrences).toMatchObject({ 0: { existingId: 1 } });
    expect(confirmations[2]!.resolutions.bottleOccurrences).toMatchObject({
      0: { existingId: 2 },
      1: { data: { capacityMl: 800 } },
    });
  });

  it('keeps the category and the other bottles of a refreshed recipe, its buttons pressed from the keyboard', async () => {
    const category = buildCategory({ id: 10, name: 'Rhum' });
    const stock = [buildBottle({ id: 1, name: 'Maison', category })];
    mockApiResponse('get', '/api/bottles', stock);
    answerPreview = (name) =>
      HttpResponse.json(
        name === 'Mojito'
          ? matchedPreview(name)
          : ({
              ...matchedPreview(name),
              categories: [
                { ref: buildCategoryRef({ name: 'Cane' }), status: 'missing', existingMatch: null },
              ],
              bottles: ['Maison', 'Reserve'].map((bottle, line) => ({
                ref: buildBottleRef({
                  name: bottle,
                  categoryName: 'Cane',
                  key: String(line),
                  line,
                }),
                status: 'missing',
                existingMatch: null,
              })),
            } satisfies ImportPreviewResponse),
      );
    answerConfirm = (name, attempt) => {
      if (attempt !== 2) return HttpResponse.json(buildCocktail({ name }));
      mockApiResponse('get', '/api/bottles', [
        ...stock,
        buildBottle({ id: 2, name: 'Maison', category }),
      ]);
      return errorResponse(400, 'Stale stock');
    };
    const press = async (control: HTMLElement, keys = '{Enter}') => {
      for (let tabs = 0; document.activeElement !== control && tabs < 40; tabs++) await user.tab();
      expect(control).toHaveFocus();
      await user.keyboard(keys);
    };
    render(<ImportCocktailWizard onClose={vi.fn()} />);
    uploadZip(['Mojito', 'Punch']);
    await screen.findByText(/^.+ cocktails found in ZIP$/);
    await goToConfirmation();
    await confirmImport();

    // Under a category to create, both bottles are new. Its destination makes one of them known
    expect(await screen.findByRole('button', { name: /^Maison .*To create/ })).toBeInTheDocument();
    const [useCategory] = screen.getAllByRole('button', { name: 'Use existing' });
    await press(useCategory!);
    expect(useCategory).toHaveFocus();
    expect(screen.getByRole('button', { name: /^Maison .*Match found/ })).toBeInTheDocument();
    await press(screen.getByLabelText(/Capacity/), '800');
    await press(screen.getByRole('button', { name: 'Next' }));
    await press(await screen.findByRole('button', { name: 'Confirm import' }));
    await press(await screen.findByRole('button', { name: 'Refresh matches' }));

    const row = await screen.findByRole('button', { name: /^Maison .*Choice required/ });
    // Folded if the preview came before the refreshed stock: the bottle was still a match
    if (row.getAttribute('aria-expanded') === 'false') await press(row);
    const [destination, maison] = screen.getAllByLabelText('Existing entry');
    expect(destination).toHaveValue('10');
    expect(maison).toHaveValue('');
    expect(screen.getByLabelText(/Capacity/)).toHaveValue(800);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await user.selectOptions(maison!, '2');
    await press(screen.getByRole('button', { name: 'Next' }));
    await press(await screen.findByRole('button', { name: 'Confirm import' }));

    expect(await screen.findByText('Batch import complete')).toBeInTheDocument();
    expect(confirmations.map(({ resolutions }) => resolutions.bottleOccurrences)).toMatchObject([
      {},
      { 0: { action: 'use_existing', existingId: 1 }, 1: { data: { capacityMl: 800 } } },
      { 0: { existingId: 2, explicit: true }, 1: { data: { capacityMl: 800 } } },
    ]);
  });

  it('blocks the import while the name of an entity to create is empty', async () => {
    answerPreview = () => HttpResponse.json(bottleToCreatePreview);
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Daiquiri'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    const name = await screen.findByLabelText(/Name \(brand\)/);
    await user.clear(name);

    expect(name).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('blocks the import while a category to create has the type with an empty name', async () => {
    answerPreview = (name) =>
      HttpResponse.json({
        ...matchedPreview(name),
        categories: [
          {
            ref: { name: 'Sirop', type: 'SYRUP', desiredStock: 1 },
            existingMatch: null,
            status: 'missing',
          },
        ],
      });
    mockApiResponse('get', '/api/category-types', [
      buildCategoryType({ name: 'SYRUP' }),
      buildCategoryType({ name: '' }),
      buildCategoryType({ name: '   ' }),
    ]);
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Grenadine'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await screen.findByRole('option', { name: '(no name)' });
    const typeSelect = screen.getByLabelText(/Type/);

    await user.selectOptions(typeSelect, '');
    expect(screen.getByText('Choose or enter a type with a name.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.getByText('1 dependency to resolve')).toBeInTheDocument();

    // An existing type made only of spaces is kept as picked, as the backend does
    await user.selectOptions(typeSelect, '   ');
    expect(screen.queryByText('Choose or enter a type with a name.')).not.toBeInTheDocument();
    await goToConfirmationFromResolve();
    await confirmImport();

    expect(await screen.findByText('Cocktail imported successfully!')).toBeInTheDocument();
    expect(confirmations[0]!.resolutions.categories).toEqual({
      sirop: {
        action: 'create',
        data: { name: 'Sirop', type: '   ', desiredStock: 1, nameTranslations: null },
      },
    });
  });

  // Data older than C-07 can hold two categories that differ only by case (C-19)
  it('blocks the import until one of the categories a name could mean is picked', async () => {
    mockApiResponse('get', '/api/categories', [
      buildCategory({ id: 10, name: 'Rhum' }),
      buildCategory({ id: 11, name: 'RHUM' }),
    ]);
    answerPreview = (name) =>
      HttpResponse.json({
        ...matchedPreview(name),
        categories: [
          {
            ref: { name: 'rhum' },
            existingMatch: null,
            status: 'ambiguous',
            ambiguousMatches: [
              { id: 10, name: 'Rhum' },
              { id: 11, name: 'RHUM' },
            ],
          },
        ],
      });
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Daiquiri'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    expect(
      await screen.findByText(
        /^Several existing ones differ only by case: .+\. Use one of them, or create it under another name\.$/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('1 dependency to resolve')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

    await user.selectOptions(
      screen.getByLabelText('Existing entry'),
      await screen.findByRole('option', { name: 'RHUM' }),
    );
    expect(screen.getByText('All dependencies are resolved')).toBeInTheDocument();
    await goToConfirmationFromResolve();
    await confirmImport();

    expect(await screen.findByText('Cocktail imported successfully!')).toBeInTheDocument();
    expect(confirmations[0]!.resolutions.categories).toEqual({
      rhum: { action: 'use_existing', existingId: 11 },
    });
  });

  describe('two ingredients that differ only by case', () => {
    beforeEach(() => {
      const lime = buildIngredient({ id: 20, name: 'Lime' });
      mockApiResponse('get', '/api/ingredients', [lime]);
      answerPreview = (name) =>
        HttpResponse.json({
          ...matchedPreview(name),
          categories: [],
          ingredients: [
            {
              ref: buildIngredientRef({ key: 'Lime', name: 'Lime' }),
              existingMatch: lime,
              status: 'matched',
            },
            {
              ref: buildIngredientRef({ key: 'lime', name: 'lime', icon: '🟢' }),
              existingMatch: null,
              status: 'missing',
            },
          ],
        } satisfies ImportPreviewResponse);
    });

    it('sends a choice for each one, under its own key', async () => {
      render(<ImportCocktailWizard onClose={vi.fn()} />);

      uploadJson(recipe('Two limes'));
      await user.click(await screen.findByRole('button', { name: 'Next' }));
      expect(await screen.findByText('Ingredients (2)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Lime/ })).toHaveTextContent('Match found');
      expect(screen.getByRole('button', { name: /^lime/ })).toHaveTextContent('To create');
      expect(
        screen.getByText(
          'The file also names an ingredient that differs only by case. Each one keeps its own choice.',
        ),
      ).toBeInTheDocument();
      // Editing one leaves the other alone
      const name = screen.getByLabelText(/Name/);
      await user.clear(name);
      await user.type(name, 'lime zest');
      await goToConfirmationFromResolve();
      expect(screen.getByText('Entities to create (1)')).toBeInTheDocument();
      expect(screen.getByText('Existing entities used (1)')).toBeInTheDocument();
      await confirmImport();

      expect(await screen.findByText('Cocktail imported successfully!')).toBeInTheDocument();
      expect(confirmations[0]!.resolutions.ingredients).toEqual({
        Lime: { action: 'use_existing', existingId: 20 },
        lime: {
          action: 'create',
          data: { name: 'lime zest', icon: '🟢', nameTranslations: null },
        },
      });
    });

    it('explains it in French', async () => {
      await i18n.changeLanguage('fr');
      render(<ImportCocktailWizard onClose={vi.fn()} />);

      uploadJson(recipe('Two limes'));
      await user.click(await screen.findByRole('button', { name: 'Suivant' }));

      expect(
        await screen.findByText(
          'Le fichier nomme aussi un ingrédient qui ne diffère que par la casse. Chacun garde son propre choix.',
        ),
      ).toBeInTheDocument();
    });
  });

  it('warns in French that a merged unit converts otherwise in stock, and still imports', async () => {
    await i18n.changeLanguage('fr');
    const cl = buildUnit({ id: 30, abbreviation: 'cl', conversionFactorToMl: 2.5 });
    mockApiResponse('get', '/api/units', [cl]);
    answerPreview = (name) =>
      HttpResponse.json({
        ...matchedPreview(name),
        categories: [],
        units: [
          {
            ref: buildUnitRef({
              abbreviation: 'Cl',
              conversionFactorToMl: 10,
              merged: {
                spellings: ['CL', 'Cl'],
                differingFields: [],
                stockConversion: { inFile: 10, inStock: 2.5 },
              },
            }),
            existingMatch: cl,
            status: 'matched',
          },
        ],
      } satisfies ImportPreviewResponse);
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Two units'));
    await user.click(await screen.findByRole('button', { name: 'Suivant' }));

    expect(
      await screen.findByText(
        'Conversion dans le fichier : 10 ml. Conversion de « cl » en stock : 2,5 ml. Les quantités sont importées telles quelles, les doses peuvent donc changer.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Vérifiez les conversions dans Unités : les doses peuvent changer.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Suivant' }));
    await user.click(await screen.findByRole('button', { name: "Confirmer l'import" }));
    await waitFor(() => expect(confirmations).toHaveLength(1));
    expect(confirmations[0]!.resolutions.units).toEqual({
      cl: { action: 'use_existing', existingId: 30 },
    });
  });

  it('shows a category to create that exists ignoring case as used, not created', async () => {
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Daiquiri'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await user.click(await screen.findByRole('button', { name: /^Rhum/ }));
    await user.click(screen.getByRole('button', { name: 'Create' }));
    const name = screen.getByLabelText(/Name/);
    await user.clear(name);
    await user.type(name, 'RHUM');
    expect(name).toHaveAccessibleDescription(
      /^Already exists as ".+": it will be used as it is, and the other fields are ignored\.$/,
    );
    await goToConfirmationFromResolve();

    expect(screen.getByText(/Existing entities used/)).toBeInTheDocument();
    expect(screen.queryByText(/Entities to create/)).not.toBeInTheDocument();
  });

  it('refreshes the lists after a confirmation that created an entity', async () => {
    answerPreview = () => HttpResponse.json(bottleToCreatePreview);
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Daiquiri'));
    await goToConfirmation();
    await confirmImport();

    const bottlesRead = listReads[LIST_PATHS.indexOf('/api/bottles')];
    await waitFor(() => expect(bottlesRead!.count()).toBe(2));
  });

  it('imports a batch where the second recipe fails once: one line per recipe, all imported', async () => {
    answerConfirm = (name, attempt) =>
      attempt === 2
        ? errorResponse(500, 'Boom')
        : HttpResponse.json(buildCocktail({ id: attempt, name }));
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadZip(['Mojito', 'Negroni', 'Daiquiri']);
    await screen.findByText(/^.+ cocktails found in ZIP$/);
    await goToConfirmation();
    await confirmImport();

    // Negroni fails, then succeeds on retry
    await goToConfirmationFromResolve();
    await confirmImport();
    expect(await screen.findByText(/^Error importing ".+"$/)).toBeInTheDocument();
    expect(screen.getByText('Boom')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await goToConfirmationFromResolve();
    await confirmImport();

    await goToConfirmationFromResolve();
    await confirmImport();

    expect(await screen.findByText('Batch import complete')).toBeInTheDocument();
    const lines = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(lines.map((line) => line.textContent)).toEqual([
      expect.stringContaining('Mojito'),
      expect.stringContaining('Negroni'),
      expect.stringContaining('Daiquiri'),
    ]);
    expect(screen.getAllByText('imported')).toHaveLength(3);
    expect(confirmations.map((confirmation) => nameOf(confirmation.recipe))).toEqual([
      'Mojito',
      'Negroni',
      'Negroni',
      'Daiquiri',
    ]);
  });

  it('shows an error screen with buttons when the preview of the next recipe fails', async () => {
    answerPreview = (name) =>
      name === 'Negroni'
        ? errorResponse(400, 'Invalid recipe')
        : HttpResponse.json(matchedPreview(name));
    const onClose = vi.fn();
    render(<ImportCocktailWizard onClose={onClose} />);

    uploadZip(['Mojito', 'Negroni']);
    await screen.findByText(/^.+ cocktails found in ZIP$/);
    await goToConfirmation();
    await confirmImport();

    expect(await screen.findByText('Invalid recipe')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    // The close button of the modal header and the one of the error screen
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'See the summary' }));
    expect(await screen.findByText('Batch import complete')).toBeInTheDocument();
    expect(screen.getAllByText('imported')).toHaveLength(1);
    expect(screen.getAllByText('not imported')).toHaveLength(1);

    await user.click(closeButtonOfScreen());
    expect(onClose).toHaveBeenCalled();
  });

  it('loads the lists once for a batch of 10 recipes, however long it takes', async () => {
    const names = Array.from({ length: 10 }, (_, i) => `Cocktail ${i + 1}`);
    // The app's client and stale time, without retries: a step that loaded the
    // lists on each mount would reload them once the cache has gone stale
    const queryClient = createQueryClient();
    const appQueryOptions = queryClient.getDefaultOptions().queries;
    queryClient.setDefaultOptions({ queries: { ...appQueryOptions, retry: false } });
    const staleTime = Number(appQueryOptions?.staleTime);
    render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });

    try {
      uploadZip(names);
      await screen.findByText(/^.+ cocktails found in ZIP$/);
      await goToConfirmation();
      await confirmImport();
      for (let i = 1; i < names.length; i++) {
        vi.setSystemTime(Date.now() + staleTime + 1_000);
        await goToConfirmationFromResolve();
        await confirmImport();
      }

      expect(await screen.findByText('Batch import complete')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
    expect(confirmations).toHaveLength(10);
    for (const read of listReads) expect(read.count()).toBe(1);
  });

  it('goes back to the file from the first recipe, and after a failed preview', async () => {
    failFirstPreview('Server down');
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Mojito'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Server down')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));

    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expect(
      await screen.findByText('Drop a JSON or ZIP file here or click to browse'),
    ).toBeInTheDocument();
  });

  it('retries a failed preview', async () => {
    failFirstPreview('Server down');
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Mojito'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await user.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('All dependencies are resolved')).toBeInTheDocument();
  });

  it('warns when an existing list cannot be loaded', async () => {
    mockApiError('get', '/api/ingredients', 503, 'Down');
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Mojito'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));

    expect(
      await screen.findByText(
        'Some existing entries could not be loaded: they are missing from the lists.',
      ),
    ).toBeInTheDocument();
  });

  it('asks to correct each negative quantity, and sends zero or a fraction', async () => {
    const line = (sourceName: string, quantity: number) => ({
      sourceType: 'INGREDIENT' as const,
      sourceName,
      sourceDetail: { icon: null, nameTranslations: null },
      quantity,
      unit: {
        name: 'Centilitre',
        abbreviation: 'cl',
        conversionFactorToMl: 10,
        nameTranslations: null,
      },
      position: 0,
    });
    const file = recipe('Daiquiri');
    file.cocktail.ingredients = [line('Lime', 0), line('Mint', -1), line('Sugar', -2)];
    answerPreview = (name) =>
      HttpResponse.json({
        ...matchedPreview(name),
        negativeQuantities: [
          { line: 1, sourceName: 'Mint', quantity: -1, unitAbbreviation: 'cl' },
          { line: 2, sourceName: 'Sugar', quantity: -2, unitAbbreviation: null },
        ],
      });
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(file);
    await user.click(await screen.findByRole('button', { name: 'Next' }));

    const mint = await screen.findByRole('spinbutton', { name: 'Row 2, Mint: quantity (cl)' });
    const sugar = screen.getByRole('spinbutton', { name: 'Row 3, Sugar: quantity' });
    const next = screen.getByRole('button', { name: 'Next' });
    expect(mint).toHaveAccessibleDescription('The file gives -1. Enter 0 or more.');
    expect(mint).toBeInvalid();
    expect(next).toBeDisabled();
    expect(screen.queryByText('All dependencies are resolved')).not.toBeInTheDocument();

    await user.type(mint, '0');
    await user.type(sugar, '-3');
    expect(next).toBeDisabled();
    await user.clear(sugar);
    await user.type(sugar, '0.5');
    expect(next).toBeEnabled();
    expect(sugar).toBeValid();
    expect(screen.getByText('All dependencies are resolved')).toBeInTheDocument();

    await user.click(next);
    await confirmImport();
    await waitFor(() => expect(confirmations).toHaveLength(1));
    expect(confirmations.at(0)?.recipe.cocktail.ingredients.map((sent) => sent.quantity)).toEqual([
      0, 0, 0.5,
    ]);
  });

  it('names the row of a negative quantity the confirmation refuses', async () => {
    answerConfirm = () =>
      HttpResponse.json(
        {
          error: 'Correct the negative quantities',
          details: [{ path: 'body.recipe.cocktail.ingredients.1.quantity', code: 'too_small' }],
        },
        { status: 400 },
      );
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Daiquiri'));
    await goToConfirmation();
    await confirmImport();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('listitem')).toHaveTextContent(
      'Row 2, Quantity: value too small',
    );
  });

  // The row is the position in the ingredients of the file, counted from 1
  it.each([
    {
      language: 'en',
      error: 'Validation error',
      next: 'Next',
      rows: [
        'Row 1, Conversion factor (ml): value too small',
        'Row 3, Conversion factor (ml): value too small',
      ],
    },
    {
      language: 'fr',
      error: 'Erreur de validation',
      next: 'Suivant',
      rows: [
        'Ligne 1, Facteur de conversion (ml) : valeur trop petite',
        'Ligne 3, Facteur de conversion (ml) : valeur trop petite',
      ],
    },
  ])(
    'names each row of a negative conversion factor the preview refuses ($language)',
    async ({ language, error, next, rows }) => {
      await i18n.changeLanguage(language);
      answerPreview = () =>
        HttpResponse.json(
          {
            error,
            details: [0, 2].map((line) => ({
              path: `body.cocktail.ingredients.${line}.unit.conversionFactorToMl`,
              code: 'too_small',
              message: 'Too small: expected number to be >=0',
            })),
          },
          { status: 400 },
        );
      render(<ImportCocktailWizard onClose={vi.fn()} />);

      uploadJson(recipe('Legacy'));
      await user.click(await screen.findByRole('button', { name: next }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(error);
      const items = within(alert).getAllByRole('listitem');
      expect(items.map((item) => item.textContent)).toEqual(rows);
      // Nothing to resolve nor to confirm: the file itself is refused
      expect(screen.queryByRole('button', { name: next })).not.toBeInTheDocument();
      expect(confirmations).toEqual([]);
    },
  );

  it('lists each reference a refused confirmation names, then goes back to the choices', async () => {
    const unresolved = [
      { line: 1, kind: 'unit', name: 'cl' },
      { line: 0, kind: 'bottle', name: 'Havana 3' },
    ];
    answerConfirm = () =>
      HttpResponse.json(
        { error: 'The recipe cannot be imported', details: unresolved },
        { status: 400 },
      );
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Daiquiri'));
    await goToConfirmation();
    await confirmImport();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('The recipe cannot be imported')).toBeInTheDocument();
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Row 2: unit "cl" is neither matched nor created',
      'Row 1: bottle "Havana 3" is neither matched nor created, or has no category',
    ]);

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Next' })).toBeInTheDocument();
  });

  it('names the row of an existing item deleted before the confirmation', async () => {
    answerConfirm = () =>
      HttpResponse.json(
        {
          error: 'A recipe line names a unit that does not exist',
          details: [{ line: 0, field: 'categoryId', id: 10 }],
        },
        { status: 400 },
      );
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Daiquiri'));
    await goToConfirmation();
    await confirmImport();

    expect(
      await screen.findByText('Row 1, Category: this item no longer exists, choose another one'),
    ).toBeInTheDocument();
  });

  it('keeps the message alone when the details of a refusal are malformed', async () => {
    answerConfirm = () =>
      HttpResponse.json(
        {
          error: 'The recipe cannot be imported',
          details: [{ line: 'one', kind: 'unit', name: 'cl' }],
        },
        { status: 400 },
      );
    render(<ImportCocktailWizard onClose={vi.fn()} />);

    uploadJson(recipe('Daiquiri'));
    await goToConfirmation();
    await confirmImport();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('The recipe cannot be imported')).toBeInTheDocument();
    expect(within(alert).queryByRole('list')).not.toBeInTheDocument();
  });

  it('closes from the error screen of a single recipe', async () => {
    const onClose = vi.fn();
    render(<ImportCocktailWizard onClose={onClose} />);

    uploadJson(recipe('Mojito'));
    await goToConfirmation();
    // Only something else than an HTTP answer can reject with a non-Error
    rejectNextFetch('not an Error');
    await confirmImport();

    expect(await screen.findByText('Import error')).toBeInTheDocument();
    expect(screen.getByText('An error occurred')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Skip this cocktail' })).not.toBeInTheDocument();
    await user.click(closeButtonOfScreen());
    expect(onClose).toHaveBeenCalled();
  });
});
