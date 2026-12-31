import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes } from 'react-router-dom';
import { act, createTestQueryClient, screen, waitFor, within } from '../../test/test-utils';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { getFileInput } from '../../test/fileInput';
import { server } from '../../test/msw/server';
import {
  buildAvailability,
  buildBottle,
  buildCategory,
  buildCocktailDetail,
  buildCocktailIngredient,
  buildIngredient,
  buildIngredientAvailability,
  buildUnit,
} from '../../test/factories';
import {
  captureRequest,
  errorResponse,
  holdApiResponse,
  mockApiError,
  mockApiPending,
  mockApiResponse,
  mockNetworkError,
  mockValidationError,
} from '../../test/msw/utils';
// Registers the admin messages, and with them the names of the fields a validation 400 refuses
import i18n from '../../i18n';
import '../../i18n/admin';
import type { Bottle, CocktailDetail, CocktailInput, SourceType } from '../../types';
import CocktailFormPage from './CocktailFormPage';

const RUM_CATEGORY = buildCategory({ id: 1, name: 'Rum', minimumPercent: 0 });
const bottle = (id: number, name: string, remainingPercent = 100) =>
  buildBottle({
    id,
    name,
    categoryId: 1,
    remainingPercent,
    purchasePrice: null,
    alcoholPercentage: null,
  });

const mojito = buildCocktailDetail({
  id: 42,
  name: 'Mojito',
  description: 'Fresh',
  tags: 'rum, mint',
  ingredients: [
    buildCocktailIngredient({
      id: 7,
      cocktailId: 42,
      quantity: 5,
      unitId: 1,
      sourceType: 'CATEGORY',
      categoryId: 1,
      ingredient: null,
      position: 0,
      preferredBottles: [
        { id: 1, cocktailIngredientId: 7, bottleId: 2, bottle: buildBottle({ id: 2 }) },
      ],
    }),
  ],
  instructions: [{ id: 1, cocktailId: 42, stepNumber: 1, text: 'Muddle the mint' }],
});

const INCOMPLETE_LINE = 'Incomplete line, complete it or remove it: ';

function mockCocktail(cocktail: CocktailDetail) {
  mockApiResponse('get', '/api/cocktails/:id', cocktail);
}

function renderAt(path: string, queryClient = createTestQueryClient()) {
  window.history.pushState({}, '', path);
  return renderWithFeedback(
    // Both form routes render the page alone, as in App.tsx: React keeps it mounted between them.
    <>
      <Link to="/admin/cocktails/new">new cocktail</Link>
      <Routes>
        <Route path="/admin/cocktails" element={<p>cocktail list</p>} />
        <Route path="/admin/cocktails/new" element={<CocktailFormPage />} />
        <Route path="/admin/cocktails/:id" element={<CocktailFormPage />} />
      </Routes>
    </>,
    { queryClient },
  );
}

async function renderNewForm() {
  renderAt('/admin/cocktails/new');
  return screen.findByRole('textbox', { name: /Name/ });
}

function ingredientRows() {
  const section = screen.getByRole('heading', { name: 'Ingredients' }).closest('div.rounded-card');
  if (!(section instanceof HTMLElement)) throw new Error('No ingredients section');
  return within(section).queryAllByRole('listitem');
}

async function addIngredientRow(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '+ Add a line' }));
  const row = ingredientRows().at(-1);
  if (!row) throw new Error('No ingredient row');
  return row;
}

/** Records the recipe the form sends: POST /api/cocktails, or PUT /api/cocktails/:id. */
function captureRecipe(method: 'post' | 'put') {
  const request = captureRequest(
    method,
    method === 'post' ? '/api/cocktails' : '/api/cocktails/:id',
  );
  return {
    ...request,
    recipe: async (): Promise<CocktailInput> => {
      const body = await request.body;
      if (!isCocktailInput(body)) throw new Error('The form sent no recipe');
      return body;
    },
  };
}

function isCocktailInput(body: unknown): body is CocktailInput {
  return typeof body === 'object' && body !== null && 'name' in body;
}

async function setQuantity(
  user: ReturnType<typeof userEvent.setup>,
  row: HTMLElement,
  quantity: string,
) {
  const input = within(row).getByRole('spinbutton', { name: 'Qty' });
  await user.clear(input);
  if (quantity) await user.type(input, quantity);
}

beforeEach(() => {
  mockApiResponse('get', '/api/categories', [RUM_CATEGORY]);
  mockApiResponse('get', '/api/bottles', [
    bottle(1, 'Havana'),
    bottle(2, 'Diplomatico', 0),
    bottle(3, 'Empty rum', 0),
  ]);
  mockApiResponse('get', '/api/ingredients', [buildIngredient({ id: 1, name: 'Sugar syrup' })]);
  mockApiResponse('get', '/api/units', [
    buildUnit({ id: 1, name: 'Centilitre', abbreviation: 'cl', conversionFactorToMl: 10 }),
  ]);
  mockApiResponse('get', '/api/availability/cocktails', {});
  mockCocktail(mojito);
  mockApiResponse('post', '/api/cocktails', mojito, 201);
  mockApiResponse('put', '/api/cocktails/:id', mojito);
});

afterEach(clearToasts);

describe('CocktailFormPage, creation', () => {
  it('sends the full recipe, then shows a toast and goes back to the list', async () => {
    const user = userEvent.setup();
    const created = captureRecipe('post');
    await user.type(await renderNewForm(), 'Daiquiri');
    await user.type(screen.getByRole('textbox', { name: 'Tags' }), 'classic, ,sour');
    const row = await addIngredientRow(user);
    await user.selectOptions(within(row).getByRole('combobox', { name: 'Other Ingredient' }), '1');
    await setQuantity(user, row, '2');
    await user.type(screen.getByRole('textbox', { name: /^Step .+$/ }), 'Shake');
    await user.click(screen.getByRole('button', { name: 'Add Step' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('cocktail list')).toBeInTheDocument();
    // JSON drops the undefined preferredBottleIds, as the server receives it
    expect(await created.recipe()).toEqual({
      name: 'Daiquiri',
      description: null,
      notes: null,
      tags: ['classic', 'sour'],
      isAvailable: true,
      ingredients: [
        {
          sourceType: 'INGREDIENT',
          bottleId: null,
          categoryId: null,
          ingredientId: 1,
          quantity: 2,
          unitId: 1,
        },
      ],
      instructions: [{ text: 'Shake' }],
    });
    expect(screen.getByText('Cocktail created')).toBeInTheDocument();
  });

  it('says that recipes show in the language they are written in (U36)', async () => {
    await renderNewForm();

    expect(screen.getByText('Recipes show in the language you write them in.')).toBeInTheDocument();
  });

  it('starts a new line without ingredient nor quantity, in cl (U19)', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/units', [
      buildUnit({ id: 3, abbreviation: 'branche' }),
      buildUnit({ id: 4, abbreviation: 'cl' }),
    ]);
    await renderNewForm();
    const row = await addIngredientRow(user);

    const ingredient = within(row).getByRole('combobox', { name: 'Other Ingredient' });
    expect(ingredient).toHaveValue('');
    expect(within(ingredient).getByRole('option', { selected: true })).toHaveTextContent(
      '— Choose —',
    );
    expect(within(row).getByRole('spinbutton', { name: 'Qty' })).toHaveValue(null);
    expect(within(row).getByRole('combobox', { name: 'Unit' })).toHaveValue('4');
    // A new cocktail is on no menu: the form does not list any
    expect(screen.queryByRole('region', { name: 'On the menus' })).not.toBeInTheDocument();
  });

  it('refuses a line added and left empty, and says how to fix it (U19)', async () => {
    const user = userEvent.setup();
    const created = captureRecipe('post');
    await user.type(await renderNewForm(), 'Daiquiri');
    const row = await addIngredientRow(user);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await within(row).findByText(`${INCOMPLETE_LINE}Choose an item · Enter a quantity`),
    ).toBeInTheDocument();
    expect(created.count()).toBe(0);
  });

  it('blocks the submission and shows the errors on the line, without any request', async () => {
    const user = userEvent.setup();
    const created = captureRecipe('post');
    await renderNewForm();
    const row = await addIngredientRow(user);
    await setQuantity(user, row, '0');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await within(row).findByText(`${INCOMPLETE_LINE}Choose an item · Must be greater than 0`),
    ).toBeInTheDocument();
    expect(screen.getByText('Required')).toBeInTheDocument();
    expect(within(row).getByRole('spinbutton', { name: 'Qty' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(created.count()).toBe(0);
  });

  it('refuses an emptied quantity and a line without unit', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/units', []);
    const created = captureRecipe('post');
    await user.type(await renderNewForm(), 'Daiquiri');
    const row = await addIngredientRow(user);
    await user.selectOptions(within(row).getByRole('combobox', { name: 'Other Ingredient' }), '1');
    await setQuantity(user, row, '2');
    await setQuantity(user, row, '');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await within(row).findByText(`${INCOMPLETE_LINE}Enter a quantity · Choose a unit`),
    ).toBeInTheDocument();
    expect(created.count()).toBe(0);
  });

  it('keeps the values of the third line when the second one is removed', async () => {
    const user = userEvent.setup();
    await renderNewForm();
    await addIngredientRow(user);
    await setQuantity(user, await addIngredientRow(user), '2');
    await setQuantity(user, await addIngredientRow(user), '7');

    await user.click(within(ingredientRows()[1]!).getByRole('button', { name: 'Delete' }));

    const rows = ingredientRows();
    expect(rows).toHaveLength(2);
    expect(within(rows[1]!).getByRole('spinbutton', { name: 'Qty' })).toHaveValue(7);
  });

  it('resets the source fields when the source changes, and sends the preferred bottles of a category', async () => {
    const user = userEvent.setup();
    const created = captureRecipe('post');
    await user.type(await renderNewForm(), 'Daiquiri');
    const row = await addIngredientRow(user);

    await user.selectOptions(within(row).getByRole('combobox', { name: 'Source' }), 'BOTTLE');
    const bottleSelect = within(row).getByRole('combobox', { name: 'Specific Bottle' });
    expect(bottleSelect).toHaveValue('');
    // Empty bottles cannot be picked for a new line.
    expect(within(bottleSelect).queryByText('Empty rum (Rum)')).not.toBeInTheDocument();
    await user.selectOptions(bottleSelect, '1');

    await user.selectOptions(within(row).getByRole('combobox', { name: 'Source' }), 'CATEGORY');
    await user.selectOptions(within(row).getByRole('combobox', { name: 'Category' }), '1');
    await user.click(within(row).getByRole('checkbox', { name: 'Havana' }));
    await setQuantity(user, row, '1');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect((await created.recipe()).ingredients).toEqual([
      {
        sourceType: 'CATEGORY',
        bottleId: null,
        categoryId: 1,
        ingredientId: null,
        quantity: 1,
        unitId: 1,
        preferredBottleIds: [1],
      },
    ]);
  });

  it('removes a recipe step', async () => {
    const user = userEvent.setup();
    await renderNewForm();
    await user.click(screen.getByRole('button', { name: 'Add Step' }));
    const steps = screen.getAllByRole('textbox', { name: /^Step .+$/ });
    expect(steps).toHaveLength(2);

    const stepsList = steps[0]!.closest('ol');
    if (!(stepsList instanceof HTMLElement)) throw new Error('No steps list');
    await user.click(within(stepsList).getAllByRole('button', { name: 'Delete' })[0]!);

    expect(screen.getAllByRole('textbox', { name: /^Step .+$/ })).toHaveLength(1);
  });

  it('creates the cocktail only once on a fast double click', async () => {
    const user = userEvent.setup();
    const releaseCreate = holdApiResponse('post', '/api/cocktails', mojito);
    const created = captureRecipe('post');
    await user.type(await renderNewForm(), 'Mojito');

    await user.dblClick(screen.getByRole('button', { name: 'Save' }));
    // The spinner of a pending button adds to its name.
    await waitFor(() => expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled());
    expect(created.count()).toBe(1);

    releaseCreate();
    expect(await screen.findByText('cocktail list')).toBeInTheDocument();
  });

  it('ignores a submit fired before the page re-renders', async () => {
    const user = userEvent.setup();
    mockApiPending('post', '/api/cocktails');
    const created = captureRecipe('post');
    const nameInput = await renderNewForm();
    await user.type(nameInput, 'Mojito');
    const form = nameInput.closest('form');
    if (!form) throw new Error('No form');

    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    await waitFor(() => expect(created.count()).toBe(1));
    // Give a second request the time to arrive
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(created.count()).toBe(1);
  });

  it('stays on the form with an error toast when the creation fails', async () => {
    const user = userEvent.setup();
    mockApiError('post', '/api/cocktails', 400, 'Name is required');
    await user.type(await renderNewForm(), 'Mojito');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(screen.queryByText('cocktail list')).not.toBeInTheDocument();
  });

  it('keeps the message of an unknown reference whose details are malformed', async () => {
    const user = userEvent.setup();
    const message =
      'A recipe line names a unit, bottle, category or ingredient that does not exist';
    mockApiResponse(
      'post',
      '/api/cocktails',
      { error: message, details: [{ line: 1, field: 'ingredientId' }] },
      400,
    );
    await user.type(await renderNewForm(), 'Mojito');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('opens the created cocktail with the picked image when the upload fails, so the next save only updates it', async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const created = { ...mojito, description: null, tags: '', ingredients: [], instructions: [] };
    mockApiResponse('post', '/api/cocktails', created, 201);
    mockCocktail(created);
    // The first upload fails, the next one stores the image
    let uploads = 0;
    server.use(
      http.post('/api/cocktails/:id/image', () => {
        uploads += 1;
        return uploads === 1
          ? errorResponse(500, 'Upload failed')
          : HttpResponse.json({ ...created, imagePath: 'mojito.jpg' });
      }),
    );
    const creations = captureRecipe('post');
    const updates = captureRecipe('put');
    const lastUpload = captureRequest('post', '/api/cocktails/:id/image');
    const image = new File(['img'], 'mojito.png', { type: 'image/png' });
    await user.type(await renderNewForm(), 'Mojito');
    await user.upload(getFileInput(), image);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Upload failed')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/admin/cocktails/42');
    expect(await screen.findByText('Edit Cocktail')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Name/ })).toHaveValue('Mojito');
    // The preview is decorative (empty alt): it has no img role.
    expect(document.querySelector('img[src="blob:preview"]')).not.toBeNull();

    // No new pick: the same file is sent again with the update.
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('cocktail list')).toBeInTheDocument();
    expect(creations.count()).toBe(1);
    expect((await updates.url).pathname).toBe('/api/cocktails/42');
    expect(await updates.recipe()).toMatchObject({ name: 'Mojito' });
    expect(uploads).toBe(2);
    expect((await lastUpload.url).pathname).toBe('/api/cocktails/42/image');
    expect(await lastUpload.body).toContain('name="image"');
    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
  });

  it('creates a free ingredient from the form with Enter', async () => {
    const user = userEvent.setup();
    mockApiResponse('post', '/api/ingredients', buildIngredient({ id: 2, name: 'Lime' }), 201);
    const createdIngredient = captureRequest('post', '/api/ingredients');
    const created = captureRecipe('post');
    await renderNewForm();
    const ingredientsReloaded = captureRequest('get', '/api/ingredients');
    await user.click(screen.getByRole('button', { name: 'New ingredient…' }));
    // The cocktail's own name field is named "Name" too: the ingredient field opens after it
    expect(screen.getAllByRole('textbox', { name: 'Name' })).toHaveLength(2);
    await user.type(screen.getAllByRole('textbox', { name: 'Name' }).at(-1)!, ' Lime {Enter}');

    expect(await createdIngredient.body).toEqual({ name: 'Lime' });
    expect(await screen.findByText('Ingredient created')).toBeInTheDocument();
    expect(screen.getAllByRole('textbox', { name: 'Name' })).toHaveLength(1);
    await waitFor(() => expect(ingredientsReloaded.count()).toBe(1));
    expect(created.count()).toBe(0);
  });

  it('tells a recipe line apart from a new catalog ingredient, in French too', async () => {
    await i18n.changeLanguage('fr');
    renderAt('/admin/cocktails/new');

    expect(await screen.findByRole('button', { name: '+ Ajouter une ligne' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nouvel ingrédient…' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByRole('button', { name: /Ajouter un ingrédient/ })).not.toBeInTheDocument();
  });

  it('ignores a blank ingredient name', async () => {
    const user = userEvent.setup();
    const createdIngredient = captureRequest('post', '/api/ingredients');
    await renderNewForm();
    await user.click(screen.getByRole('button', { name: 'New ingredient…' }));
    await user.click(screen.getByRole('button', { name: 'Create' }));

    expect(createdIngredient.count()).toBe(0);
  });
});

describe('CocktailFormPage, edition', () => {
  it('shows the cocktail even when no unit exists', async () => {
    mockApiResponse('get', '/api/units', []);
    renderAt('/admin/cocktails/42');

    expect(await screen.findByRole('textbox', { name: /Name/ })).toHaveValue('Mojito');
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('Fresh');
    expect(screen.getByRole('textbox', { name: /^Step .+$/ })).toHaveValue('Muddle the mint');
    expect(screen.getByText('mint')).toBeInTheDocument();
  });

  it('lists a preferred bottle that is now empty, so it can be unticked', async () => {
    const user = userEvent.setup();
    const updated = captureRecipe('put');
    renderAt('/admin/cocktails/42');

    const row = (await screen.findByRole('combobox', { name: 'Category' })).closest('li');
    if (!row) throw new Error('No ingredient row');
    const emptyPreferred = within(row).getByRole('checkbox', { name: 'Diplomatico' });
    expect(emptyPreferred).toBeChecked();
    expect(within(row).queryByRole('checkbox', { name: 'Empty rum' })).not.toBeInTheDocument();

    await user.click(emptyPreferred);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect((await updated.recipe()).ingredients?.[0]!.preferredBottleIds).toEqual([]);
  });

  it('goes back to the list on cancel, without saving', async () => {
    const user = userEvent.setup();
    const updated = captureRecipe('put');
    renderAt('/admin/cocktails/42');
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(await screen.findByText('cocktail list')).toBeInTheDocument();
    expect(updated.count()).toBe(0);
  });

  it('keeps what the admin typed when the lists and the cocktail reload in the background', async () => {
    const user = userEvent.setup();
    const queryClient = createTestQueryClient();
    renderAt('/admin/cocktails/42', queryClient);
    const nameInput = await screen.findByRole('textbox', { name: /Name/ });
    await user.clear(nameInput);
    await user.type(nameInput, 'Virgin mojito');
    const cocktailReloaded = captureRequest('get', '/api/cocktails/:id');
    const unitsReloaded = captureRequest('get', '/api/units');

    await act(() => queryClient.invalidateQueries());

    expect(cocktailReloaded.count()).toBe(1);
    expect(unitsReloaded.count()).toBe(1);
    expect(nameInput).toHaveValue('Virgin mojito');
  });

  it.each([
    ['a list', '/api/ingredients'],
    ['the cocktail', '/api/cocktails/:id'],
  ])('keeps the form and what the admin typed when %s fails to reload', async (_name, path) => {
    const user = userEvent.setup();
    const queryClient = createTestQueryClient();
    renderAt('/admin/cocktails/42', queryClient);
    const nameInput = await screen.findByRole('textbox', { name: /Name/ });
    await user.clear(nameInput);
    await user.type(nameInput, 'Virgin mojito');

    mockApiError('get', path, 500, 'Server error');
    const reloaded = captureRequest('get', path);
    await act(() => queryClient.invalidateQueries());

    expect(reloaded.count()).toBe(1);
    expect(nameInput).toBeInTheDocument();
    expect(nameInput).toHaveValue('Virgin mojito');
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('empties the form when going from a cocktail to a new one', async () => {
    const user = userEvent.setup();
    renderAt('/admin/cocktails/42');
    expect(await screen.findByRole('textbox', { name: /Name/ })).toHaveValue('Mojito');

    await user.click(screen.getByRole('link', { name: 'new cocktail' }));

    expect(await screen.findByText('Add Cocktail')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Name/ })).toHaveValue('');
    expect(screen.queryByRole('textbox', { name: /^Step .+$/ })).toHaveValue('');
  });

  it('sends an emptied description as null and shows a toast', async () => {
    const user = userEvent.setup();
    const updated = captureRecipe('put');
    renderAt('/admin/cocktails/42');
    await user.clear(await screen.findByRole('textbox', { name: 'Description' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('cocktail list')).toBeInTheDocument();
    expect((await updated.url).pathname).toBe('/api/cocktails/42');
    expect(await updated.recipe()).toMatchObject({
      description: null,
      tags: ['rum', 'mint'],
      ingredients: [
        expect.objectContaining({ sourceType: 'CATEGORY', categoryId: 1, preferredBottleIds: [2] }),
      ],
    });
    expect(screen.getByText('Cocktail updated')).toBeInTheDocument();
  });

  it('warns when no preferred bottle of a category line is available', async () => {
    mockApiResponse('get', '/api/availability/cocktails', {
      42: buildAvailability({
        cocktailId: 42,
        ingredients: [
          buildIngredientAvailability({
            cocktailIngredientId: 7,
            sourceType: 'CATEGORY',
            sourceId: 1,
            name: 'Rum',
            isAvailable: true,
            availableCount: 4,
            preferredAvailable: false,
          }),
        ],
      }),
    });
    renderAt('/admin/cocktails/42');

    const warning = (await screen.findByText('⚠️ No preferred bottle available')).parentElement;
    if (!warning) throw new Error('No warning');
    expect(within(warning).getByRole('link', { name: 'Rum' })).toHaveAttribute(
      'href',
      '/admin/bottles?newInCategory=1',
    );
  });

  it('lists every missing line with its cause, each a link to where to act (U20)', async () => {
    const missing = ['Soda water', 'Maraschino', 'Egg white'].map((name, index) =>
      buildIngredientAvailability({ sourceType: 'CATEGORY', sourceId: index + 1, name }),
    );
    mockApiResponse('get', '/api/availability/cocktails', {
      42: buildAvailability({ cocktailId: 42, isAvailable: false, ingredients: missing }),
    });
    renderAt('/admin/cocktails/42');

    const warning = (await screen.findByText('❌ Missing')).parentElement;
    if (!warning) throw new Error('No warning');
    expect(within(warning).getAllByRole('link')).toHaveLength(3);
    expect(within(warning).queryByText(/more/)).not.toBeInTheDocument();
  });

  it('names the switch after what guests see, and explains it (U17)', async () => {
    renderAt('/admin/cocktails/42');

    const toggle = await screen.findByRole('switch', { name: 'Offered to guests' });
    expect(toggle).toHaveAccessibleDescription(
      'Off: the cocktail shows as unavailable on the menus, whatever the stock.',
    );
  });

  it('lists the menus that show the cocktail, each a link to its editor (U22)', async () => {
    mockCocktail({
      ...mojito,
      menus: [
        { id: 3, name: 'Evening menu', isPublic: true, isHidden: true },
        { id: 4, name: 'Summer draft', isPublic: false, isHidden: false },
      ],
    });
    renderAt('/admin/cocktails/42');

    const menus = await screen.findByRole('region', { name: 'On the menus' });
    expect(within(menus).getByRole('link', { name: 'Evening menu' })).toHaveAttribute(
      'href',
      '/admin/menus/3',
    );
    expect(within(menus).getByText('(hidden there)')).toBeInTheDocument();
    expect(within(menus).getByRole('link', { name: 'Summer draft' })).toHaveAttribute(
      'href',
      '/admin/menus/4',
    );
    expect(within(menus).getByText('(not published)')).toBeInTheDocument();
  });

  it('says when the cocktail is on no menu', async () => {
    renderAt('/admin/cocktails/42');
    expect(await screen.findByText('On no menu yet.')).toBeInTheDocument();
  });

  it('explains the source of a line and the preferred bottles (U23)', async () => {
    renderAt('/admin/cocktails/42');

    const source = await screen.findByRole('combobox', { name: 'Source' });
    expect(source).toHaveAccessibleDescription(
      'Any bottle of the category: the servings count all of them.',
    );
    const preferred = screen.getByRole('group', { name: 'Preferred Bottles' });
    expect(preferred).toHaveAccessibleDescription(
      'Ticked bottles are the ones to use first. The servings still count every bottle of the category; a warning shows when none of the ticked ones is left.',
    );
  });

  it('says when the category of a line has no bottle to prefer (U23)', async () => {
    mockApiResponse('get', '/api/bottles', []);
    renderAt('/admin/cocktails/42');

    const preferred = await screen.findByRole('group', { name: 'Preferred Bottles' });
    expect(preferred).toHaveAccessibleDescription('No bottle in this category yet.');
    expect(within(preferred).queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('says when every bottle of the category is empty, as the warning of the line does', async () => {
    mockApiResponse('get', '/api/bottles', [bottle(3, 'Empty rum', 0)]);
    const [line] = mojito.ingredients;
    mockCocktail({ ...mojito, ingredients: [{ ...line!, preferredBottles: [] }] });
    renderAt('/admin/cocktails/42');

    const preferred = await screen.findByRole('group', { name: 'Preferred Bottles' });
    expect(preferred).toHaveAccessibleDescription('Every bottle of this category is empty.');
    expect(within(preferred).queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('shows a link back to the list when the cocktail does not exist', async () => {
    mockApiError('get', '/api/cocktails/:id', 404, 'Cocktail not found');
    renderAt('/admin/cocktails/999');

    expect(await screen.findByText('This cocktail does not exist.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to cocktails' })).toHaveAttribute(
      'href',
      '/admin/cocktails',
    );
  });

  it('offers to retry when the cocktail fails to load', async () => {
    const user = userEvent.setup();
    mockApiError('get', '/api/cocktails/:id', 500, 'Server error');
    renderAt('/admin/cocktails/42');

    const retry = await screen.findByRole('button', { name: 'Retry' });
    mockCocktail(mojito);
    await user.click(retry);

    expect(await screen.findByRole('textbox', { name: /Name/ })).toHaveValue('Mojito');
  });

  it('offers to retry when a list fails to load', async () => {
    const user = userEvent.setup();
    mockApiError('get', '/api/units', 500, 'Server error');
    renderAt('/admin/cocktails/new');

    const retry = await screen.findByRole('button', { name: 'Retry' });
    mockApiResponse('get', '/api/units', [buildUnit({ id: 1, abbreviation: 'cl' })]);
    const unitsReloaded = captureRequest('get', '/api/units');
    await user.click(retry);

    expect(await screen.findByRole('textbox', { name: /Name/ })).toBeInTheDocument();
    expect(unitsReloaded.count()).toBe(1);
  });
});

describe('CocktailFormPage, lines stored with a defect (C-21)', () => {
  // Saved before v1.8.0: an orphan line (its category was deleted) and a quantity of 0.
  const oldRecipe: CocktailDetail = {
    ...mojito,
    ingredients: [
      buildCocktailIngredient({
        id: 7,
        cocktailId: 42,
        quantity: 4,
        sourceType: 'CATEGORY',
        ingredient: null,
        position: 0,
      }),
      buildCocktailIngredient({
        id: 8,
        cocktailId: 42,
        quantity: 0,
        ingredient: buildIngredient({ id: 1, name: 'Sugar syrup' }),
        position: 1,
      }),
    ],
  };

  beforeEach(() => {
    mockCocktail(oldRecipe);
  });

  async function renameTo(user: ReturnType<typeof userEvent.setup>, name: string) {
    const nameInput = await screen.findByRole('textbox', { name: /Name/ });
    await user.clear(nameInput);
    await user.type(nameInput, name);
  }

  // The form lets a stored defect through; the backend refuses it if the stored recipe changed
  // meanwhile, in another tab for instance.
  it('names the line in the error toast when the backend refuses a defect the form let through', async () => {
    const user = userEvent.setup();
    mockValidationError('put', '/api/cocktails/:id', [
      { path: 'body.ingredients.1.quantity', code: 'too_small' },
    ]);
    renderAt('/admin/cocktails/42');
    await renameTo(user, 'Old mojito');

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Row 2, Quantity: value too small')).toBeInTheDocument();
    expect(screen.queryByText('Validation error')).not.toBeInTheDocument();
    expect(screen.queryByText('cocktail list')).not.toBeInTheDocument();
  });

  // An item picked in the form was deleted, in another tab for instance, before the save.
  it('names the line and the field in the error toast when the recipe names a deleted item', async () => {
    const user = userEvent.setup();
    mockApiResponse(
      'put',
      '/api/cocktails/:id',
      {
        error: 'A recipe line names a unit, bottle, category or ingredient that does not exist',
        details: [{ line: 1, field: 'ingredientId', id: 7 }],
      },
      400,
    );
    renderAt('/admin/cocktails/42');
    await renameTo(user, 'Old mojito');

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('Row 2, Ingredient: this item no longer exists, choose another one'),
    ).toBeInTheDocument();
    expect(screen.queryByText('cocktail list')).not.toBeInTheDocument();
  });

  it('saves a rename with the defective lines sent as they were, and warns on each of them', async () => {
    const user = userEvent.setup();
    const updated = captureRecipe('put');
    renderAt('/admin/cocktails/42');
    await renameTo(user, 'Old mojito');

    expect(
      screen.getAllByText(
        'This line was saved incomplete by an earlier version (deleted source or quantity 0). It is kept as is: fix or remove it when you can.',
      ),
    ).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('cocktail list')).toBeInTheDocument();
    expect(await updated.recipe()).toEqual(
      expect.objectContaining({
        name: 'Old mojito',
        ingredients: [
          expect.objectContaining({ sourceType: 'CATEGORY', categoryId: null, quantity: 4 }),
          expect.objectContaining({ sourceType: 'INGREDIENT', ingredientId: 1, quantity: 0 }),
        ],
      }),
    );
  });

  it('blocks the save once a defective line is changed but keeps its defect', async () => {
    const user = userEvent.setup();
    const updated = captureRecipe('put');
    renderAt('/admin/cocktails/42');
    await renameTo(user, 'Old mojito');
    const orphanRow = ingredientRows()[0];
    await setQuantity(user, orphanRow!, '5');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await within(orphanRow!).findByText(`${INCOMPLETE_LINE}Choose an item`),
    ).toBeInTheDocument();
    expect(
      within(orphanRow!).queryByText(
        'This line was saved incomplete by an earlier version (deleted source or quantity 0). It is kept as is: fix or remove it when you can.',
      ),
    ).not.toBeInTheDocument();
    expect(updated.count()).toBe(0);
  });

  it('blocks the save when a new defective line is added', async () => {
    const user = userEvent.setup();
    const updated = captureRecipe('put');
    renderAt('/admin/cocktails/42');
    await renameTo(user, 'Old mojito');
    const newRow = await addIngredientRow(user);
    await setQuantity(user, newRow, '0');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await within(newRow).findByText(`${INCOMPLETE_LINE}Choose an item · Must be greater than 0`),
    ).toBeInTheDocument();
    expect(updated.count()).toBe(0);
  });
});

describe('CocktailFormPage, line of an unknown source type (C-73)', () => {
  const HELP =
    'The source type of this line is not one the app knows. Choose a source, then the item, or remove the line.';

  // Written by hand in an old database: the API sends the stored text as it is
  const oldRecipe: CocktailDetail = {
    ...mojito,
    notes: 'For regulars only',
    ingredients: [
      {
        ...buildCocktailIngredient({
          id: 7,
          cocktailId: 42,
          quantity: 3,
          ingredientId: 1,
          ingredient: buildIngredient({ id: 1, name: 'Sugar syrup' }),
          position: 0,
        }),
        sourceType: 'GARNISH' as SourceType,
      },
      buildCocktailIngredient({
        id: 8,
        cocktailId: 42,
        quantity: 2,
        ingredientId: 1,
        ingredient: buildIngredient({ id: 1, name: 'Sugar syrup' }),
        position: 1,
      }),
    ],
  };
  const validLine = expect.objectContaining({
    sourceType: 'INGREDIENT',
    ingredientId: 1,
    quantity: 2,
  });

  beforeEach(() => {
    mockCocktail(oldRecipe);
  });

  async function openRecipe() {
    renderAt('/admin/cocktails/42');
    await screen.findByRole('textbox', { name: /Name/ });
    const [unknownRow] = ingredientRows();
    return unknownRow!;
  }
  const save = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByRole('button', { name: 'Save' }));

  it('opens the recipe and shows the stored type without choosing another one', async () => {
    const row = await openRecipe();

    expect(ingredientRows()).toHaveLength(2);
    const source = within(row).getByRole('combobox', { name: 'Source' });
    expect(within(source).getByRole('option', { selected: true })).toHaveTextContent(
      'Unknown source (GARNISH)',
    );
    expect(source).toHaveAccessibleDescription(HELP);
    // No list of items before the admin says what the line is; the rest of the line is there
    expect(within(row).getAllByRole('combobox')).toHaveLength(2);
    expect(within(row).getByRole('spinbutton', { name: 'Qty' })).toHaveValue(3);
    expect(within(row).getByRole('combobox', { name: 'Unit' })).toHaveValue('1');
  });

  it('refuses to save the line as it is, and sends nothing', async () => {
    const user = userEvent.setup();
    const updated = captureRecipe('put');
    const row = await openRecipe();
    await save(user);

    expect(await within(row).findByText(`${INCOMPLETE_LINE}Choose a source`)).toBeInTheDocument();
    expect(within(row).getByRole('combobox', { name: 'Source' })).toBeInvalid();
    expect(within(row).queryByText(/It is kept as is/)).not.toBeInTheDocument();
    expect(updated.count()).toBe(0);
  });

  it('saves the line once the admin chose its source and its item', async () => {
    const user = userEvent.setup();
    const updated = captureRecipe('put');
    const row = await openRecipe();
    await user.selectOptions(within(row).getByRole('combobox', { name: 'Source' }), 'CATEGORY');

    // The id the line held is not carried over to the new source
    const category = within(row).getByRole('combobox', { name: 'Category' });
    expect(category).toHaveValue('');
    await save(user);
    expect(await within(row).findByText(`${INCOMPLETE_LINE}Choose an item`)).toBeInTheDocument();
    expect(updated.count()).toBe(0);

    await user.selectOptions(category, String(RUM_CATEGORY.id));
    await save(user);

    expect(await screen.findByText('cocktail list')).toBeInTheDocument();
    expect(await updated.recipe()).toEqual(
      expect.objectContaining({
        notes: 'For regulars only',
        isAvailable: oldRecipe.isAvailable,
        ingredients: [
          {
            sourceType: 'CATEGORY',
            bottleId: null,
            categoryId: RUM_CATEGORY.id,
            ingredientId: null,
            quantity: 3,
            unitId: 1,
            preferredBottleIds: [],
          },
          validLine,
        ],
      }),
    );
  });

  it('saves the recipe without the line once the admin removed it', async () => {
    const user = userEvent.setup();
    const updated = captureRecipe('put');
    const row = await openRecipe();
    await user.click(within(row).getByRole('button', { name: 'Delete' }));
    expect(ingredientRows()).toHaveLength(1);
    await save(user);

    expect(await screen.findByText('cocktail list')).toBeInTheDocument();
    expect((await updated.recipe()).ingredients).toEqual([validLine]);
  });

  it('speaks French', async () => {
    await i18n.changeLanguage('fr');
    renderAt('/admin/cocktails/42');

    expect(
      await screen.findByRole('option', { name: 'Source inconnue (GARNISH)', selected: true }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Choisissez une source, puis l’élément, ou retirez la ligne\./),
    ).toBeVisible();
  });
});

describe('CocktailFormPage, preferred bottle moved to another category (E-83)', () => {
  const WHISKY = buildCategory({
    id: 2,
    name: 'Whisky',
    nameTranslations: { en: 'Whisky', fr: 'Whiskies' },
    minimumPercent: 0,
  });
  const HAVANA = bottle(1, 'Havana');
  const DIPLOMATICO = bottle(2, 'Diplomatico');
  // In another category and never preferred: no line on rum may offer it
  const LAGAVULIN = moved(bottle(4, 'Lagavulin'));
  // The complete messages of the backend (`errors.preferredBottleCategory`)
  const API_MESSAGES = {
    en: 'A preferred bottle does not belong to the category of its recipe line: remove this preference or choose a bottle from the category of the line',
    fr: 'Une bouteille préférée n’appartient pas à la catégorie de sa ligne de recette : retirez cette préférence ou choisissez une bouteille de la catégorie de la ligne',
  };
  const TEXTS = {
    en: {
      name: /^Name/,
      notes: /^Notes/,
      addLine: '+ Add a line',
      source: 'Source',
      item: 'Other Ingredient',
      category: 'Category',
      quantity: 'Qty',
      save: 'Save',
      movedBottle: 'Diplomatico (now in Whisky)',
      refusal:
        'Row 2, Preferred bottles: a bottle is not in the category of this row, remove it or choose another one',
    },
    fr: {
      name: /^Nom/,
      notes: /^Notes/,
      addLine: '+ Ajouter une ligne',
      source: 'Source',
      item: 'Autre ingrédient',
      category: 'Catégorie',
      quantity: 'Qté',
      save: 'Enregistrer',
      movedBottle: 'Diplomatico (maintenant dans Whiskies)',
      refusal:
        'Ligne 2, Bouteilles préférées : une bouteille n’est pas dans la catégorie de cette ligne, retirez-la ou choisissez-en une autre',
    },
  };
  type Language = keyof typeof TEXTS;
  type Mode = 'creation' | 'edition';

  function moved(movedBottle: ReturnType<typeof bottle>) {
    return { ...movedBottle, categoryId: WHISKY.id, category: WHISKY };
  }

  /** Mojito with sugar syrup on the first line and rum on the second, which prefers the bottles. */
  function recipePreferring(...bottles: ReturnType<typeof bottle>[]): CocktailDetail {
    return {
      ...mojito,
      ingredients: [
        buildCocktailIngredient({
          id: 6,
          cocktailId: 42,
          quantity: 2,
          unitId: 1,
          ingredientId: 1,
          ingredient: buildIngredient({ id: 1, name: 'Sugar syrup' }),
          position: 0,
        }),
        buildCocktailIngredient({
          id: 7,
          cocktailId: 42,
          quantity: 5,
          unitId: 1,
          sourceType: 'CATEGORY',
          categoryId: 1,
          ingredient: null,
          position: 1,
          preferredBottles: bottles.map((preferred, index) => ({
            id: index + 1,
            cocktailIngredientId: 7,
            bottleId: preferred.id,
            bottle: preferred,
          })),
        }),
      ],
    };
  }

  /**
   * Refuses a save that prefers a bottle out of the category of its line, as the backend does
   * for a preference the stored recipe does not have. Any other save goes on to the next handler.
   */
  function refuseMovedBottle(movedBottle: ReturnType<typeof bottle>) {
    const refuse = async ({ request }: { request: Request }) => {
      const recipe: unknown = await request.clone().json();
      if (!isCocktailInput(recipe)) throw new Error('The form sent no recipe');
      const details = (recipe.ingredients ?? []).flatMap((line, index) =>
        line.preferredBottleIds?.includes(movedBottle.id)
          ? [{ line: index, categoryId: line.categoryId, bottleId: movedBottle.id }]
          : [],
      );
      if (details.length === 0) return undefined;
      const language = request.headers.get('Accept-Language') === 'fr' ? 'fr' : 'en';
      return HttpResponse.json({ error: API_MESSAGES[language], details }, { status: 400 });
    };
    server.use(http.post('/api/cocktails', refuse), http.put('/api/cocktails/:id', refuse));
  }

  async function openRecipe() {
    renderAt('/admin/cocktails/42');
    await screen.findByRole('textbox', { name: /Name/ });
    return screen.getByRole('group', { name: 'Preferred Bottles' });
  }

  /** The names of the boxes of a line, ticked or not, in order. */
  function boxes(container: HTMLElement) {
    return within(container)
      .queryAllByRole<HTMLInputElement>('checkbox')
      .map((box) => [box.labels?.[0]?.textContent, box.checked]);
  }

  const save = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByRole('button', { name: 'Save' }));

  beforeEach(() => {
    mockApiResponse('get', '/api/categories', [RUM_CATEGORY, WHISKY]);
    mockApiResponse('get', '/api/bottles', [HAVANA, moved(DIPLOMATICO), LAGAVULIN]);
    mockCocktail(recipePreferring(HAVANA, moved(DIPLOMATICO)));
  });

  describe('before the form opens', () => {
    it('shows it ticked with its current category, next to the bottles of the line', async () => {
      const preferred = await openRecipe();

      expect(boxes(preferred)).toEqual([
        ['Havana', true],
        ['Diplomatico (now in Whisky)', true],
      ]);
      expect(
        within(preferred).getByRole('checkbox', { name: 'Diplomatico (now in Whisky)' }),
      ).toBeChecked();
      expect(preferred).toHaveAccessibleDescription(
        /^Ticked bottles are the ones to use first\..* A ticked bottle now in another category does not count for this line unless it comes back\. Untick it to remove it\.$/,
      );
    });

    it('shows it when the category of the line has no bottle left, even empty', async () => {
      mockApiResponse('get', '/api/bottles', [
        moved(bottle(DIPLOMATICO.id, DIPLOMATICO.name, 0)),
        LAGAVULIN,
      ]);
      mockCocktail(recipePreferring(moved(DIPLOMATICO)));
      const preferred = await openRecipe();

      expect(boxes(preferred)).toEqual([['Diplomatico (now in Whisky)', true]]);
      expect(preferred).toHaveAccessibleDescription(
        /^No bottle in this category yet\. A ticked bottle now in another category/,
      );
    });

    it('speaks French, with the translated name of the category', async () => {
      await i18n.changeLanguage('fr');
      renderAt('/admin/cocktails/42');

      expect(
        await screen.findByRole('checkbox', { name: 'Diplomatico (maintenant dans Whiskies)' }),
      ).toBeChecked();
      expect(
        screen.getByRole('group', { name: 'Bouteilles favorites' }),
      ).toHaveAccessibleDescription(
        /Une bouteille cochée passée dans une autre catégorie ne compte plus pour cette ligne, sauf si elle y revient\. Décochez-la pour la retirer\.$/,
      );
    });

    it('removes that preference only once unticked and saved', async () => {
      const user = userEvent.setup();
      const updated = captureRecipe('put');
      const preferred = await openRecipe();
      await user.click(
        within(preferred).getByRole('checkbox', { name: 'Diplomatico (now in Whisky)' }),
      );

      // Like any other bottle of another category, it is not offered any more
      expect(boxes(preferred)).toEqual([['Havana', true]]);
      expect(preferred).not.toHaveAccessibleDescription(/another category/);
      await save(user);
      expect(await screen.findByText('cocktail list')).toBeInTheDocument();
      expect((await updated.recipe()).ingredients?.[1]?.preferredBottleIds).toEqual([1]);
    });

    it('still sends it with an unrelated change', async () => {
      const user = userEvent.setup();
      const updated = captureRecipe('put');
      await openRecipe();
      await user.type(screen.getByRole('textbox', { name: /Name/ }), ' royal');
      await save(user);

      expect(await screen.findByText('cocktail list')).toBeInTheDocument();
      const recipe = await updated.recipe();
      expect(recipe.name).toBe('Mojito royal');
      expect(recipe.ingredients?.[1]?.preferredBottleIds).toEqual([1, 2]);
    });

    it('shows it as any other bottle, still ticked, once it is back in the category', async () => {
      const queryClient = createTestQueryClient();
      renderAt('/admin/cocktails/42', queryClient);
      await screen.findByRole('checkbox', { name: 'Diplomatico (now in Whisky)' });

      mockApiResponse('get', '/api/bottles', [HAVANA, DIPLOMATICO, LAGAVULIN]);
      await act(() => queryClient.invalidateQueries());

      const preferred = await screen.findByRole('group', { name: 'Preferred Bottles' });
      await waitFor(() =>
        expect(boxes(preferred)).toEqual([
          ['Havana', true],
          ['Diplomatico', true],
        ]),
      );
      expect(preferred).not.toHaveAccessibleDescription(/another category/);
    });
  });

  describe('focus once unticked (E-85)', () => {
    const TARGET = 'Diplomatico';
    const PLANTATION = bottle(5, 'Plantation');
    // In another category too, and preferred: a moved bottle only has one after it in that case
    const TALISKER = moved(bottle(6, 'Talisker'));
    type Kind = 'empty' | 'moved';
    type Position = 'first' | 'middle' | 'end' | 'alone';

    /** The bottles of the line, in the order of the API, and those it prefers. */
    const GROUPS: Record<Position, (target: Bottle) => { listed: Bottle[]; preferred: Bottle[] }> =
      {
        first: (target) => ({
          listed: [target, HAVANA, PLANTATION],
          preferred: [HAVANA, target],
        }),
        middle: (target) => ({
          listed: [HAVANA, target, PLANTATION, TALISKER],
          preferred: [HAVANA, target, TALISKER],
        }),
        end: (target) => ({ listed: [HAVANA, PLANTATION, target], preferred: [target, HAVANA] }),
        alone: (target) => ({ listed: [target], preferred: [target] }),
      };

    const targetOf = (kind: Kind) =>
      kind === 'moved' ? moved(DIPLOMATICO) : bottle(DIPLOMATICO.id, DIPLOMATICO.name, 0);

    /** Opens the recipe with the line in that state, and returns its box and its neighbours. */
    async function openWith(kind: Kind, position: Position) {
      const target = targetOf(kind);
      const { listed, preferred } = GROUPS[position](target);
      // Lagavulin is in another category and Empty rum is empty: never ticked, never offered
      const bottles = [...listed, LAGAVULIN, bottle(3, 'Empty rum', 0)];
      mockApiResponse('get', '/api/bottles', bottles);
      mockCocktail(recipePreferring(...preferred));
      const group = await openRecipe();
      const keptIds = preferred.filter((item) => item !== target).map((item) => item.id);
      return { group, box: boxOf(group, TARGET), keptIds };
    }

    const boxOf = (group: HTMLElement, name: string) =>
      within(group).getByRole<HTMLInputElement>('checkbox', { name: new RegExp(`^${name}`) });

    /** The control of the rum line, the second one, or of the page, that a case expects. */
    function control(name: string): HTMLElement {
      const row = ingredientRows()[1]!;
      if (name === 'Unit') return within(row).getByRole('combobox', { name });
      if (name === 'Qty') return within(row).getByRole('spinbutton', { name });
      if (name === 'Delete') return within(row).getByRole('button', { name });
      if (name === 'Add Step') return screen.getByRole('button', { name });
      return boxOf(row, name);
    }

    /** Tabs to the box from the unit of its line, as an admin without a mouse does. */
    async function tabToBox(user: ReturnType<typeof userEvent.setup>, box: HTMLElement) {
      act(() => control('Unit').focus());
      for (let presses = 0; presses < 6 && document.activeElement !== box; presses++) {
        await user.tab();
      }
      expect(box).toHaveFocus();
    }

    /** jsdom takes any focus for a visible one: gives the answer of a browser that shows none. */
    function hideFocus(box: HTMLElement) {
      const matches = box.matches.bind(box);
      vi.spyOn(box, 'matches').mockImplementation(
        (selector) => selector !== ':focus-visible' && matches(selector),
      );
    }

    /** What each click on the box says, before the form handles it. */
    function recordClicks(box: HTMLElement) {
      const clicks: { detail: number; focusVisible: boolean }[] = [];
      box.addEventListener('click', ({ detail }) =>
        clicks.push({ detail, focusVisible: box.matches(':focus-visible') }),
      );
      return clicks;
    }

    /** Watches focus() on every control that could take the focus of the box: it may scroll. */
    const spyOnFocusMoves = (group: HTMLElement, box: HTMLElement) =>
      [...within(group).getAllByRole('checkbox'), control('Unit')]
        .filter((candidate) => candidate !== box)
        .map((candidate) => vi.spyOn(candidate, 'focus'));

    /** The box is gone, the focus went nowhere else, and only its preference is not saved. */
    async function expectNoMove(
      user: ReturnType<typeof userEvent.setup>,
      box: HTMLElement,
      moves: ReturnType<typeof spyOnFocusMoves>,
      keptIds: number[],
    ) {
      expect(box).not.toBeInTheDocument();
      moves.forEach((focus) => expect(focus).not.toHaveBeenCalled());
      expect(document.body).toHaveFocus();
      const updated = captureRecipe('put');
      await save(user);
      expect(await screen.findByText('cocktail list')).toBeInTheDocument();
      expect((await updated.recipe()).ingredients?.[1]?.preferredBottleIds).toEqual(keptIds);
    }

    const CASES: [Position, string, { previous: string; next: string }][] = [
      ['first', 'Havana', { previous: 'Delete', next: 'Plantation' }],
      ['middle', 'Plantation', { previous: 'Havana', next: 'Talisker' }],
      ['end', 'Plantation', { previous: 'Havana', next: 'Add Step' }],
      ['alone', 'Unit', { previous: 'Qty', next: 'Delete' }],
    ];

    describe.each<Kind>(['empty', 'moved'])('%s bottle', (kind) => {
      it.each(CASES)(
        'moves the focus from the %s box to %s, between its neighbours',
        async (position, expected, { previous, next }) => {
          const user = userEvent.setup();
          const updated = captureRecipe('put');
          const { group, box, keptIds } = await openWith(kind, position);
          await user.type(screen.getByRole('textbox', { name: /Name/ }), ' royal');
          const others = boxes(group).filter(([name]) => !String(name).startsWith(TARGET));
          await tabToBox(user, box);
          await user.keyboard(' ');

          expect(box).not.toBeInTheDocument();
          expect(control(expected)).toHaveFocus();
          // The neighbour that takes the focus is neither ticked nor unticked
          expect(boxes(group)).toEqual(others);
          await user.tab();
          expect(control(next)).toHaveFocus();
          await user.tab({ shift: true });
          expect(control(expected)).toHaveFocus();
          await user.tab({ shift: true });
          expect(control(previous)).toHaveFocus();

          await save(user);
          expect(await screen.findByText('cocktail list')).toBeInTheDocument();
          const recipe = await updated.recipe();
          expect(recipe.name).toBe('Mojito royal');
          expect(recipe.ingredients).toEqual([
            expect.objectContaining({ sourceType: 'INGREDIENT', ingredientId: 1, quantity: 2 }),
            expect.objectContaining({ categoryId: 1, quantity: 5, preferredBottleIds: keptIds }),
          ]);
        },
      );

      it.each<Position>(['middle', 'alone'])(
        'moves no focus when the %s box is reached with Tab, then clicked',
        async (position) => {
          const user = userEvent.setup();
          const { group, box, keptIds } = await openWith(kind, position);
          await tabToBox(user, box);
          const clicks = recordClicks(box);
          const moves = spyOnFocusMoves(group, box);
          await user.click(box);

          // The case that :focus-visible alone does not tell from Space, as measured in Chromium
          expect(clicks).toEqual([{ detail: 1, focusVisible: true }]);
          await expectNoMove(user, box, moves, keptIds);
        },
      );

      it.each([
        { action: 'a click on the box, not reached with Tab', part: 'box', isTabbed: false },
        { action: 'Tab, then a click on the label', part: 'label', isTabbed: true },
      ])(
        'moves no focus after $action, as its focus is not visible',
        async ({ part, isTabbed }) => {
          const user = userEvent.setup();
          const { group, box, keptIds } = await openWith(kind, 'middle');
          if (isTabbed) await tabToBox(user, box);
          hideFocus(box);
          const clicks = recordClicks(box);
          const moves = spyOnFocusMoves(group, box);
          await user.click(part === 'box' ? box : box.labels![0]!);

          // The browser passes a click on the label on to the box, with its count
          expect(clicks).toEqual([{ detail: 1, focusVisible: false }]);
          await expectNoMove(user, box, moves, keptIds);
        },
      );

      // Space gives no count, but neither does box.click(), nor maybe assistive technology
      it('follows :focus-visible when the click has no count', async () => {
        const user = userEvent.setup();
        const { box } = await openWith(kind, 'middle');
        await tabToBox(user, box);
        const clicks = recordClicks(box);
        act(() => box.click());

        expect(clicks).toEqual([{ detail: 0, focusVisible: true }]);
        expect(control('Plantation')).toHaveFocus();
      });

      it('moves no focus when the click has no count and the focus is not visible', async () => {
        const user = userEvent.setup();
        const { group, box, keptIds } = await openWith(kind, 'middle');
        await tabToBox(user, box);
        hideFocus(box);
        const clicks = recordClicks(box);
        const moves = spyOnFocusMoves(group, box);
        act(() => box.click());

        expect(clicks).toEqual([{ detail: 0, focusVisible: false }]);
        await expectNoMove(user, box, moves, keptIds);
      });
    });

    it('keeps the focus on a box that stays, unticked or ticked again', async () => {
      const user = userEvent.setup();
      const { group } = await openWith('empty', 'middle');
      const havana = boxOf(group, 'Havana');
      await tabToBox(user, havana);
      await user.keyboard(' ');
      expect(havana).not.toBeChecked();
      expect(havana).toHaveFocus();
      await user.keyboard(' ');
      expect(havana).toBeChecked();
      expect(havana).toHaveFocus();
    });
  });

  describe('while the form is open', () => {
    beforeEach(() => {
      mockApiResponse('get', '/api/bottles', [HAVANA, DIPLOMATICO, LAGAVULIN]);
      mockCocktail(recipePreferring());
    });

    /** Fills the recipe up to the two ticked bottles of its second line, without saving. */
    async function fillRecipe(
      user: ReturnType<typeof userEvent.setup>,
      mode: Mode,
      language: Language = 'en',
    ) {
      const texts = TEXTS[language];
      const isCreation = mode === 'creation';
      renderAt(isCreation ? '/admin/cocktails/new' : '/admin/cocktails/42');
      const name = await screen.findByRole('textbox', { name: texts.name });
      await user.clear(name);
      await user.type(name, 'Daiquiri');
      await user.type(screen.getByRole('textbox', { name: texts.notes }), 'Serve cold');
      if (isCreation) {
        const addLine = screen.getByRole('button', { name: texts.addLine });
        await user.click(addLine);
        await user.selectOptions(screen.getByRole('combobox', { name: texts.item }), '1');
        await user.click(addLine);
        await user.selectOptions(
          screen.getAllByRole('combobox', { name: texts.source })[1]!,
          'CATEGORY',
        );
        await user.selectOptions(screen.getByRole('combobox', { name: texts.category }), '1');
      }
      for (const [index, quantity] of ['2', '7'].entries()) {
        const input = screen.getAllByRole('spinbutton', { name: texts.quantity })[index]!;
        await user.clear(input);
        await user.type(input, quantity);
      }
      await user.click(screen.getByRole('checkbox', { name: 'Havana' }));
      await user.click(screen.getByRole('checkbox', { name: 'Diplomatico' }));
      return screen.getByRole('checkbox', { name: 'Diplomatico' }).closest('fieldset')!;
    }

    /** Moves the bottle in another tab: the lists of this form are not read again. */
    function moveInAnotherTab() {
      mockApiResponse('get', '/api/bottles', [HAVANA, moved(DIPLOMATICO), LAGAVULIN]);
      refuseMovedBottle(DIPLOMATICO);
    }

    function expectTypedValues(language: Language = 'en') {
      const texts = TEXTS[language];
      expect(screen.getByRole('textbox', { name: texts.name })).toHaveValue('Daiquiri');
      expect(screen.getByRole('textbox', { name: texts.notes })).toHaveValue('Serve cold');
      expect(screen.getByRole('combobox', { name: texts.item })).toHaveValue('1');
      expect(screen.getByRole('combobox', { name: texts.category })).toHaveValue('1');
      expect(
        screen
          .getAllByRole<HTMLInputElement>('spinbutton', { name: texts.quantity })
          .map((input) => input.value),
      ).toEqual(['2', '7']);
    }

    /** The recipe as filled, with these bottles preferred on its second line. */
    const recipeWith = (preferredBottleIds: number[]) =>
      expect.objectContaining({
        name: 'Daiquiri',
        notes: 'Serve cold',
        ingredients: [
          expect.objectContaining({ ingredientId: 1, quantity: 2 }),
          expect.objectContaining({ categoryId: 1, quantity: 7, preferredBottleIds }),
        ],
      });

    it.each<[Mode, Language]>([
      ['creation', 'en'],
      ['creation', 'fr'],
      ['edition', 'en'],
      ['edition', 'fr'],
    ])(
      'names the line, keeps the form and saves once unticked (%s, %s)',
      async (mode, language) => {
        const user = userEvent.setup();
        const texts = TEXTS[language];
        await i18n.changeLanguage(language);
        const preferred = await fillRecipe(user, mode, language);
        moveInAnotherTab();
        const bottlesRead = captureRequest('get', '/api/bottles');
        const categoriesRead = captureRequest('get', '/api/categories');
        const cocktailRead = captureRequest('get', '/api/cocktails/:id');
        const refused = captureRecipe(mode === 'creation' ? 'post' : 'put');
        await user.click(screen.getByRole('button', { name: texts.save }));

        expect(await screen.findByText(texts.refusal)).toBeInTheDocument();
        expect(screen.queryByText(API_MESSAGES[language])).not.toBeInTheDocument();
        expect(screen.queryByText(/reload|recharge/i)).not.toBeInTheDocument();
        expect(await refused.recipe()).toEqual(recipeWith([1, 2]));

        const movedBox = await screen.findByRole('checkbox', { name: texts.movedBottle });
        expect(boxes(preferred)).toEqual([
          ['Havana', true],
          [texts.movedBottle, true],
        ]);
        expectTypedValues(language);
        expect(bottlesRead.count()).toBe(1);
        expect(categoriesRead.count()).toBe(0);
        expect(cocktailRead.count()).toBe(0);

        await user.click(movedBox);
        expect(boxes(preferred)).toEqual([['Havana', true]]);
        const saved = captureRecipe(mode === 'creation' ? 'post' : 'put');
        await user.click(screen.getByRole('button', { name: texts.save }));

        expect(await screen.findByText('cocktail list')).toBeInTheDocument();
        expect(await saved.recipe()).toEqual(recipeWith([1]));
      },
    );

    it.each<[string, () => void]>([
      ['the network drops', () => mockNetworkError('get', '/api/bottles')],
      ['the server fails', () => mockApiError('get', '/api/bottles', 500, 'Server error')],
    ])('keeps the form and the box when %s as the bottles are read again', async (_case, fail) => {
      const user = userEvent.setup();
      const preferred = await fillRecipe(user, 'edition');
      moveInAnotherTab();
      fail();
      const bottlesRead = captureRequest('get', '/api/bottles');
      await save(user);

      expect(await screen.findByText(TEXTS.en.refusal)).toBeInTheDocument();
      await waitFor(() => expect(bottlesRead.count()).toBe(1));
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
      // Its new category is unknown, but it can be unticked all the same
      expect(boxes(preferred)).toEqual([
        ['Havana', true],
        ['Diplomatico', true],
      ]);
      expectTypedValues();

      await user.click(within(preferred).getByRole('checkbox', { name: 'Diplomatico' }));
      const saved = captureRecipe('put');
      await save(user);
      expect(await screen.findByText('cocktail list')).toBeInTheDocument();
      expect(await saved.recipe()).toEqual(recipeWith([1]));
    });

    it('reads the bottles again only for that refusal, and keeps the form after any other failure', async () => {
      const user = userEvent.setup();
      const preferred = await fillRecipe(user, 'creation');
      const bottlesRead = captureRequest('get', '/api/bottles');
      mockApiResponse(
        'post',
        '/api/cocktails',
        { error: 'Refused', details: [{ line: 1, field: 'preferredBottleIds', id: 2 }] },
        400,
      );
      await save(user);
      expect(
        await screen.findByText(
          'Row 2, Preferred bottles: this item no longer exists, choose another one',
        ),
      ).toBeInTheDocument();

      mockNetworkError('post', '/api/cocktails');
      const dropped = captureRecipe('post');
      await save(user);
      await waitFor(() => expect(dropped.count()).toBe(1));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());

      expect(bottlesRead.count()).toBe(0);
      expect(boxes(preferred)).toEqual([
        ['Havana', true],
        ['Diplomatico', true],
      ]);
      // The box is still there: the refused bottle needs no second control
      expect(
        screen.getByText('Bottle no. 2 was not found during an earlier save attempt'),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Remove this preference' }),
      ).not.toBeInTheDocument();
      expectTypedValues();
    });
  });
});
