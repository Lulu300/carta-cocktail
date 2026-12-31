import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { notifyManager } from '@tanstack/react-query';
import {
  act,
  createTestQueryClient,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '../../test/test-utils';
import userEvent from '@testing-library/user-event';
import { qk } from '../../queries/keys';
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
import { axe } from '../../test/axe';
import { server } from '../../test/msw/server';
import {
  captureRequest,
  errorResponse,
  holdApiResponse,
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
import * as importResolutions from './importResolutions';
import { escapeDialog, openPage, uploadImport } from '../../test/unsavedChanges';
import CocktailsPage from '../../pages/admin/CocktailsPage';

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

function uploadZip(entries: (string | CocktailExportFormat)[]) {
  const files = Object.fromEntries(
    entries.map((entry) => {
      const file = typeof entry === 'string' ? recipe(entry) : entry;
      return [
        nameOf(file) + '.json',
        { dir: false, async: vi.fn().mockResolvedValue(JSON.stringify(file)) },
      ];
    }),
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
let answerConfirm: (name: string, attempt: number) => Response | Promise<Response>;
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

function expectStepFocus(name: string) {
  expect(screen.getByRole('region', { name })).toHaveFocus();
}

describe('ImportCocktailWizard', () => {
  async function doubleClickNext(summary: string, writes: CapturedRequest, previous: number) {
    expect(writes.count()).toBe(previous);
    await goToConfirmationFromResolve();
    const confirm = screen.getByRole('button', { name: 'Confirm import' });
    // jsdom cannot retarget the remaining clicks when Next disappears under the pointer.
    for (const detail of [2, 3]) {
      fireEvent.mouseDown(confirm, { detail });
      fireEvent.click(confirm, { detail });
    }
    expectStepFocus(summary);
    await user.tab();
    expect(writes.count()).toBe(previous);
    expect(screen.getByRole('button', { name: 'Back' })).toHaveFocus();
    expect(confirm).toBeEnabled();
    return confirm;
  }

  it('ignores clicks continuing Next but accepts a double click on Confirm import once', async () => {
    answerPreview = (name) => HttpResponse.json({ ...matchedPreview(name), categories: [] });
    const path = '/api/cocktails/import/confirm';
    const release = holdApiResponse('post', path, buildCocktail({ name: 'Water' }));
    const writes = captureRequest('post', path);
    render(<ImportCocktailWizard onClose={vi.fn()} />);
    uploadJson(recipe('Water'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    const confirm = await doubleClickNext('Confirm', writes, 0);
    await user.dblClick(confirm);
    expect(await writes.body).toEqual({
      recipe: recipe('Water'),
      resolutions: { units: {}, ingredients: {}, categories: {}, bottleOccurrences: {} },
    });
    expect(confirm).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    expect(writes.count()).toBe(1);
    release();
    await screen.findByText('Cocktail imported successfully!');
    expect(writes.count()).toBe(1);
  });

  it.each([
    ['Confirm', 'Red Summer Punch'],
    ['Import error', 'Invalid Summer choice'],
  ])('allows word selection on the focused %s screen', async (step, text) => {
    render(<ImportCocktailWizard onClose={vi.fn()} />);
    if (step === 'Import error') failFirstPreview(text);
    uploadJson(recipe('Red Summer Punch'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    if (step === 'Confirm') await goToConfirmationFromResolve();
    const paragraph = await screen.findByText(text);
    expectStepFocus(step);
    // The browser selects a word on the second mousedown, even with the section focused.
    for (const detail of [1, 2, 1, 2]) {
      expect(fireEvent.mouseDown(paragraph, { detail })).toBe(true);
    }
    expect(confirmations).toHaveLength(0);
  });

  it('leaves the discard question focused when the preview finishes behind it', async () => {
    const release = holdApiResponse(
      'post',
      '/api/cocktails/import/preview',
      matchedPreview('Punch'),
    );
    const admin = openPage('cocktails', { list: <CocktailsPage /> });
    await uploadImport(admin, new File([JSON.stringify(recipe('Punch'))], 'punch.json'));
    await admin.click(screen.getByRole('button', { name: 'Next' }));
    expectStepFocus('Loading...');
    escapeDialog();
    const stay = screen.getByRole('button', { name: 'Stay' });
    expect(stay).toHaveFocus();
    release();
    await screen.findByText('All dependencies are resolved');
    expect(stay).toHaveFocus();
    await admin.click(stay);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expectStepFocus('Check the ingredients');
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
  });

  it('ignores a delayed close after the user has moved back to the header', async () => {
    const release = holdApiResponse(
      'post',
      '/api/cocktails/import/preview',
      matchedPreview('Punch'),
    );
    const admin = openPage('cocktails', { list: <CocktailsPage /> });
    await uploadImport(admin, new File([JSON.stringify(recipe('Punch'))], 'punch.json'));
    await admin.click(screen.getByRole('button', { name: 'Next' }));
    const close = screen.getByRole('button', { name: 'Close' });
    await admin.click(close);
    const question = screen.getByRole<HTMLDialogElement>('alertdialog');
    release();
    await screen.findByText('All dependencies are resolved');
    // A previous opening can still have a queued close when this question is open.
    question.open = false;
    question.open = true;
    fireEvent(question, new Event('close'));
    const stay = within(question).getByRole('button', { name: 'Stay' });
    expect(stay).toHaveFocus();
    // Unlike the jsdom stub, Chromium restores focus before dispatching close.
    vi.spyOn(question, 'close').mockImplementation(() => {
      question.open = false;
      close.focus();
    });
    await admin.click(stay);
    expectStepFocus('Check the ingredients');
    close.focus();
    fireEvent(question, new Event('close'));
    expect(close).toHaveFocus();
  });

  it('focuses each screen in one dialog and leaves the field alone when the stock arrives', async () => {
    const preview = holdApiResponse('post', '/api/cocktails/import/preview', bottleToCreatePreview);
    const stock = holdApiResponse('get', '/api/bottles', [buildBottle({ name: 'Other' })]);
    const submit = holdApiResponse('post', '/api/cocktails/import/confirm', buildCocktail());
    const writes = captureRequest('post', '/api/cocktails/import/confirm');
    const queryClient = createTestQueryClient();
    render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });
    const dialog = screen.getByRole('dialog');
    expectStepFocus('Choose a file');
    uploadJson(recipe('Daiquiri'));
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    expectStepFocus('Loading...');
    preview();
    const capacity = await screen.findByLabelText(/Capacity/);
    expectStepFocus('Check the ingredients');
    await user.clear(capacity);
    await user.keyboard('81');
    stock();
    await waitFor(() => expect(queryClient.isFetching({ queryKey: qk.bottles })).toBe(0));
    await act(() => i18n.changeLanguage('fr'));
    expect(screen.getByRole('region', { name: 'Vérifier les ingrédients' })).toContainElement(
      capacity,
    );
    expect(capacity).toHaveFocus();
    await user.keyboard('5');
    expect(capacity).toHaveValue(815);
    await act(() => i18n.changeLanguage('en'));

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expectStepFocus('Confirm');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expectStepFocus('Check the ingredients');
    screen.getByRole('button', { name: 'Next' }).focus();
    await user.keyboard('{Enter>3/}');
    expectStepFocus('Confirm');
    expect(writes.count()).toBe(0);
    await confirmImport();
    expect(await writes.body).toMatchObject({
      resolutions: { bottleOccurrences: { 0: { data: { capacityMl: 815 } } } },
    });
    expect(await screen.findByRole('region', { name: 'Importing...' })).toHaveFocus();
    submit();
    await screen.findByText('Cocktail imported successfully!');
    expectStepFocus('Cocktail imported successfully!');
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(writes.count()).toBe(1);
  });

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

  const unit = {
    name: 'Centilitre',
    abbreviation: 'cl',
    conversionFactorToMl: 10,
    nameTranslations: null,
  };
  const cl = buildUnit({ id: 1, ...unit });
  const matchedUnit = { ref: buildUnitRef(unit), existingMatch: cl, status: 'matched' as const };

  it.each([2, 1, 0])(
    'keeps preferences separate and blocks a duplicate on the same row (%i cached)',
    async (count) => {
      const category = buildCategory({ id: 10, name: 'Rhum' });
      const matches = [31, 32].map((id) =>
        buildBottle({ id, name: 'Maison', category, remainingPercent: 80 }),
      );
      const file = recipe('Daiquiri');
      file.cocktail.ingredients = [0, 1].map((position) => ({
        sourceType: 'CATEGORY',
        sourceName: category.name,
        sourceDetail: { type: category.type, nameTranslations: null },
        quantity: 3,
        unit,
        position,
        preferredBottles:
          position === 0 ? [] : matches.map(({ name }) => ({ name, categoryName: category.name })),
      }));
      const cached = matches.slice(0, count);
      mockApiResponse('get', '/api/units', [cl]);
      mockApiResponse('get', '/api/bottles', cached);
      answerPreview = () =>
        HttpResponse.json({
          ...matchedPreview('Daiquiri'),
          units: [matchedUnit],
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
      const queryClient = createTestQueryClient();
      render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });
      await waitFor(() =>
        expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: cached }),
      );
      uploadJson(file);
      await user.click(await screen.findByRole('button', { name: 'Next' }));
      const [first, second] = await screen.findAllByLabelText('Existing entry');
      const next = screen.getByRole('button', { name: 'Next' });
      expect(next).toBeDisabled();
      expect(first).toHaveValue('');
      expect(second).toHaveValue('');
      expect(screen.getByText('Maison · Rhum · Row 2, preference 1')).toBeInTheDocument();
      expect(screen.getByText('Maison · Rhum · Row 2, preference 2')).toBeInTheDocument();
      await user.selectOptions(first!, '32');
      expect(first).toBeInTheDocument();
      expect(first).toHaveValue('32');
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
      expect(confirmations[0]!.recipe.cocktail.ingredients).toEqual(file.cocktail.ingredients);
      expect(confirmations[0]!.resolutions.bottleOccurrences).toEqual({
        '1/0': { action: 'use_existing', existingId: 32, explicit: true },
        '1/1': { action: 'use_existing', existingId: 31, explicit: true },
      });
    },
  );

  /** The buttons and the list of a bottle row. */
  function rowOf(name: RegExp) {
    return within(screen.getByRole('button', { name }).parentElement!);
  }

  const rhum = buildCategory({ id: 10, name: 'Rhum' });
  const categoryLine = {
    sourceType: 'CATEGORY' as const,
    sourceName: rhum.name,
    sourceDetail: { type: rhum.type, nameTranslations: null },
    quantity: 1,
    unit,
  };
  const mojito = recipe('Mojito');
  mojito.cocktail.ingredients.push({ ...categoryLine, position: 0 });

  function punchWithBottles(categoryName: string, names: string[]) {
    const file = recipe('Punch');
    file.cocktail.ingredients = names.map((sourceName, position) => ({
      sourceType: 'BOTTLE',
      sourceName,
      position,
      quantity: 3,
      unit,
      sourceDetail: { categoryName, categoryType: rhum.type, categoryNameTranslations: null },
    }));
    return file;
  }

  describe('a manual substitute for a missing bottle', () => {
    const dorado = buildBottle({ id: 42, name: 'Dorado', category: rhum });
    const clairin = buildBottle({ id: 43, name: 'Clairin', category: rhum });
    const gin = buildCategory({ id: 11, name: 'Gin' });
    const moved = buildBottle({ ...clairin, category: gin, categoryId: gin.id });
    const names = ['Maison', 'Reserve', 'Blanc'];
    const punchFile = punchWithBottles(rhum.name, names);
    punchFile.cocktail.ingredients.push({
      ...categoryLine,
      position: 3,
      preferredBottles: [{ name: 'Havana', categoryName: gin.name }],
    });
    const punch: ImportPreviewResponse = {
      ...matchedPreview('Punch'),
      units: [matchedUnit],
      bottles: names.map((name, line) => ({
        ref: buildBottleRef({ name, key: String(line), line }),
        existingMatch: null,
        status: 'missing' as const,
      })),
    };
    punch.bottles.push({
      ref: buildBottleRef({
        name: 'Havana',
        key: '3/0',
        line: 3,
        preferredIndex: 0,
        conflictingCategoryName: gin.name,
      }),
      existingMatch: null,
      status: 'ambiguous',
      ambiguousMatches: [],
    });
    const single = recipe('Punch');
    single.cocktail.ingredients = punchFile.cocktail.ingredients.slice(0, 1);
    const singlePreview = { ...punch, bottles: punch.bottles.slice(0, 1) };
    const wrongCategory = 'Each bottle must belong to the category chosen for its recipe line.';
    const unresolvedMessage =
      'The recipe cannot be imported: some of its units, bottles, categories or ingredients are neither matched with an existing one nor created (a new bottle also needs its category)';
    const unresolved = () =>
      HttpResponse.json(
        { error: unresolvedMessage, details: [{ line: 0, kind: 'bottle', name: 'Maison' }] },
        { status: 400 },
      );

    beforeEach(() => {
      mockApiResponse('get', '/api/bottles', [dorado, clairin]);
      mockApiResponse('get', '/api/categories', [rhum, gin]);
      mockApiResponse('get', '/api/units', [cl]);
      answerPreview = () => HttpResponse.json(singlePreview);
    });

    describe.each([
      {
        language: 'en',
        next: 'Next',
        use: 'Use existing',
        list: 'Existing entry',
        required: 'Choice required',
        made: 'Choice made',
        remove: 'Remove the preference',
        capacity: /Capacity/,
        confirm: 'Confirm import',
        refresh: 'Refresh matches',
        done: 'Batch import complete',
        wrongCategory,
        unresolved: unresolvedMessage,
        detail: 'Row 1: bottle "Maison" is neither matched nor created, or has no category',
      },
      {
        language: 'fr',
        next: 'Suivant',
        use: 'Utiliser existant',
        list: 'Élément existant',
        required: 'Choix requis',
        made: 'Choix effectué',
        remove: 'Retirer la préférence',
        capacity: /Contenance/,
        confirm: "Confirmer l'import",
        refresh: 'Actualiser les correspondances',
        done: 'Import groupé terminé',
        wrongCategory:
          'Chaque bouteille doit appartenir à la catégorie choisie pour sa ligne de recette.',
        unresolved:
          'La recette ne peut pas être importée : certaines unités, bouteilles, catégories ou certains ingrédients ne sont ni associés à un élément existant ni créés (une nouvelle bouteille a aussi besoin de sa catégorie)',
        detail: 'Ligne 1 : bouteille « Maison » ni associée ni créée, ou sans catégorie',
      },
    ])('$language', (text) => {
      const list = () => rowOf(/^Maison/).getByLabelText(text.list);
      const next = () => screen.getByRole('button', { name: text.next });
      const click = async (name: string) => user.click(await screen.findByRole('button', { name }));

      async function confirmSecondRecipe() {
        const queryClient = createTestQueryClient();
        render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });
        answerPreview = (name) =>
          HttpResponse.json(
            name === 'Punch' ? punch : { ...matchedPreview(name), units: [matchedUnit] },
          );
        uploadZip([mojito, punchFile]);
        await click(text.next);
        await click(text.next);
        await click(text.confirm);
        await screen.findByRole('button', { name: /^Maison/ });
        for (const [name, id] of [
          [/^Maison/, '43'],
          [/^Blanc/, '42'],
        ] as const) {
          await user.click(rowOf(name).getByRole('button', { name: text.use }));
          await user.selectOptions(rowOf(name).getByLabelText(text.list), id);
        }
        await click(text.remove);
        const capacity = screen.getByLabelText(text.capacity);
        await user.clear(capacity);
        await user.type(capacity, '800');
        await click(text.next);
        await click(text.confirm);

        return queryClient;
      }

      it.each([
        { change: 'move', previewFirst: true },
        { change: 'move', previewFirst: false },
        { change: 'delete', previewFirst: true },
        { change: 'delete', previewFirst: false },
      ])(
        'asks again after $change (preview first: $previewFirst)',
        async ({ change, previewFirst }) => {
          await i18n.changeLanguage(text.language);
          const deleted = change === 'delete';
          const error = deleted ? text.unresolved : text.wrongCategory;
          const stock = deleted ? [dorado] : [dorado, moved];
          answerConfirm = (name, attempt) => {
            if (attempt !== 2) return HttpResponse.json(buildCocktail({ name }), { status: 201 });
            if (!deleted) return errorResponse(400, error);
            const details = [{ line: 0, kind: 'bottle', name: 'Maison' }];
            return HttpResponse.json({ error, details }, { status: 400 });
          };
          const queryClient = await confirmSecondRecipe();
          const alert = await screen.findByRole('alert');
          expect(within(alert).getByText(error)).toBeInTheDocument();
          if (deleted) expect(within(alert).getByRole('listitem')).toHaveTextContent(text.detail);
          else expect(within(alert).queryByRole('listitem')).toBeNull();

          if (previewFirst) {
            const release = holdApiResponse('get', '/api/bottles', stock);
            await click(text.refresh);
            await screen.findByRole('button', { name: /^Maison/ });
            expect(list()).toHaveValue('43');
            expect(next()).toBeEnabled();
            release();
          } else {
            const release = holdApiResponse('post', '/api/cocktails/import/preview', punch);
            mockApiResponse('get', '/api/bottles', stock);
            await click(text.refresh);
            await waitFor(() =>
              expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: stock }),
            );
            release();
          }

          const maison = await screen.findByRole('button', { name: /^Maison/ });
          await waitFor(() => expect(maison).toHaveTextContent(text.required));
          expect(list()).toHaveValue('');
          expect(within(list()).queryByRole('option', { name: /Clairin/ })).toBeNull();
          expect(next()).toBeDisabled();
          expect(rowOf(/^Blanc/).getByLabelText(text.list)).toHaveValue('42');
          expect(screen.getByLabelText(text.capacity)).toHaveValue(800);
          // Editing another row must not reinstate the automatic creation.
          await user.type(screen.getByLabelText(text.capacity), '0');
          expect(next()).toBeDisabled();
          await user.selectOptions(list(), '42');
          expect(list()).toHaveValue('42');
          expect(maison).toHaveTextContent(text.made);
          expect(next()).toBeEnabled();
          await click(text.next);
          await click(text.confirm);
          expect(await screen.findByText(text.done)).toBeInTheDocument();
          expect(confirmations.map(({ recipe }) => nameOf(recipe))).toEqual([
            'Mojito',
            'Punch',
            'Punch',
          ]);
          expect(confirmations.map(({ recipe }) => recipe.cocktail.ingredients)).toEqual([
            mojito.cocktail.ingredients,
            punchFile.cocktail.ingredients,
            punchFile.cocktail.ingredients,
          ]);
          const removed = { action: 'skip', explicit: true };
          const pick = (existingId: number) => ({
            action: 'use_existing',
            existingId,
            explicit: true,
          });
          const reserve = (capacityMl: number) =>
            expect.objectContaining({
              action: 'create',
              data: expect.objectContaining({ capacityMl }),
            });
          expect(confirmations.map(({ resolutions }) => resolutions.bottleOccurrences)).toEqual([
            {},
            { 0: pick(43), 1: reserve(800), 2: pick(42), '3/0': removed },
            { 0: pick(42), 1: reserve(8000), 2: pick(42), '3/0': removed },
          ]);
        },
      );
    });

    const candidates = [31, 32].map((id) => buildBottle({ id, name: 'Maison', category: rhum }));
    const maison = candidates[1]!;
    const pick = (existingId: number) => ({ action: 'use_existing', existingId, explicit: true });
    const next = () => screen.getByRole('button', { name: 'Next' });
    const back = () => user.click(screen.getByRole('button', { name: 'Back' }));
    const list = () => screen.getByLabelText('Existing entry');
    const chosen = () => within(list()).getByRole('option', { selected: true });
    const ambiguousPreview = (matches = candidates) => ({
      ...singlePreview,
      bottles: [
        { ...singlePreview.bottles[0]!, status: 'ambiguous' as const, ambiguousMatches: matches },
      ],
    });
    const ambiguous = ambiguousPreview();
    const refreshedCandidates = [candidates[0]!, { ...maison, id: 33 }];

    describe.each([0, 1])('an initial read of %i bottle(s) already in flight', (count) => {
      it.each([
        { preferences: false, stockFirst: true },
        { preferences: false, stockFirst: false },
        { preferences: true, stockFirst: true },
        { preferences: true, stockFirst: false },
      ])(
        'keeps new preview candidates (stock first: $stockFirst, preferences: $preferences)',
        async ({ preferences, stockFirst }) => {
          const file = recipe('Punch');
          file.cocktail.ingredients = preferences
            ? [
                {
                  ...categoryLine,
                  position: 0,
                  preferredBottles: candidates.map(({ name }) => ({
                    name,
                    categoryName: rhum.name,
                  })),
                },
              ]
            : single.cocktail.ingredients;
          const preview = preferences
            ? {
                ...ambiguous,
                bottles: [0, 1].map((preferredIndex) => ({
                  ...ambiguous.bottles[0]!,
                  ref: buildBottleRef({
                    name: 'Maison',
                    key: '0/' + preferredIndex,
                    preferredIndex,
                  }),
                })),
              }
            : ambiguous;
          const stock = candidates.slice(0, count);
          const releaseStock = holdApiResponse('get', '/api/bottles', stock);
          const initial = captureRequest('get', '/api/bottles');
          const releasePreview = holdApiResponse('post', '/api/cocktails/import/preview', preview);
          const request = captureRequest('post', '/api/cocktails/import/preview');
          const queryClient = createTestQueryClient();
          render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });
          await initial.url;
          uploadJson(file);
          await user.click(await screen.findByRole('button', { name: 'Next' }));
          await request.url;
          const deliver = async () => {
            releaseStock();
            await waitFor(() =>
              expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: stock }),
            );
            await act(() => new Promise<void>((resolve) => notifyManager.schedule(resolve)));
          };
          if (stockFirst) await deliver();
          releasePreview();
          await screen.findAllByRole('button', { name: /^Maison/ });
          const [first, second] = screen.getAllByLabelText('Existing entry');
          expect(within(first!).getByRole('option', { name: /#32/ })).toBeInTheDocument();
          await user.selectOptions(first!, '32');
          if (preferences) await user.selectOptions(second!, '31');
          if (!stockFirst) await deliver();
          expect(first).toBeInTheDocument();
          expect(first).toHaveValue('32');
          for (const row of screen.getAllByRole('button', { name: /^Maison/ }))
            expect(row).toHaveTextContent('Choice made');
          expect(next()).toBeEnabled();
          await user.click(next());
          expect(screen.getByText(/Maison · Rhum .*#32/)).toBeInTheDocument();
          await confirmImport();
          await screen.findByText('Cocktail imported successfully!');
          expect(initial.count()).toBe(1);
          expect(confirmations[0]!.resolutions.bottleOccurrences).toEqual(
            preferences ? { '0/0': pick(32), '0/1': pick(31) } : { 0: pick(32) },
          );
        },
      );
    });

    it('requests a fresh stock after a refusal even with the initial read pending', async () => {
      const release = holdApiResponse('get', '/api/bottles', candidates);
      const initial = captureRequest('get', '/api/bottles');
      answerPreview = () => HttpResponse.json(ambiguous);
      answerConfirm = unresolved;
      const queryClient = createTestQueryClient();
      render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });
      await initial.url;
      uploadJson(single);
      await user.click(await screen.findByRole('button', { name: 'Next' }));
      await user.selectOptions(await screen.findByLabelText('Existing entry'), '32');
      await user.click(next());
      await confirmImport();
      const refresh = await screen.findByRole('button', { name: 'Refresh matches' });
      const stock = refreshedCandidates;
      mockApiResponse('get', '/api/bottles', stock);
      const control = captureRequest('get', '/api/bottles');
      answerPreview = () => HttpResponse.json(ambiguousPreview(stock));
      await user.click(refresh);
      await screen.findByRole('button', { name: /^Maison/ });
      release();
      await waitFor(() => expect(queryClient.isFetching({ queryKey: qk.bottles })).toBe(0));
      expect(control.count()).toBe(1);
      expect(list()).toHaveValue('');
      expect(within(list()).queryByRole('option', { name: /#32/ })).toBeNull();
      expect(next()).toBeDisabled();
      expect(confirmations).toHaveLength(1);
    });

    it('uses the preview label for a candidate moved from Gin into Rhum', async () => {
      const cached = [candidates[0]!, buildBottle({ id: 32, name: 'Old name', category: gin })];
      mockApiResponse('get', '/api/bottles', cached);
      const queryClient = createTestQueryClient();
      render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });
      await waitFor(() =>
        expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: cached }),
      );
      answerPreview = () => HttpResponse.json(ambiguous);
      uploadJson(single);
      await user.click(await screen.findByRole('button', { name: 'Next' }));
      await user.selectOptions(await screen.findByLabelText('Existing entry'), '32');
      expect(chosen()).toHaveTextContent(/Maison · Rhum .*#32/);
      await user.click(next());
      expect(screen.queryByText(/Old name · Gin/)).toBeNull();
      expect(screen.getByText(/Maison · Rhum .*#32/)).toBeInTheDocument();
      await confirmImport();
      await screen.findByText('Cocktail imported successfully!');
      expect(confirmations[0]!.resolutions.bottleOccurrences).toEqual({ 0: pick(32) });
    });

    async function returnWithPreviewSubstitute() {
      const queryClient = await chooseClairin();
      await back();
      answerPreview = () =>
        HttpResponse.json({
          ...singlePreview,
          bottles: [{ ...singlePreview.bottles[0], status: 'matched', existingMatch: maison }],
        });
      await user.click(next());
      await user.click(await screen.findByRole('button', { name: /^Maison/ }));
      expect(list()).toHaveValue('43');
      await user.selectOptions(list(), '32');
      await back();
      return queryClient;
    }

    it.each([true, false])(
      'checks only a substitute missing from the third ambiguous preview (still offered: %s)',
      async (stillOffered) => {
        const client = await returnWithPreviewSubstitute();
        const matches = stillOffered ? candidates : refreshedCandidates;
        answerPreview = () => HttpResponse.json(ambiguousPreview(matches));
        mockApiResponse('get', '/api/bottles', [dorado, clairin, ...matches]);
        const control = captureRequest('get', '/api/bottles');
        await user.click(next());
        const row = await screen.findByRole('button', { name: /^Maison/ });
        await waitFor(() => expect(client.isFetching({ queryKey: qk.bottles })).toBe(0));
        expect(control.count()).toBe(stillOffered ? 0 : 1);
        if (!stillOffered) {
          await waitFor(() => expect(row).toHaveTextContent('Choice required'));
          expect(list()).toHaveValue('');
          expect(next()).toBeDisabled();
          expect(within(list()).queryByRole('option', { name: /#32/ })).toBeNull();
          await user.selectOptions(list(), '31');
        }
        const id = stillOffered ? 32 : 31;
        expect(row).toHaveTextContent('Choice made');
        expect(list()).toHaveValue(String(id));
        await user.click(next());
        expect(screen.getByText(new RegExp('Maison · Rhum .*#' + id))).toBeInTheDocument();
        await confirmImport();
        await screen.findByText('Cocktail imported successfully!');
        expect(confirmations[0]!.resolutions.bottleOccurrences).toEqual({ 0: pick(id) });
      },
    );

    it.each(['rename', 'delete', 'failure'])(
      'keeps the substitute identifiable on two returns to the file (%s)',
      async (change) => {
        const queryClient = await returnWithPreviewSubstitute();
        answerPreview = () => HttpResponse.json(singlePreview);
        const updated = { ...maison, name: 'Renamed' };
        const release =
          change === 'failure'
            ? holdApiResponse('get', '/api/bottles', { error: 'Down' }, 500)
            : holdApiResponse(
                'get',
                '/api/bottles',
                change === 'delete' ? [dorado, clairin] : [dorado, clairin, updated],
              );
        await user.click(next());
        const row = await screen.findByRole('button', { name: /^Maison/ });
        expect.soft(list()).toHaveValue('32');
        expect.soft(chosen()).toHaveTextContent(/Maison · Rhum .*#32/);
        expect.soft(row).toHaveTextContent('Choice made');
        expect.soft(next()).toBeEnabled();
        // The control read is the only evidence that distinguishes deletion from renaming.
        release();
        await waitFor(() => expect(queryClient.isFetching({ queryKey: qk.bottles })).toBe(0));
        if (change === 'delete') {
          await waitFor(() => expect(row).toHaveTextContent('Choice required'));
          expect(next()).toBeDisabled();
          expect(list()).toHaveValue('');
          await user.selectOptions(list(), '42');
        } else if (change === 'failure') {
          await screen.findByText(/Some existing entries could not be loaded/);
          expect(chosen()).toHaveTextContent(/Maison · Rhum .*#32/);
        } else await waitFor(() => expect(chosen()).toHaveTextContent(/Renamed · Rhum .*#32/));
        await user.click(next());
        expect(
          screen.getByText(
            change === 'rename'
              ? /Renamed · Rhum .*#32/
              : change === 'delete'
                ? /Dorado · Rhum .*#42/
                : /Maison · Rhum .*#32/,
          ),
        ).toBeInTheDocument();
        await confirmImport();
        await screen.findByText('Cocktail imported successfully!');
        expect(confirmations[0]!.resolutions.bottleOccurrences).toEqual({
          0: pick(change === 'delete' ? 42 : 32),
        });
      },
    );

    async function choosePreviewCandidate(count: number) {
      const cached = candidates.slice(0, count);
      mockApiResponse('get', '/api/bottles', cached);
      const queryClient = createTestQueryClient();
      render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });
      await waitFor(() =>
        expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: cached }),
      );
      answerPreview = () => HttpResponse.json(ambiguous);
      uploadJson(single);
      await user.click(await screen.findByRole('button', { name: 'Next' }));
      const list = await screen.findByLabelText('Existing entry');
      expect(list).toHaveValue('');
      await user.selectOptions(list, '32');
      return queryClient;
    }

    it.each([0, 1])(
      'keeps a candidate from the preview with %i older cached bottles',
      async (count) => {
        await choosePreviewCandidate(count);
        const list = screen.getByLabelText('Existing entry');
        expect(list).toHaveValue('32');
        expect(within(list).getByRole('option', { name: /#32/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Maison/ })).toHaveTextContent('Choice made');
        await goToConfirmationFromResolve();
        expect(screen.getByText(/Maison .*#32/)).toBeInTheDocument();
        await confirmImport();
        await screen.findByText('Cocktail imported successfully!');
        expect(confirmations[0]!.resolutions.bottleOccurrences).toEqual({
          0: { action: 'use_existing', existingId: 32, explicit: true },
        });
      },
    );

    async function expectLostDuringFailedRead(
      queryClient: ReturnType<typeof createTestQueryClient>,
      id: number,
    ) {
      const option = () =>
        within(screen.getByLabelText('Existing entry')).queryByRole('option', {
          name: new RegExp('#' + id + '$'),
        });
      const release = holdApiResponse('get', '/api/bottles', { error: 'Down' }, 500);
      const pending = queryClient.invalidateQueries({ queryKey: qk.bottles });
      await act(() => new Promise<void>((resolve) => notifyManager.schedule(resolve)));
      expect.soft(option()).toBeNull();
      release();
      await pending;
      await screen.findByText(/Some existing entries could not be loaded/);
      expect(option()).toBeNull();
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    }

    it('keeps the preview choice through an unsuccessful read of an older cache', async () => {
      const queryClient = await choosePreviewCandidate(1);
      mockApiError('get', '/api/bottles', 500, 'Down');
      await act(() => queryClient.invalidateQueries({ queryKey: qk.bottles }));
      await screen.findByText(/Some existing entries could not be loaded/);
      expect(screen.getByLabelText('Existing entry')).toHaveValue('32');
      expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    });

    it('uses the last successful stock even when a failure follows in the same render batch', async () => {
      const queryClient = await choosePreviewCandidate(1);
      expect(screen.getByLabelText('Existing entry')).toHaveValue('32');
      await act(async () => {
        await queryClient.invalidateQueries({ queryKey: qk.bottles });
        mockApiError('get', '/api/bottles', 500, 'Down');
        await queryClient.invalidateQueries({ queryKey: qk.bottles });
      });
      await screen.findByText(/Some existing entries could not be loaded/);
      expect(screen.getByLabelText('Existing entry')).toHaveValue('');
      expect(screen.queryByRole('option', { name: /#32/ })).toBeNull();
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    });

    it.each(['delete', 'move'])(
      'rules out an old preview candidate only after a new successful stock read (%s)',
      async (change) => {
        const queryClient = await choosePreviewCandidate(1);
        expect(screen.getByLabelText('Existing entry')).toHaveValue('32');
        await goToConfirmationFromResolve();
        const stock =
          change === 'delete'
            ? candidates.slice(0, 1)
            : [candidates[0]!, { ...candidates[1]!, category: gin, categoryId: gin.id }];
        mockApiResponse('get', '/api/bottles', stock);
        await act(() => queryClient.invalidateQueries({ queryKey: qk.bottles }));
        await screen.findByRole('button', { name: /Maison .*Choice required/ });
        expectStepFocus('Check the ingredients');
        const list = screen.getByLabelText('Existing entry');
        expect(list).toHaveValue('');
        expect(within(list).queryByRole('option', { name: /#32/ })).toBeNull();
        await expectLostDuringFailedRead(queryClient, 32);
        await user.selectOptions(list, '31');
        await goToConfirmationFromResolve();
        await confirmImport();
        await screen.findByText('Cocktail imported successfully!');
        expect(confirmations).toHaveLength(1);
        expect(confirmations[0]!.resolutions.bottleOccurrences).toEqual({
          0: { action: 'use_existing', existingId: 31, explicit: true },
        });
      },
    );

    async function chooseClairin(batch = false, queryClient = createTestQueryClient()) {
      render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });
      if (batch) {
        answerPreview = (name) =>
          HttpResponse.json(
            name === 'Punch' ? singlePreview : { ...matchedPreview(name), units: [matchedUnit] },
          );
        uploadZip([single, mojito]);
      } else uploadJson(single);
      await user.click(await screen.findByRole('button', { name: 'Next' }));
      await screen.findByRole('button', { name: /^Maison/ });
      await user.click(rowOf(/^Maison/).getByRole('button', { name: 'Use existing' }));
      await user.selectOptions(screen.getByLabelText('Existing entry'), '43');
      return queryClient;
    }

    async function expectReplacement(previousPosts: 0 | 1) {
      expect(screen.getByRole('button', { name: /^Maison/ })).toHaveTextContent('Choice required');
      expect(list()).toHaveValue('');
      expect(within(list()).queryByRole('option', { name: /#43/ })).toBeNull();
      expect(next()).toBeDisabled();
      expect(confirmations).toHaveLength(previousPosts);
      await user.selectOptions(list(), '42');
      expect(chosen()).toHaveTextContent(/Dorado .*#42/);
      await user.click(next());
      expect(screen.getByText(/Dorado .*#42/)).toBeInTheDocument();
      await confirmImport();
      await screen.findByText('Cocktail imported successfully!');
      expect(confirmations.map((c) => c.resolutions.bottleOccurrences)).toEqual([
        ...(previousPosts ? [{ 0: pick(43) }] : []),
        { 0: pick(42) },
      ]);
    }

    it.each([
      { stock: 'move', at: 'row' },
      { stock: 'delete', at: 'row' },
      { stock: 'move', at: 'summary' },
      { stock: 'delete', at: 'summary' },
      { stock: 'delete', at: 'retry' },
      { stock: 'kept', at: 'row' },
      { stock: 'failure', at: 'row' },
    ])(
      'checks stock across a third preview after refusal ($stock at $at)',
      async ({ stock, at }) => {
        const queryClient = await chooseClairin();
        const deleted = stock === 'delete';
        answerConfirm = (name, attempt) => {
          if (attempt > 1) return HttpResponse.json(buildCocktail({ name }), { status: 201 });
          return deleted ? unresolved() : errorResponse(400, wrongCategory);
        };
        await user.click(next());
        await confirmImport();
        const refresh = await screen.findByRole('button', { name: 'Refresh matches' });
        const rows = deleted ? [dorado] : [dorado, stock === 'move' ? moved : clairin];
        const release =
          stock === 'failure'
            ? holdApiResponse('get', '/api/bottles', { error: 'Down' }, 500)
            : holdApiResponse('get', '/api/bottles', rows);
        const control = captureRequest('get', '/api/bottles');
        if (at === 'retry') answerPreview = () => errorResponse(503, 'Down');
        await user.click(refresh);
        await control.url;
        if (at === 'retry') {
          const retry = await screen.findByRole('button', { name: 'Try again' });
          answerPreview = () => HttpResponse.json(singlePreview);
          await user.click(retry);
        } else {
          expect(await screen.findByLabelText('Existing entry')).toHaveValue('43');
          await back();
          await user.click(next());
        }
        expect(await screen.findByLabelText('Existing entry')).toHaveValue('43');
        expect(chosen()).toHaveTextContent(/Clairin .*#43/);
        expect(screen.getByRole('button', { name: /^Maison/ })).toHaveTextContent('Choice made');
        if (at === 'summary') {
          await user.click(next());
          expect(screen.getByText(/Clairin .*#43/)).toBeInTheDocument();
        }
        release();
        await waitFor(() => expect(queryClient.isFetching({ queryKey: qk.bottles })).toBe(0));
        await act(() => new Promise<void>((resolve) => notifyManager.schedule(resolve)));
        expect(control.count()).toBe(1);
        if (deleted || stock === 'move') return expectReplacement(1);
        if (stock === 'failure')
          await screen.findByText(/Some existing entries could not be loaded/);
        expect(list()).toHaveValue('43');
        expect(chosen()).toHaveTextContent(/Clairin .*#43/);
        await user.click(next());
        expect(screen.getByText(/Clairin .*#43/)).toBeInTheDocument();
        await confirmImport();
        await screen.findByText('Cocktail imported successfully!');
        expect(confirmations.map((c) => c.resolutions.bottleOccurrences)).toEqual([
          { 0: pick(43) },
          { 0: pick(43) },
        ]);
      },
    );

    it.each([false, true])(
      'checks a stock-only substitute picked while the initial cache refresh is pending (followed by failure: %s)',
      async (fails) => {
        const client = createTestQueryClient();
        client.setQueryData(qk.bottles, { bottles: [dorado, clairin], version: 'v1' });
        const release = holdApiResponse('get', '/api/bottles', [dorado]);
        const initial = captureRequest('get', '/api/bottles');
        await chooseClairin(false, client);
        await initial.url;
        expect(chosen()).toHaveTextContent(/Clairin .*#43/);
        await act(async () => {
          const pending = client.getQueryCache().find({ queryKey: qk.bottles })!.promise;
          release();
          await pending;
          if (fails) {
            mockApiError('get', '/api/bottles', 500, 'Down');
            await client.invalidateQueries({ queryKey: qk.bottles });
          }
        });
        if (fails) await screen.findByText(/Some existing entries could not be loaded/);
        expect(client.getQueryData(qk.bottles)).toMatchObject({ bottles: [dorado] });
        expect(initial.count()).toBe(1);
        await expectReplacement(0);
      },
    );

    const ginDorado = buildBottle({ ...dorado, category: gin, categoryId: gin.id });

    async function chooseInGin() {
      const queryClient = createTestQueryClient();
      render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });
      uploadJson(single);
      await user.click(await screen.findByRole('button', { name: 'Next' }));
      await user.click(await screen.findByRole('button', { name: /^Rhum/ }));
      await user.selectOptions(rowOf(/^Rhum/).getByLabelText('Existing entry'), '11');
      const row = screen.getByRole('button', { name: /^Maison/ });
      if (row.getAttribute('aria-expanded') === 'false') await user.click(row);
      await user.click(rowOf(/^Maison/).getByRole('button', { name: 'Use existing' }));
      await user.selectOptions(rowOf(/^Maison/).getByLabelText('Existing entry'), '43');
      return queryClient;
    }

    it.each([
      { match: 'single', at: 'row' },
      { match: 'single', at: 'summary' },
      { match: 'ambiguous', at: 'row' },
      { match: 'ambiguous', at: 'summary' },
      { match: 'kept', at: 'row' },
    ])(
      'checks the Gin destination after a third preview ($match at $at)',
      async ({ match, at }) => {
        mockApiResponse('get', '/api/bottles', [ginDorado, moved]);
        const client = await chooseInGin();
        const kept = match === 'kept';
        answerConfirm = (name, attempt) => {
          if (attempt > 1) return HttpResponse.json(buildCocktail({ name }), { status: 201 });
          return kept ? errorResponse(503, 'Down') : errorResponse(400, wrongCategory);
        };
        await user.click(next());
        expect(screen.getByText(/Clairin · Gin .*#43/)).toBeInTheDocument();
        await confirmImport();
        const refresh = await screen.findByRole('button', { name: 'Refresh matches' });
        const renamed = { ...clairin, name: 'Maison' };
        const matches = match === 'ambiguous' ? [renamed, maison] : [renamed];
        if (!kept)
          answerPreview = () =>
            HttpResponse.json(
              match === 'ambiguous'
                ? ambiguousPreview(matches)
                : {
                    ...singlePreview,
                    bottles: [
                      { ...singlePreview.bottles[0]!, status: 'matched', existingMatch: renamed },
                    ],
                  },
            );
        const release = holdApiResponse('get', '/api/bottles', [
          ginDorado,
          ...(kept ? [moved] : matches),
        ]);
        const control = captureRequest('get', '/api/bottles');
        await user.click(refresh);
        await control.url;
        expect(await screen.findByLabelText('Existing entry')).toHaveValue('43');
        await back();
        await user.click(next());
        const row = await screen.findByRole('button', { name: /^Maison/ });
        expect(row).toHaveTextContent('Choice made');
        expect(chosen()).toHaveTextContent(/Clairin · Gin .*#43/);
        if (at === 'summary') {
          await user.click(next());
          expect(screen.getByText(/Clairin · Gin .*#43/)).toBeInTheDocument();
        }
        release();
        await waitFor(() => expect(client.isFetching({ queryKey: qk.bottles })).toBe(0));
        await act(() => new Promise<void>((resolve) => notifyManager.schedule(resolve)));
        expect(control.count()).toBe(1);
        expect(confirmations).toHaveLength(1);
        if (!kept) {
          expect(screen.getByRole('button', { name: /^Maison/ })).toHaveTextContent(
            'Choice required',
          );
          expect(list()).toHaveValue('');
          expect(within(list()).queryByRole('option', { name: /Rhum/ })).toBeNull();
          expect(next()).toBeDisabled();
          await user.selectOptions(list(), '42');
        }
        const label = kept ? /Clairin · Gin .*#43/ : /Dorado · Gin .*#42/;
        expect(chosen()).toHaveTextContent(label);
        await user.click(next());
        expect(screen.getByText(label)).toBeInTheDocument();
        await confirmImport();
        await screen.findByText('Cocktail imported successfully!');
        for (const post of confirmations)
          expect(post.resolutions.categories).toEqual({
            rhum: { action: 'use_existing', existingId: 11 },
          });
        expect(confirmations.map((c) => c.resolutions.bottleOccurrences)).toEqual([
          { 0: pick(43) },
          { 0: pick(kept ? 43 : 42) },
        ]);
      },
    );

    it('keeps a substitute in a reassigned category when the original match disappears', async () => {
      const match = buildBottle({ name: 'Maison', category: rhum, id: 44 });
      mockApiResponse('get', '/api/bottles', [match, moved, ginDorado]);
      answerPreview = () =>
        HttpResponse.json({
          ...singlePreview,
          bottles: [
            {
              ...singlePreview.bottles[0],
              status: 'matched',
              existingMatch: match,
            },
          ],
        });
      await chooseInGin();
      answerConfirm = () => errorResponse(503, 'Down');
      await goToConfirmationFromResolve();
      await confirmImport();
      answerPreview = () => HttpResponse.json(singlePreview);
      mockApiResponse('get', '/api/bottles', [moved, ginDorado]);
      await user.click(await screen.findByRole('button', { name: 'Refresh matches' }));
      const refreshed = await screen.findByRole('button', { name: /^Maison/ });
      expect(refreshed).toHaveTextContent('Choice made');
      expect(rowOf(/^Maison/).getByLabelText('Existing entry')).toHaveValue('43');
      await user.click(screen.getByRole('button', { name: /^Rhum/ }));
      await user.selectOptions(rowOf(/^Rhum/).getByLabelText('Existing entry'), '10');
      expect(rowOf(/^Maison/).getByLabelText(/Capacity/)).toHaveValue(700);
    });

    async function holdConfirmation(batch = false) {
      const queryClient = await chooseClairin(batch);
      let finish!: (response: Response) => void;
      const response = new Promise<Response>((resolve) => {
        finish = resolve;
      });
      answerConfirm = (name, attempt) =>
        attempt === 1 ? response : HttpResponse.json(buildCocktail({ name }), { status: 201 });
      await goToConfirmationFromResolve();
      await confirmImport();
      await waitFor(() => expect(confirmations).toHaveLength(1));
      expect(confirmations[0]!.resolutions.bottleOccurrences!['0']?.existingId).toBe(43);
      mockApiResponse('get', '/api/bottles', [dorado]);
      const loadStock = () =>
        act(async () => {
          await queryClient.invalidateQueries({ queryKey: qk.bottles });
          // Wait for the wizard to observe this stock before starting the next read.
          await new Promise<void>((resolve) => notifyManager.schedule(resolve));
        });
      return { queryClient, finish, loadStock };
    }

    it('keeps the submitted summary and advances the batch on success despite a stock change', async () => {
      const { finish, loadStock } = await holdConfirmation(true);
      await loadStock();
      const summary = screen.queryByText(/Clairin .*#43/);
      finish(HttpResponse.json(buildCocktail({ name: 'Punch' }), { status: 201 }));
      expect(summary).not.toBeNull();
      await screen.findByRole('button', { name: /^Rhum/ });
      expect(screen.queryByRole('button', { name: /^Maison/ })).toBeNull();
      await goToConfirmationFromResolve();
      await confirmImport();
      await screen.findByText('Batch import complete');
      expect(confirmations.map((c) => nameOf(c.recipe))).toEqual(['Punch', 'Mojito']);
      expect(confirmations[1]!.resolutions.bottleOccurrences).toEqual({});
    });

    it.each(['pending', 'error', 'retry'])(
      'remembers the loss after a refusal and another failed read (%s)',
      async (phase) => {
        const { queryClient, finish, loadStock } = await holdConfirmation();
        if (phase === 'pending') await loadStock();
        finish(unresolved());
        await screen.findByRole('alert');
        if (phase !== 'pending') await loadStock();
        const release = holdApiResponse('get', '/api/bottles', { error: 'Down' }, 500);
        const retry = phase === 'retry';
        if (retry) void queryClient.invalidateQueries({ queryKey: qk.bottles });
        await user.click(
          screen.getByRole('button', { name: retry ? 'Try again' : 'Refresh matches' }),
        );
        const row = await screen.findByRole('button', { name: /^Maison/ });
        expect.soft(row).toHaveTextContent('Choice required');
        expect.soft(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
        release();
        await screen.findByText(/Some existing entries could not be loaded/);
        expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
        expect(screen.getByLabelText('Existing entry')).toHaveValue('');
        await user.selectOptions(screen.getByLabelText('Existing entry'), '42');
        await goToConfirmationFromResolve();
        await confirmImport();
        await screen.findByText('Cocktail imported successfully!');
        expect(confirmations.map((c) => nameOf(c.recipe))).toEqual(['Punch', 'Punch']);
        expect(confirmations[1]!.resolutions.bottleOccurrences).toEqual({
          0: { action: 'use_existing', existingId: 42, explicit: true },
        });
      },
    );

    it.each(['matched', 'ambiguous'] as const)(
      'does not reoffer an unavailable %s candidate',
      async (status) => {
        const queryClient = await chooseClairin();
        const renamed = { ...clairin, name: 'Maison' };
        const other = { ...renamed, id: 44 };
        answerConfirm = (name, attempt) =>
          attempt === 1
            ? unresolved()
            : HttpResponse.json(buildCocktail({ name }), { status: 201 });
        await goToConfirmationFromResolve();
        await confirmImport();
        answerPreview = () =>
          HttpResponse.json({
            ...singlePreview,
            bottles: [
              {
                ...singlePreview.bottles[0],
                status,
                existingMatch: status === 'matched' ? renamed : null,
                ambiguousMatches: status === 'ambiguous' ? [renamed, other] : undefined,
              },
            ],
          });
        mockApiResponse(
          'get',
          '/api/bottles',
          status === 'matched' ? [dorado] : [dorado, other, moved],
        );
        await user.click(await screen.findByRole('button', { name: 'Refresh matches' }));
        const row = await screen.findByRole('button', { name: /^Maison/ });
        if (row.getAttribute('aria-expanded') === 'false') await user.click(row);
        const list = screen.getByLabelText('Existing entry');
        await waitFor(() => expect(within(list).queryByRole('option', { name: /#43/ })).toBeNull());
        expect(list).toHaveValue('');
        expect(row).toHaveTextContent('Choice required');
        expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
        await expectLostDuringFailedRead(queryClient, 43);
        await user.selectOptions(list, '42');
        await goToConfirmationFromResolve();
        await confirmImport();
        await screen.findByText('Cocktail imported successfully!');
        expect(confirmations.map((c) => c.resolutions.bottleOccurrences!['0']?.existingId)).toEqual(
          [43, 42],
        );
      },
    );

    it('keeps the substitute on a failed read and reopens the row if the next read invalidates the summary', async () => {
      const queryClient = await chooseClairin();
      const refresh = () => act(() => queryClient.invalidateQueries({ queryKey: qk.bottles }));
      mockApiError('get', '/api/bottles', 500, 'Down');
      await refresh();
      expect(
        await screen.findByText(/Some existing entries could not be loaded/),
      ).toBeInTheDocument();
      expect(screen.getByLabelText('Existing entry')).toHaveValue('43');
      await goToConfirmationFromResolve();
      expect(await screen.findByText(/Clairin .*#43/)).toBeInTheDocument();

      mockApiResponse('get', '/api/bottles', [dorado]);
      await refresh();
      expect(
        await screen.findByRole('button', { name: /Maison .*Choice required/ }),
      ).toBeInTheDocument();
      expect(screen.getByLabelText('Existing entry')).toHaveValue('');
      mockApiError('get', '/api/bottles', 500, 'Down');
      await refresh();
      expect(
        await screen.findByText(/Some existing entries could not be loaded/),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
      expect(confirmations).toEqual([]);
    });
  });

  describe('preferred bottles the file puts in another category than their row', () => {
    const rhum = buildCategory({ id: 10, name: 'Rhum' });
    const whisky = buildCategory({ id: 11, name: 'Whisky' });
    const havana = buildBottle({ id: 41, name: 'Havana', category: whisky });
    const namesake = buildBottle({ id: 42, name: 'Havana', category: rhum });
    const clairin = buildBottle({ id: 43, name: 'Clairin', category: rhum });

    /** Two rows of rum that prefer Havana, now a whisky. */
    function previewConflicts(name: string, matches = [namesake]): ImportPreviewResponse {
      return {
        ...matchedPreview(name),
        bottles: [0, 1].map((line) => ({
          ref: buildBottleRef({
            key: `${line}/0`,
            line,
            preferredIndex: 0,
            name: 'Havana',
            conflictingCategoryName: 'Whisky',
          }),
          status: 'ambiguous',
          existingMatch: null,
          ambiguousMatches: matches,
        })),
      };
    }

    beforeEach(() => {
      mockApiResponse('get', '/api/categories', [rhum, whisky]);
      mockApiResponse('get', '/api/bottles', [havana, namesake, clairin]);
      answerPreview = (name) => HttpResponse.json(previewConflicts(name));
    });

    it.each([
      {
        language: 'en',
        next: 'Next',
        row: (line: number) => new RegExp(`Havana · Whisky · Row ${line}, preference 1`),
        reason:
          'The file puts this preferred bottle in “Whisky”, but gives “Rhum” as the category of row 1.',
        action:
          'Use an existing bottle from the category chosen for this row, or remove the preference.',
        use: 'Use existing',
        create: 'Create',
        remove: 'Remove the preference',
        removed: 'This preference will not be imported. The rest of the row is kept.',
        list: 'Existing entry',
        required: 'Choice required',
        made: 'Choice made',
        confirm: 'Confirm import',
        success: 'Cocktail imported successfully!',
      },
      {
        language: 'fr',
        next: 'Suivant',
        row: (line: number) => new RegExp(`Havana · Whisky · Ligne ${line}, préférence 1`),
        reason:
          'Le fichier place cette bouteille préférée dans « Whisky », mais donne « Rhum » comme catégorie de la ligne 1.',
        action:
          'Utilisez une bouteille existante de la catégorie choisie pour cette ligne ou retirez la préférence.',
        use: 'Utiliser existant',
        create: 'Créer',
        remove: 'Retirer la préférence',
        removed: 'Cette préférence ne sera pas importée. Le reste de la ligne est conservé.',
        list: 'Élément existant',
        required: 'Choix requis',
        made: 'Choix effectué',
        confirm: "Confirmer l'import",
        success: 'Cocktail importé avec succès !',
      },
    ])('asks for a choice for each one, from the keyboard, in $language', async (text) => {
      await i18n.changeLanguage(text.language);
      const { container } = render(<ImportCocktailWizard onClose={vi.fn()} />);
      uploadJson(recipe('Daiquiri'));
      await user.click(await screen.findByRole('button', { name: text.next }));
      const first = await screen.findByRole('button', { name: text.row(1) });
      const next = screen.getByRole('button', { name: text.next });

      // Neither action is chosen beforehand, although a namesake is in the category of the row
      expect(screen.getByText(text.reason)).toBeInTheDocument();
      expect(screen.getAllByText(text.action)).toHaveLength(2);
      for (const name of [text.use, text.remove]) {
        for (const button of rowOf(text.row(1)).getAllByRole('button', { name })) {
          expect(button).toHaveAttribute('aria-pressed', 'false');
        }
      }
      expect(rowOf(text.row(1)).queryByRole('button', { name: text.create })).toBeNull();
      expect(first).toHaveTextContent(text.required);
      expect(next).toBeDisabled();
      expect(await axe(container)).toHaveNoViolations();

      // Row 1: another bottle of the category
      first.focus();
      await user.tab();
      expect(rowOf(text.row(1)).getByRole('button', { name: text.use })).toHaveFocus();
      await user.keyboard('{Enter}');
      const list = rowOf(text.row(1)).getByLabelText(text.list);
      expect(list).toHaveValue('');
      expect(within(list).getAllByRole('option', { hidden: true })).toHaveLength(3);
      expect(within(list).queryByRole('option', { name: /#41/ })).toBeNull();
      expect(first).toHaveTextContent(text.required);
      await user.selectOptions(list, '43');
      expect(first).toHaveTextContent(text.made);
      // The choice of a row says nothing of the other one, which names the same bottle
      expect(screen.getByRole('button', { name: text.row(2) })).toHaveTextContent(text.required);
      expect(next).toBeDisabled();

      // Row 2: removed
      list.focus();
      await user.tab();
      expect(screen.getByRole('button', { name: text.row(2) })).toHaveFocus();
      await user.tab();
      await user.tab();
      const remove = rowOf(text.row(2)).getByRole('button', { name: text.remove });
      expect(remove).toHaveFocus();
      await user.keyboard(' ');
      expect(remove).toHaveAttribute('aria-pressed', 'true');
      expect(remove).toHaveFocus();
      expect(screen.getByText(text.removed)).toBeInTheDocument();

      await user.click(next);
      expect(screen.getByText(/#43/).closest('li')).toHaveTextContent(text.row(1));
      await user.click(screen.getByRole('button', { name: text.confirm }));
      expect(await screen.findByText(text.success)).toBeInTheDocument();
      expect(confirmations[0]!.resolutions.bottleOccurrences).toEqual({
        '0/0': { action: 'use_existing', existingId: 43, explicit: true },
        '1/0': { action: 'skip', explicit: true },
      });
    });

    it('asks again once the category of the row is changed, and offers its bottles', async () => {
      render(<ImportCocktailWizard onClose={vi.fn()} />);
      uploadJson(recipe('Daiquiri'));
      await user.click(await screen.findByRole('button', { name: 'Next' }));
      await screen.findByRole('button', { name: /Row 1/ });
      for (const row of [/Row 1/, /Row 2/]) {
        await user.click(rowOf(row).getByRole('button', { name: 'Remove the preference' }));
      }
      expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();

      await user.click(screen.getByRole('button', { name: /^Rhum/ }));
      await user.selectOptions(screen.getByLabelText('Existing entry'), '11');

      expect(screen.getByRole('button', { name: /Row 1/ })).toHaveTextContent('Choice required');
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
      await user.click(rowOf(/Row 1/).getByRole('button', { name: 'Use existing' }));
      const list = rowOf(/Row 1/).getByLabelText('Existing entry');
      expect(list).toHaveValue('');
      expect(within(list).getByRole('option', { name: /#41/ })).toBeInTheDocument();
      expect(within(list).queryByRole('option', { name: /#42|#43/ })).toBeNull();
      // The message still quotes the file, not the category just chosen
      expect(
        rowOf(/Row 1/).getByText(
          'The file puts this preferred bottle in “Whisky”, but gives “Rhum” as the category of row 1.',
        ),
      ).toBeInTheDocument();
    });

    describe.each([
      {
        language: 'en',
        next: 'Next',
        row: /Row 1, preference 1/,
        use: 'Use existing',
        remove: 'Remove the preference',
        choose:
          'Use an existing bottle from the category chosen for this row, or remove the preference.',
        unknown: 'The bottle list for the category selected for this row is currently unavailable.',
        none: 'The category chosen for this row has no bottle in stock: the preference can only be removed.',
        failed: 'Some existing entries could not be loaded: they are missing from the lists.',
        list: 'Existing entry',
      },
      {
        language: 'fr',
        next: 'Suivant',
        row: /Ligne 1, préférence 1/,
        use: 'Utiliser existant',
        remove: 'Retirer la préférence',
        choose:
          'Utilisez une bouteille existante de la catégorie choisie pour cette ligne ou retirez la préférence.',
        unknown:
          'La liste des bouteilles de la catégorie choisie pour cette ligne n’est pas disponible pour le moment.',
        none: 'La catégorie choisie pour cette ligne n’a aucune bouteille en stock : la préférence ne peut qu’être retirée.',
        failed:
          "Certains éléments existants n'ont pas pu être chargés : ils manquent dans les listes.",
        list: 'Élément existant',
      },
    ])('without a bottle to offer, in $language', (text) => {
      beforeEach(async () => {
        await i18n.changeLanguage(text.language);
        answerPreview = (name) => HttpResponse.json(previewConflicts(name, []));
      });

      async function openChoices(queryClient = createTestQueryClient()) {
        render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });
        uploadJson(recipe('Daiquiri'));
        await user.click(await screen.findByRole('button', { name: text.next }));
        await screen.findByRole('button', { name: text.row });
      }

      /** Exactly one of the three pieces of advice, and no action chosen nor allowed by it. */
      function expectAdvice(shown: string) {
        for (const advice of [text.choose, text.unknown, text.none]) {
          expect(rowOf(text.row).queryAllByText(advice)).toHaveLength(advice === shown ? 1 : 0);
        }
        const use = rowOf(text.row).getByRole('button', { name: text.use });
        expect(use.hasAttribute('disabled')).toBe(shown !== text.choose);
        for (const button of [use, rowOf(text.row).getByRole('button', { name: text.remove })]) {
          expect(button).toHaveAttribute('aria-pressed', 'false');
        }
        expect(screen.getByRole('button', { name: text.next })).toBeDisabled();
      }

      it('says so only once the stock is known to have none', async () => {
        mockApiResponse('get', '/api/bottles', [havana]);
        await openChoices();
        await waitFor(() => expectAdvice(text.none));
        expect(screen.queryByText(text.failed)).toBeNull();
      });

      it('stays neutral while the bottles load, then offers the one that arrives', async () => {
        const release = holdApiResponse('get', '/api/bottles', [havana, clairin]);
        await openChoices();
        expectAdvice(text.unknown);

        release();
        await waitFor(() => expectAdvice(text.choose));
        await user.click(rowOf(text.row).getByRole('button', { name: text.use }));
        const list = rowOf(text.row).getByLabelText(text.list);
        expect(list).toHaveValue('');
        expect(within(list).getByRole('option', { name: /#43/ })).toBeInTheDocument();
      });

      it('stays neutral when the bottles cannot be loaded, next to the error', async () => {
        mockApiError('get', '/api/bottles', 500, 'Down');
        await openChoices();
        expect(await screen.findByText(text.failed)).toBeInTheDocument();
        expectAdvice(text.unknown);
        // The preference can still be removed by hand
        await user.click(rowOf(text.row).getByRole('button', { name: text.remove }));
        expect(rowOf(text.row).getByRole('button', { name: text.remove })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
      });

      it('does not trust an empty category of the cache during a refresh, nor after it fails', async () => {
        const queryClient = createTestQueryClient();
        mockApiResponse('get', '/api/bottles', [havana]);
        await openChoices(queryClient);
        await waitFor(() => expectAdvice(text.none));

        const refresh = () =>
          act(() => void queryClient.invalidateQueries({ queryKey: qk.bottles }));
        const release = holdApiResponse('get', '/api/bottles', { error: 'Down' }, 500);
        refresh();
        await waitFor(() => expectAdvice(text.unknown));
        release();
        expect(await screen.findByText(text.failed)).toBeInTheDocument();
        expectAdvice(text.unknown);

        mockApiResponse('get', '/api/bottles', [havana, clairin]);
        refresh();
        await waitFor(() => expectAdvice(text.choose));
        expect(screen.queryByText(text.failed)).toBeNull();
      });
    });

    /** Uses Clairin on row 1, removes the preference of row 2, and stops at the summary. */
    async function settleBothRows(queryClient = createTestQueryClient()) {
      render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });
      uploadJson(recipe('Daiquiri'));
      await user.click(await screen.findByRole('button', { name: 'Next' }));
      await screen.findByRole('button', { name: /Row 1/ });
      await user.click(rowOf(/Row 1/).getByRole('button', { name: 'Use existing' }));
      await user.selectOptions(rowOf(/Row 1/).getByLabelText('Existing entry'), '43');
      await user.click(rowOf(/Row 2/).getByRole('button', { name: 'Remove the preference' }));
      await goToConfirmationFromResolve();
      await screen.findByRole('button', { name: 'Confirm import' });
    }

    /** Clairin leaves the category of the rows: the next request for the bottles says so. */
    function moveClairin() {
      mockApiResponse('get', '/api/bottles', [
        havana,
        namesake,
        { ...clairin, category: whisky, categoryId: whisky.id },
      ]);
    }

    function expectOnlyRow1Open() {
      expect(screen.getByRole('button', { name: /Row 1/ })).toHaveTextContent('Choice required');
      expect(rowOf(/Row 1/).queryByRole('option', { name: /#43/ })).toBeNull();
      expect(screen.getByRole('button', { name: /Row 2/ })).toHaveTextContent('Choice made');
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    }

    it('asks again, after a refresh, for a bottle that has moved since the preview', async () => {
      // The answer of the server to a bottle outside the category: a message, no details
      const message = 'Each bottle must belong to the category chosen for its recipe line.';
      answerConfirm = () => {
        moveClairin();
        return errorResponse(400, message);
      };
      await settleBothRows();
      await confirmImport();

      const alert = await screen.findByRole('alert');
      expect(within(alert).getByText(message)).toBeInTheDocument();
      expect(within(alert).queryByRole('listitem')).toBeNull();
      expect(confirmations[0]!.resolutions.bottleOccurrences).toMatchObject({
        '0/0': { existingId: 43, explicit: true },
      });
      await user.click(screen.getByRole('button', { name: 'Refresh matches' }));

      await waitFor(expectOnlyRow1Open);
      await user.click(rowOf(/Row 1/).getByRole('button', { name: 'Use existing' }));
      await user.selectOptions(rowOf(/Row 1/).getByLabelText('Existing entry'), '42');
      answerConfirm = (name) => HttpResponse.json(buildCocktail({ name }));
      await goToConfirmationFromResolve();
      await confirmImport();
      expect(await screen.findByText('Cocktail imported successfully!')).toBeInTheDocument();
      expect(confirmations[1]!.resolutions.bottleOccurrences).toEqual({
        '0/0': { action: 'use_existing', existingId: 42, explicit: true },
        '1/0': { action: 'skip', explicit: true },
      });
    });

    it('asks again without submitting a preference lost at the idle summary', async () => {
      const queryClient = createTestQueryClient();
      await settleBothRows(queryClient);
      moveClairin();
      await act(() => queryClient.invalidateQueries({ queryKey: qk.bottles }));
      await waitFor(expectOnlyRow1Open);
      expectStepFocus('Check the ingredients');
      expect(confirmations).toHaveLength(0);
    });

    it('names a refused preference even if the stock changed during confirmation', async () => {
      const queryClient = createTestQueryClient();
      await settleBothRows(queryClient);
      const path = '/api/cocktails/import/confirm';
      const release = holdApiResponse(
        'post',
        path,
        {
          error: 'Refused',
          details: [{ line: 0, preferredIndex: 0, name: 'Havana' }],
        },
        400,
      );
      const post = captureRequest('post', path);
      await confirmImport();
      expect(await post.body).toMatchObject({
        resolutions: {
          bottleOccurrences: {
            '0/0': { action: 'use_existing', existingId: 43, explicit: true },
            '1/0': { action: 'skip', explicit: true },
          },
        },
      });
      moveClairin();
      await act(() => queryClient.invalidateQueries({ queryKey: qk.bottles }));
      expect(screen.getByText(/#43/)).toBeInTheDocument();
      release();

      expect(within(await screen.findByRole('alert')).getByRole('listitem')).toHaveTextContent(
        'Row 1, preference 1: remove the preference for “Havana” or choose an existing bottle instead',
      );
      await user.click(screen.getByRole('button', { name: 'Try again' }));
      await screen.findByRole('button', { name: /Row 1/ });
      expectOnlyRow1Open();
      expect(post.count()).toBe(1);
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
    const writes = captureRequest('post', '/api/cocktails/import/confirm');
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
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await doubleClickNext('Confirm · Importing 1 of 2: Mojito', writes, 0);
    await confirmImport();
    const capacity = await screen.findByLabelText(/Capacity/);
    await user.clear(capacity);
    await user.type(capacity, '800');
    const second = 'Confirm · Importing 2 of 2: Punch';
    await doubleClickNext(second, writes, 1);
    await confirmImport();
    await user.click(await screen.findByRole('button', { name: 'Refresh matches' }));
    expect(await screen.findByLabelText(/Capacity/)).toHaveValue(800);
    await doubleClickNext(second, writes, 2);
    await confirmImport();
    expect(await screen.findByText('Batch import complete')).toBeInTheDocument();
    expect(writes.count()).toBe(3);
    expect(confirmations.map(({ recipe }) => nameOf(recipe))).toEqual(['Mojito', 'Punch', 'Punch']);
    expect(confirmations[0]!.resolutions.categories).toEqual({
      rhum: { action: 'use_existing', existingId: 10 },
    });
    expect(confirmations[1]!.resolutions.bottleOccurrences).toMatchObject({ 0: { existingId: 1 } });
    expect(confirmations[2]!.resolutions.bottleOccurrences).toMatchObject({
      0: { existingId: 2 },
      1: { data: { capacityMl: 800 } },
    });
  });

  describe('refreshing an automatic bottle match in a batch', () => {
    const stock = [buildBottle({ id: 1, name: 'Maison', category: rhum })];
    const namesake = buildBottle({ id: 2, name: 'Maison', category: rhum });
    const names = ['Maison', 'Reserve'];
    const punch = punchWithBottles('Cane', names);
    const preview: ImportPreviewResponse = {
      ...matchedPreview('Punch'),
      units: [matchedUnit],
      categories: [
        { ref: buildCategoryRef({ name: 'Cane' }), status: 'missing', existingMatch: null },
      ],
      bottles: names.map((name, line) => ({
        ref: buildBottleRef({ name, categoryName: 'Cane', key: String(line), line }),
        status: 'missing',
        existingMatch: null,
      })),
    };
    const resolveStep = 'Check the ingredients · Importing 2 of 2: Punch';
    const summaryStep = 'Confirm · Importing 2 of 2: Punch';
    const confirmPath = '/api/cocktails/import/confirm';

    async function tabTo(control: HTMLElement) {
      for (let tabs = 0; document.activeElement !== control && tabs < 40; tabs++) await user.tab();
      expect(control).toHaveFocus();
    }

    async function press(control: HTMLElement, keys = '{Enter}') {
      await tabTo(control);
      await user.keyboard(keys);
    }

    async function refreshPunch(fresh = [...stock, namesake]) {
      const queryClient = createTestQueryClient();
      mockApiResponse('get', '/api/units', [cl]);
      mockApiResponse('get', '/api/bottles', stock);
      answerPreview = (name) =>
        HttpResponse.json(
          name === 'Punch' ? preview : { ...matchedPreview(name), units: [matchedUnit] },
        );
      answerConfirm = (name, attempt) =>
        attempt === 2
          ? errorResponse(400, 'Stale stock')
          : HttpResponse.json(buildCocktail({ id: 99 + attempt, name }), { status: 201 });
      const posts = captureRequest('post', confirmPath);
      render(<ImportCocktailWizard onClose={vi.fn()} />, { queryClient });
      const dialog = screen.getByRole('dialog');
      uploadZip([mojito, punch]);
      await screen.findByText(/^.+ cocktails found in ZIP$/);
      await goToConfirmation();
      await confirmImport();

      await screen.findByRole('button', { name: /^Maison .*To create/ });
      expectStepFocus(resolveStep);
      const useCategory = rowOf(/^Cane/).getByRole('button', { name: 'Use existing' });
      await press(useCategory);
      expect(useCategory).toHaveFocus();
      const matched = screen.getByRole('button', { name: /^Maison .*Match found/ });
      await press(matched);
      expect(matched).toHaveAttribute('aria-expanded', 'false');
      await press(screen.getByLabelText(/Capacity/), '800');
      await press(screen.getByRole('button', { name: 'Next' }));
      expectStepFocus(summaryStep);
      await press(screen.getByRole('button', { name: 'Confirm import' }));
      const refresh = await screen.findByRole('button', { name: 'Refresh matches' });
      expectStepFocus('Import error · Importing 2 of 2: Punch');
      expect(confirmations.map(({ recipe }) => recipe)).toEqual([mojito, punch]);
      const refused = confirmations[1]!;
      expect(refused.resolutions.categories).toEqual({
        cane: { action: 'use_existing', existingId: 10 },
      });
      expect(refused.resolutions.bottleOccurrences).toEqual({
        0: { action: 'use_existing', existingId: 1 },
        1: {
          action: 'create',
          explicit: true,
          data: { name: 'Reserve', categoryName: 'Cane', capacityMl: 800, remainingPercent: 100 },
        },
      });

      const releaseStock = holdApiResponse('get', '/api/bottles', fresh);
      const releasePreview = holdApiResponse('post', '/api/cocktails/import/preview', preview);
      const get = captureRequest('get', '/api/bottles');
      const renewed = captureRequest('post', '/api/cocktails/import/preview');
      const third = captureRequest('post', confirmPath);
      await press(refresh);
      await get.url;
      expect(await renewed.body).toEqual(punch);

      async function deliverStock() {
        releaseStock();
        await waitFor(() =>
          expect(queryClient.getQueryData(qk.bottles)).toMatchObject({ bottles: fresh }),
        );
        await act(() => new Promise<void>((resolve) => notifyManager.schedule(resolve)));
        expect([get.count(), renewed.count()]).toEqual([1, 1]);
        expect(screen.getByRole('dialog')).toBe(dialog);
      }

      async function reachSummary() {
        releasePreview();
        await press(await screen.findByRole('button', { name: 'Next' }));
        expectStepFocus(summaryStep);
        expect(queryClient.isMutating()).toBe(0);
        expect(queryClient.isFetching({ queryKey: qk.bottles })).toBe(1);
        await tabTo(screen.getByRole('button', { name: 'Confirm import' }));
        return screen.getByText(/Maison .*#1/);
      }

      return { posts, third, refused, releasePreview, deliverStock, reachSummary };
    }

    async function expectBatchSuccess() {
      await screen.findByText('2 of 2 imported successfully');
      expectStepFocus('Batch import complete');
      const mojitoRow = screen.getByText('Mojito').closest('li')!;
      expect(within(mojitoRow).getByRole('link', { name: 'Edit' })).toHaveAttribute(
        'href',
        '/admin/cocktails/100',
      );
      expect(screen.getByText('Punch')).toBeInTheDocument();
    }

    it.each([
      { order: 'stock first', existingId: 2 },
      { order: 'idle summary', existingId: 1 },
      { order: 'idle summary', existingId: 2 },
    ])('requires an explicit choice of #$existingId ($order)', async ({ order, existingId }) => {
      const { posts, third, refused, releasePreview, deliverStock, reachSummary } =
        await refreshPunch();
      if (order === 'idle summary') {
        const automatic = await reachSummary();
        await deliverStock();
        expect(automatic).not.toBeInTheDocument();
      } else {
        await deliverStock();
        releasePreview();
        await screen.findByRole('button', { name: /^Maison/ });
      }
      expect(screen.getByRole('region')).toHaveAccessibleName(resolveStep);
      expectStepFocus(resolveStep);
      const row = screen.getByRole('button', { name: /^Maison .*Choice required/ });
      expect(screen.getByRole('status')).toHaveTextContent('1 dependency to resolve');
      await tabTo(row);
      await user.tab({ shift: true });
      expect(rowOf(/^Cane/).getByLabelText('Existing entry')).toHaveFocus();
      await user.tab();
      expect(row).toHaveFocus();
      if (row.getAttribute('aria-expanded') === 'false') await user.keyboard('{Enter}');
      expect(rowOf(/^Cane/).getByLabelText('Existing entry')).toHaveValue('10');
      const maison = rowOf(/^Maison/).getByLabelText('Existing entry');
      expect(maison).toHaveValue('');
      for (const id of [1, 2]) {
        expect(
          within(maison).getByRole('option', { name: new RegExp(`Maison .*#${id}$`) }),
        ).toHaveValue(String(id));
      }
      expect(screen.getByLabelText(/Capacity/)).toHaveValue(800);
      const next = screen.getByRole('button', { name: 'Next' });
      expect(next).toBeDisabled();
      expect(posts.count()).toBe(2);

      await tabTo(maison);
      await user.selectOptions(maison, String(existingId));
      expect(maison).toHaveValue(String(existingId));
      await press(next);
      expectStepFocus(summaryStep);
      expect(screen.getByText(new RegExp(`Maison .*#${existingId}$`))).toBeInTheDocument();
      expect(posts.count()).toBe(2);
      await press(screen.getByRole('button', { name: 'Confirm import' }));
      const expected = structuredClone(refused);
      expected.resolutions.bottleOccurrences!['0'] = {
        action: 'use_existing',
        existingId,
        explicit: true,
      };
      expect(await third.body).toEqual(expected);
      await expectBatchSuccess();
      expect(posts.count()).toBe(3);
    });

    it('returns to the required choice in French before another click', async () => {
      const { posts, releasePreview, deliverStock } = await refreshPunch();
      releasePreview();
      await screen.findByRole('button', { name: 'Next' });
      await act(() => i18n.changeLanguage('fr'));
      await user.click(await screen.findByRole('button', { name: 'Suivant' }));
      expectStepFocus('Confirmer · Import 2 sur 2 : Punch');
      expect(screen.getByText(/Maison .*#1/)).toBeInTheDocument();
      await deliverStock();
      expectStepFocus('Vérifier les ingrédients · Import 2 sur 2 : Punch');
      const row = screen.getByRole('button', { name: /^Maison .*Choix requis/ });
      if (row.getAttribute('aria-expanded') === 'false') await user.click(row);
      expect(rowOf(/^Maison/).getByLabelText('Élément existant')).toHaveValue('');
      expect(screen.getByRole('button', { name: 'Suivant' })).toBeDisabled();
      expect(posts.count()).toBe(2);
    });

    it('preserves focus and typing when the stock arrives on the same step', async () => {
      const { releasePreview, deliverStock } = await refreshPunch();
      releasePreview();
      const capacity = await screen.findByLabelText(/Capacity/);
      await user.clear(capacity);
      await user.keyboard('81');
      await deliverStock();
      expect(capacity).toHaveFocus();
      await user.keyboard('5');
      expect(capacity).toHaveValue(815);
      expect(screen.getByRole('button', { name: /^Maison .*Choice required/ })).toBeInTheDocument();
    });

    describe.each([
      {
        replacement: 'another bottle',
        fresh: [namesake],
        choice: { en: 'Use existing', fr: 'Utiliser existant' },
        chosen: { action: 'use_existing', existingId: 2, explicit: true } as const,
        summary: /^Maison .*#2$/,
      },
      {
        replacement: 'a creation',
        fresh: [],
        choice: { en: 'Create', fr: 'Créer' },
        chosen: {
          action: 'create',
          explicit: true,
          data: { name: 'Maison', categoryName: 'Cane', capacityMl: 700, remainingPercent: 100 },
        } as const,
        summary: /^Maison · Cane · /,
      },
    ])('when $replacement replaces the match', ({ fresh, choice, chosen, summary }) => {
      const texts = {
        en: {
          next: 'Next',
          confirm: 'Confirm import',
          resolveStep,
          summaryStep,
          required: /^Maison .*Choice required/,
          unresolved: '1 dependency to resolve',
          existing: 'Existing entry',
          capacity: /Capacity/,
        },
        fr: {
          next: 'Suivant',
          confirm: "Confirmer l'import",
          resolveStep: 'Vérifier les ingrédients · Import 2 sur 2 : Punch',
          summaryStep: 'Confirmer · Import 2 sur 2 : Punch',
          required: /^Maison .*Choix requis/,
          unresolved: '1 dépendance à résoudre',
          existing: 'Élément existant',
          capacity: /Contenance/,
        },
      };

      it.each([
        { language: 'en', device: 'keyboard' },
        { language: 'en', device: 'mouse' },
        { language: 'fr', device: 'keyboard' },
        { language: 'fr', device: 'mouse' },
      ] as const)('requires a choice ($language, $device)', async ({ language, device }) => {
        const text = texts[language];
        const activate = (control: HTMLElement) =>
          device === 'keyboard' ? press(control) : user.click(control);
        const { posts, third, refused, releasePreview, deliverStock } = await refreshPunch(fresh);
        releasePreview();
        await screen.findByRole('button', { name: 'Next' });
        await act(() => i18n.changeLanguage(language));
        await activate(screen.getByRole('button', { name: text.next }));
        expectStepFocus(text.summaryStep);
        const replaced = screen.getByText(/^Maison .*#1$/);
        await tabTo(screen.getByRole('button', { name: text.confirm }));

        await deliverStock();
        expect(replaced).not.toBeInTheDocument();
        expectStepFocus(text.resolveStep);
        const header = screen.getByRole('button', { name: text.required });
        const next = screen.getByRole('button', { name: text.next });
        const expectRequired = () => {
          expect(header).toHaveAccessibleName(text.required);
          expect(screen.getByRole('status')).toHaveTextContent(text.unresolved);
          expect(next).toBeDisabled();
          expect(posts.count()).toBe(2);
        };
        expectRequired();

        // Folding, unfolding or another row settles nothing
        await activate(header);
        expectRequired();
        if (header.getAttribute('aria-expanded') === 'false') await activate(header);
        const row = rowOf(/^Maison/);
        for (const button of row.getAllByRole('button').slice(1)) {
          expect(button).toHaveAttribute('aria-pressed', 'false');
        }
        expect(row.queryByLabelText(text.existing)).not.toBeInTheDocument();
        expect(rowOf(/^Cane/).getByLabelText(text.existing)).toHaveValue('10');
        const capacity = rowOf(/^Reserve/).getByLabelText(text.capacity);
        expect(capacity).toHaveValue(800);
        for (const value of ['900', '800']) {
          await user.clear(capacity);
          await user.type(capacity, value);
          expectRequired();
        }

        await activate(row.getByRole('button', { name: choice[language] }));
        expect(header).not.toHaveAccessibleName(text.required);
        expect(next).toBeEnabled();
        await activate(next);
        expectStepFocus(text.summaryStep);
        expect(screen.getByText(summary)).toBeInTheDocument();
        expect(posts.count()).toBe(2);
        await activate(screen.getByRole('button', { name: text.confirm }));
        const expected = structuredClone(refused);
        expected.resolutions.bottleOccurrences!['0'] = chosen;
        expect(await third.body).toEqual(expected);
        await act(() => i18n.changeLanguage('en'));
        await expectBatchSuccess();
        expect(posts.count()).toBe(3);
      });
    });

    it.each([
      { fresh: 'only #1', bottles: stock },
      {
        fresh: '#1 and an unrelated bottle',
        bottles: [...stock, buildBottle({ id: 2, name: 'Other', category: rhum })],
      },
    ])('keeps an unchanged match without making it explicit ($fresh)', async ({ bottles }) => {
      const { posts, third, refused, deliverStock, reachSummary } = await refreshPunch(bottles);
      const automatic = await reachSummary();
      await deliverStock();
      expect(automatic).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Confirm import' })).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(await third.body).toEqual(refused);
      await expectBatchSuccess();
      expect(posts.count()).toBe(3);
    });

    it.each([
      { status: 400, stockRead: 'both', fresh: undefined, match: 'Choice required' },
      { status: 201, stockRead: 'both', fresh: undefined, match: '' },
      { status: 400, stockRead: 'only #2', fresh: [namesake], match: 'Match found' },
      { status: 201, stockRead: 'only #2', fresh: [namesake], match: '' },
      { status: 400, stockRead: 'none', fresh: [], match: 'To create' },
      { status: 201, stockRead: 'none', fresh: [], match: '' },
    ])('keeps the submitted summary until the response ($status, $stockRead)', async (test) => {
      const { status, fresh, match } = test;
      const { posts, third, refused, deliverStock, reachSummary } = await refreshPunch(fresh);
      let finish!: (response: Response) => void;
      const response = new Promise<Response>((resolve) => {
        finish = resolve;
      });
      answerConfirm = () => response;
      await reachSummary();
      const lines = () => screen.getAllByRole('listitem').map((item) => item.textContent);
      const submitted = lines();
      await user.keyboard('{Enter}');
      expect(await third.body).toEqual(refused);
      await waitFor(() => expect(confirmations).toHaveLength(3));
      await deliverStock();
      expectStepFocus('Importing 2 of 2: Punch');
      expect(lines()).toEqual(submitted);
      expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
      expect(screen.getByRole('button', { busy: true, name: /Importing/ })).toBeDisabled();
      expect(posts.count()).toBe(3);
      if (status === 400) {
        finish(errorResponse(status, 'Stale stock'));
        await press(await screen.findByRole('button', { name: 'Try again' }));
        expectStepFocus(resolveStep);
        expect(screen.getByRole('button', { name: /^Maison / })).toHaveTextContent(match);
        expect(rowOf(/^Reserve/).getByLabelText(/Capacity/)).toHaveValue(800);
        // A refusal shows the new proposal here: only an ambiguous one blocks, as before
        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Next' }).disabled).toBe(
          match === 'Choice required',
        );
      } else {
        finish(HttpResponse.json(buildCocktail({ name: 'Punch' }), { status }));
        await expectBatchSuccess();
      }
      expect(posts.count()).toBe(3);
    });
  });

  it('rechecks completeness on confirmation even if the summary was already displayed', async () => {
    answerPreview = () => HttpResponse.json(bottleToCreatePreview);
    const posts = captureRequest('post', '/api/cocktails/import/confirm');
    render(<ImportCocktailWizard onClose={vi.fn()} />);
    uploadJson(recipe('Daiquiri'));
    await goToConfirmation();
    expectStepFocus('Confirm');
    // Isolate the last check from the automatic return that normally removes the button.
    vi.spyOn(importResolutions, 'countIncompleteResolutions').mockReturnValueOnce(1);
    await confirmImport();
    expect(posts.count()).toBe(0);
    expectStepFocus('Check the ingredients');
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
    expectStepFocus('Import error');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expectStepFocus('Choose a file');

    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expectStepFocus('Choose a file');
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
    expectStepFocus('Check the ingredients');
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
    expectStepFocus('Check the ingredients');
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

  const variants = ['matched', 'missing'] as const;
  describe.each(variants)('separating destinations (%s)', (variant) => {
    const matched = variant === 'matched';
    const expectBadge = (
      header: HTMLElement,
      dotClass: string,
      badgeClasses: string[],
      label: string,
    ) => {
      expect(header.querySelector('span[aria-hidden="true"]')).toHaveClass(dotClass);
      expect(within(header).getByText(label)).toHaveClass(...badgeClasses);
    };

    function expectPending(header: HTMLElement) {
      const second = within(header.parentElement!);
      expectBadge(header, 'bg-danger', ['bg-danger/10', 'text-danger'], 'Choice required');
      expect(second.queryByRole('button', { pressed: true })).toBeNull();
      expect(second.queryByLabelText('Existing entry')).toBeNull();
      expect(second.queryByLabelText(/Capacity/)).toBeNull();
      expect(screen.getByRole('status')).toHaveTextContent('1 dependency to resolve');
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    }

    async function confirmSecond(existingId: number, first: EntityResolutionAction) {
      const second = rowOf(/^Maison · Sirop/);
      if (matched) expect(second.getByLabelText('Existing entry')).toHaveValue(String(existingId));
      else expect(second.getByLabelText(/Capacity/)).toHaveValue(700);
      expect(screen.getByRole('status')).toHaveTextContent('All dependencies are resolved');
      expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
      await goToConfirmationFromResolve();
      const summary = screen.getByText('Maison · Sirop · Row 2');
      const creations = first.action === 'create' ? 2 : 1;
      expect(summary.closest('section')).toHaveTextContent(
        matched ? 'Existing entities used' : `Entities to create (${creations})`,
      );
      if (matched)
        expect(summary.closest('li')).toHaveTextContent(
          new RegExp('Maison · Sirop .*#' + existingId + '$'),
        );
      await confirmImport();
      await screen.findByText('Cocktail imported successfully!');
      expect(confirmations).toHaveLength(1);
      const expected = matched
        ? { action: 'use_existing', existingId, explicit: true }
        : {
            action: 'create',
            explicit: true,
            data: { name: 'Maison', categoryName: 'Sirop', capacityMl: 700, remainingPercent: 100 },
          };
      expect(confirmations[0]!.resolutions.bottleOccurrences).toEqual({ 0: first, 1: expected });
      return confirmations[0]!;
    }

    async function shareCreation(initialMatch = matched) {
      const rhum = buildCategory({ id: 10, name: 'Rhum', type: 'SPIRIT' });
      const sirop = buildCategory({ id: 20, name: 'Sirop', type: 'SYRUP' });
      const maisonRhum = buildBottle({ id: 101, name: 'Maison', category: rhum, categoryId: 10 });
      const maisonSirop = buildBottle({
        id: 201,
        name: 'Maison',
        category: sirop,
        categoryId: 20,
      });
      const canneSirop = buildBottle({ id: 202, name: 'Canne', category: sirop, categoryId: 20 });
      mockApiResponse('get', '/api/categories', [rhum, sirop]);
      mockApiResponse(
        'get',
        '/api/bottles',
        initialMatch ? [maisonRhum, maisonSirop, canneSirop] : [maisonRhum, canneSirop],
      );
      const preview: ImportPreviewResponse = {
        cocktail: { name: 'Punch', description: null, tags: [], alreadyExists: false },
        units: [matchedUnit],
        categories: [
          { ref: buildCategoryRef({ name: 'Rhum' }), existingMatch: rhum, status: 'matched' },
          {
            ref: buildCategoryRef({ name: 'Sirop', type: 'SYRUP' }),
            existingMatch: sirop,
            status: 'matched',
          },
        ],
        bottles: [
          {
            ref: buildBottleRef({ key: '0', line: 0, name: 'Maison', categoryName: 'Rhum' }),
            existingMatch: maisonRhum,
            status: 'matched',
          },
          {
            ref: buildBottleRef({
              key: '1',
              line: 1,
              name: 'Maison',
              categoryName: 'Sirop',
              categoryType: 'SYRUP',
            }),
            existingMatch: initialMatch ? maisonSirop : null,
            status: initialMatch ? 'matched' : 'missing',
          },
        ],
        ingredients: [],
        negativeQuantities: [],
      };
      answerPreview = () => HttpResponse.json(preview);
      const file = recipe('Punch');
      file.cocktail.ingredients = [rhum, sirop].map(({ name, type }, position) => ({
        sourceType: 'BOTTLE',
        sourceName: 'Maison',
        sourceDetail: { categoryName: name, categoryType: type, categoryNameTranslations: null },
        position,
        quantity: 3,
        unit,
      }));

      render(<ImportCocktailWizard onClose={vi.fn()} />);
      uploadJson(file);
      await user.click(await screen.findByRole('button', { name: 'Next' }));

      // Reassign Rhum -> Sirop so both Maison occurrences become ambiguous
      const rhumHeader = await screen.findByRole('button', { name: /^Rhum/ });
      await user.click(rhumHeader);
      await user.selectOptions(
        within(rhumHeader.parentElement!).getByLabelText('Existing entry'),
        '20',
      );

      const maison1Header = screen.getByRole('button', { name: /^Maison · Rhum · Row 1/ });
      const maison2Header = screen.getByRole('button', { name: /^Maison · Sirop · Row 2/ });
      if (maison1Header.getAttribute('aria-expanded') === 'false') await user.click(maison1Header);
      await user.click(
        within(maison1Header.parentElement!).getByRole('button', { name: 'Create' }),
      );
      if (maison2Header.getAttribute('aria-expanded') === 'false') await user.click(maison2Header);
      await user.click(
        within(maison2Header.parentElement!).getByRole('button', {
          name: /Reuse new bottle from/,
        }),
      );

      expectBadge(maison2Header, 'bg-info', ['bg-info/10', 'text-info'], 'Choice made');
      expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
      return { maison1Header, maison2Header, preview, file };
    }

    async function separateDestinations(mode: 'open' | 'folded' | 'move second' = 'open') {
      const folded = mode === 'folded';
      const changeSecond = mode === 'move second';
      const { maison1Header, maison2Header } = await shareCreation();

      if (folded) await user.click(maison2Header);
      expect(maison2Header).toHaveAttribute('aria-expanded', folded ? 'false' : 'true');

      // Separate the destinations by changing either category.
      if (changeSecond) await user.click(screen.getByRole('button', { name: /^Sirop/ }));
      const destination = rowOf(changeSecond ? /^Sirop/ : /^Rhum/).getByLabelText('Existing entry');
      await user.selectOptions(destination, '10');

      expect(maison2Header).toHaveAttribute('aria-expanded', folded ? 'false' : 'true');
      expectBadge(maison2Header, 'bg-danger', ['bg-danger/10', 'text-danger'], 'Choice required');
      expect(screen.getByRole('status')).toHaveTextContent('1 dependency to resolve');
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

      return {
        maison1Header,
        maison2Header,
        second: within(maison2Header.parentElement!),
        destination,
      };
    }

    async function previewAgain(siropId: number) {
      const { preview, file } = await shareCreation(true);
      await user.click(screen.getByRole('button', { name: 'Back' }));
      // The GET cache still knows #201 under #20. Only the new preview knows
      // whether Sirop now names a different category or just a different bottle.
      const category = buildCategory({ id: siropId, name: 'Sirop', type: 'SYRUP' });
      preview.categories[1]!.existingMatch = category;
      preview.bottles[1] = {
        ref: preview.bottles[1]!.ref,
        status: variant,
        existingMatch: matched ? buildBottle({ id: 301, name: 'Maison', category }) : null,
      };
      await user.click(screen.getByRole('button', { name: 'Next' }));
      const header = await screen.findByRole('button', { name: /^Maison · Sirop/ });
      if (header.getAttribute('aria-expanded') === 'false') await user.click(header);
      return { file, header, second: within(header.parentElement!) };
    }

    it('blocks automatic answers when a new preview separates the shared creation', async () => {
      const { header, second, file } = await previewAgain(30);
      const next = screen.getByRole('button', { name: 'Next' });
      expectPending(header);
      const source = screen.getByRole('button', { name: /^Maison · Rhum/ });
      if (source.getAttribute('aria-expanded') === 'false') await user.click(source);
      const capacity = within(source.parentElement!).getByLabelText(/Capacity/);
      await user.clear(capacity);
      await user.type(capacity, '850');
      expectPending(header);
      await user.click(next);
      expect(screen.queryByRole('button', { name: 'Confirm import' })).toBeNull();
      expect(confirmations).toHaveLength(0);

      await user.click(second.getByRole('button', { name: matched ? 'Use existing' : 'Create' }));
      const { recipe: submitted, resolutions } = await confirmSecond(301, {
        action: 'create',
        explicit: true,
        data: { name: 'Maison', categoryName: 'Rhum', capacityMl: 850, remainingPercent: 100 },
      });
      expect(submitted).toEqual(file);
      expect(resolutions.categories).toMatchObject({
        rhum: { existingId: 20 },
        sirop: { existingId: 30 },
      });
    });

    it('keeps the shared creation when a new preview only changes the match', async () => {
      const { second } = await previewAgain(20);
      expect(
        second.getByRole('button', { name: /Reuse new bottle from/, pressed: true }),
      ).toBeInTheDocument();
      await goToConfirmationFromResolve();
      expect(screen.getByText(/Reuse new bottle from Maison .*Row 1/)).toBeInTheDocument();
      await confirmImport();
      await screen.findByText('Cocktail imported successfully!');
      expect(confirmations[0]!.resolutions.bottleOccurrences).toMatchObject({
        0: { action: 'create', explicit: true },
        1: { action: 'reuse_created', createdKey: '0', explicit: true },
      });
    });

    it('does not silently resume reuse when its own category leaves and returns', async () => {
      const { second, destination } = await separateDestinations('move second');
      await user.selectOptions(destination, '20');
      const reuse = second.getByRole('button', { name: /Reuse new bottle from/, pressed: false });
      const next = screen.getByRole('button', { name: 'Next' });
      expect(next).toBeDisabled();
      await user.click(reuse);
      expect(next).toBeEnabled();
    });

    it('keeps the row folded and accepts a different explicit choice', async () => {
      const { maison2Header, second } = await separateDestinations('folded');
      await user.click(maison2Header);
      if (matched) {
        await user.click(second.getByRole('button', { name: 'Use existing' }));
        await user.selectOptions(second.getByLabelText('Existing entry'), '202');
      } else await user.click(second.getByRole('button', { name: 'Skip' }));
      expectBadge(maison2Header, 'bg-info', ['bg-info/10', 'text-info'], 'Choice made');
      expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    });

    it.each(['source edit', 'click', 'Enter'])(
      'requires a new choice after lost reuse (%s)',
      async (scenario) => {
        const { maison1Header, maison2Header, second } = await separateDestinations();
        if (scenario === 'source edit') {
          await user.click(
            within(maison1Header.parentElement!).getByRole('button', { name: 'Use existing' }),
          );
          const next = screen.getByRole('button', { name: 'Next' });
          expect(next).toBeDisabled();
          await user.click(next);
          expect(screen.queryByRole('button', { name: 'Confirm import' })).toBeNull();
          expect(confirmations).toHaveLength(0);
        }
        expectPending(maison2Header);

        const action = second.getByRole('button', { name: matched ? 'Use existing' : 'Create' });
        if (scenario === 'Enter') {
          action.focus();
          await user.keyboard('{Enter}');
        } else {
          await user.click(action);
        }
        expect(action).toHaveAttribute('aria-pressed', 'true');
        await confirmSecond(201, {
          action: 'use_existing',
          existingId: 101,
          ...(scenario === 'source edit' ? { explicit: true } : {}),
        });
      },
    );
  });
});
