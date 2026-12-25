import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { fireEvent, screen, waitFor, within } from '../../test/test-utils';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { buildIngredientListItem } from '../../test/factories';
import {
  captureRequest,
  mockApiError,
  mockApiPending,
  mockApiResponse,
  mockItemInUse,
  mockNetworkError,
} from '../../test/msw/utils';
import i18n from '../../i18n';
import IngredientsPage from './IngredientsPage';

const lime = buildIngredientListItem({
  id: 1,
  name: 'Lime',
  icon: '🍋',
  isAvailable: true,
  cocktails: [
    { id: 10, name: 'Mojito' },
    { id: 11, name: 'Daiquiri' },
  ],
});
const sugar = buildIngredientListItem({
  id: 2,
  name: 'Sugar',
  nameTranslations: { fr: 'Sucre', en: 'Sugar' },
  icon: null,
  isAvailable: false,
});

function renderPage() {
  return renderWithFeedback(<IngredientsPage />);
}

async function renderLoadedPage() {
  renderPage();
  await screen.findByText('Lime');
}

function dialog() {
  return screen.getByRole('dialog');
}

async function confirmDeletion(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
  const confirmation = await screen.findByRole('alertdialog');
  expect(confirmation).toHaveAccessibleDescription('Delete the ingredient “Lime”?');
  await user.click(within(confirmation).getByRole('button', { name: 'Delete' }));
}

beforeEach(() => {
  mockApiResponse('get', '/api/ingredients', [lime, sugar]);
});

afterEach(clearToasts);

describe('IngredientsPage', () => {
  it('shows a card per ingredient, with a default icon', async () => {
    await renderLoadedPage();
    expect(screen.getByRole('heading', { name: 'Ingredients' })).toBeInTheDocument();
    expect(screen.getByText('Sugar')).toBeInTheDocument();
    expect(screen.getByText('🍋')).toBeInTheDocument();
    expect(screen.getByText('📦')).toBeInTheDocument();
  });

  it('never shows "no results" while the ingredients are loading', () => {
    mockApiPending('get', '/api/ingredients');
    renderPage();

    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByText('No results')).not.toBeInTheDocument();
  });

  it('shows "no results" once loaded without ingredients', async () => {
    mockApiResponse('get', '/api/ingredients', []);
    renderPage();
    expect(await screen.findByText('No results')).toBeInTheDocument();
  });

  it('shows a load error with a retry button', async () => {
    const user = userEvent.setup();
    mockNetworkError('get', '/api/ingredients');
    renderPage();
    const retry = await screen.findByRole('button', { name: 'Retry' });

    mockApiResponse('get', '/api/ingredients', [lime, sugar]);
    await user.click(retry);

    expect(await screen.findByText('Lime')).toBeInTheDocument();
  });

  it('shows the availability filters with their counts', async () => {
    await renderLoadedPage();
    expect(screen.getByText('All')).toBeInTheDocument();
    expect(screen.getAllByText('(1)')).toHaveLength(2);
  });

  it('filters the available and the unavailable ingredients', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();

    await user.click(screen.getByRole('button', { name: /^Available/ }));
    expect(screen.getByText('Lime')).toBeInTheDocument();
    expect(screen.queryByText('Sugar')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Unavailable/ }));
    expect(screen.getByText('Sugar')).toBeInTheDocument();
    expect(screen.queryByText('Lime')).not.toBeInTheDocument();
  });

  it('filters by search term', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();

    await user.type(screen.getByPlaceholderText('Search...'), 'lim');

    expect(screen.getByText('Lime')).toBeInTheDocument();
    expect(screen.queryByText('Sugar')).not.toBeInTheDocument();
  });

  it('says in how many cocktails each ingredient is used, and what its switch does', async () => {
    await renderLoadedPage();

    expect(screen.getByText('In 2 cocktails')).toBeInTheDocument();
    expect(screen.getByText('In no cocktail')).toBeInTheDocument();
    expect(
      screen.getByText(/An unavailable ingredient makes the cocktails that use it unavailable/),
    ).toBeInTheDocument();
  });

  it('asks before making every ingredient unavailable, counting the ingredients and the cocktails', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/ingredients/availability-impact', {
      ingredientIds: [1],
      cocktails: [
        { id: 11, name: 'Daiquiri' },
        { id: 10, name: 'Mojito' },
      ],
    });
    mockApiResponse('post', '/api/ingredients/bulk-availability', {
      message: 'OK',
      updated: 1,
      ids: [1],
    });
    await renderLoadedPage();
    const preview = captureRequest('get', '/api/ingredients/availability-impact');
    const switched = captureRequest('post', '/api/ingredients/bulk-availability');
    const reloaded = captureRequest('get', '/api/ingredients');

    await user.click(screen.getByRole('button', { name: 'All unavailable' }));

    const question = await screen.findByRole('alertdialog', {
      name: 'Make 1 ingredient unavailable?',
    });
    expect((await preview.url).searchParams.get('available')).toBe('false');
    expect(question).toHaveTextContent('2 cocktails will become unavailable:');
    expect(question).toHaveTextContent('Daiquiri · Mojito');
    expect(switched.count()).toBe(0);

    await user.click(within(question).getByRole('button', { name: 'Make it unavailable' }));

    expect(await switched.body).toEqual({ available: false, ids: [1] });
    expect(await screen.findByText('1 ingredient made unavailable')).toBeInTheDocument();
    await waitFor(() => expect(reloaded.count()).toBe(1));
  });

  it('undoes "All unavailable" by switching back only the ingredients it changed', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/ingredients/availability-impact', {
      ingredientIds: [1],
      cocktails: [],
    });
    mockApiResponse('post', '/api/ingredients/bulk-availability', {
      message: 'OK',
      updated: 1,
      ids: [1],
    });
    await renderLoadedPage();

    await user.click(screen.getByRole('button', { name: 'All unavailable' }));
    const question = await screen.findByRole('alertdialog');
    expect(question).toHaveTextContent('No cocktail changes.');
    await user.click(within(question).getByRole('button', { name: 'Make it unavailable' }));
    const undo = await screen.findByRole('button', { name: 'Undo' });
    const restored = captureRequest('post', '/api/ingredients/bulk-availability');
    await user.click(undo);

    expect(await restored.body).toEqual({ available: true, ids: [1] });
    expect(await screen.findByText('Previous availability restored')).toBeInTheDocument();
  });

  it('asks before making every ingredient available, in the words of that action', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/ingredients/availability-impact', {
      ingredientIds: [2, 3],
      cocktails: [{ id: 12, name: 'Old Fashioned' }],
    });
    await renderLoadedPage();
    const preview = captureRequest('get', '/api/ingredients/availability-impact');

    await user.click(screen.getByRole('button', { name: 'All available' }));

    const question = await screen.findByRole('alertdialog', {
      name: 'Make 2 ingredients available?',
    });
    expect((await preview.url).searchParams.get('available')).toBe('true');
    expect(question).toHaveTextContent('1 cocktail will become available again:');
    expect(within(question).getByRole('button', { name: 'Make them available' })).toBeEnabled();
  });

  it('changes nothing when the confirmation is cancelled', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/ingredients/availability-impact', {
      ingredientIds: [1],
      cocktails: [],
    });
    await renderLoadedPage();
    const switched = captureRequest('post', '/api/ingredients/bulk-availability');

    await user.click(screen.getByRole('button', { name: 'All unavailable' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
    );

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(switched.count()).toBe(0);
  });

  it('says so without asking when every ingredient is already in the state asked', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const switched = captureRequest('post', '/api/ingredients/bulk-availability');

    await user.click(screen.getByRole('button', { name: 'All available' }));

    expect(await screen.findByText('Every ingredient is already available.')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(switched.count()).toBe(0);
  });

  it('shows an error toast when the preview of a bulk switch fails', async () => {
    const user = userEvent.setup();
    mockApiError('get', '/api/ingredients/availability-impact', 500, 'Server down');
    await renderLoadedPage();

    await user.click(screen.getByRole('button', { name: 'All unavailable' }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Server down'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('toggles the availability of an ingredient by clicking its card, then says what it did to the cocktails', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/ingredients/availability-impact', {
      ingredientIds: [1],
      cocktails: [
        { id: 11, name: 'Daiquiri' },
        { id: 10, name: 'Mojito' },
      ],
    });
    await renderLoadedPage();
    const preview = captureRequest('get', '/api/ingredients/availability-impact');
    const updated = captureRequest('put', '/api/ingredients/:id');
    const reloaded = captureRequest('get', '/api/ingredients');

    await user.click(screen.getByText('Lime'));

    const previewUrl = await preview.url;
    expect(previewUrl.searchParams.get('available')).toBe('false');
    expect(previewUrl.searchParams.get('ids')).toBe('1');
    expect((await updated.url).pathname).toBe('/api/ingredients/1');
    expect(await updated.body).toEqual({ isAvailable: false });
    expect(
      await screen.findByText('Lime unavailable: 2 cocktails become unavailable.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(reloaded.count()).toBe(1));
  });

  it('says when switching an ingredient back on changes no cocktail', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();

    await user.click(screen.getByText('Sugar'));

    expect(await screen.findByText('Sugar available: no cocktail changes.')).toBeInTheDocument();
  });

  it('toggles the availability from the keyboard with a switch named after the ingredient', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const updated = captureRequest('put', '/api/ingredients/:id');
    const limeSwitch = screen.getByRole('switch', { name: 'Lime' });
    expect(limeSwitch).toHaveAttribute('aria-checked', 'true');

    limeSwitch.focus();
    await user.keyboard(' ');

    expect((await updated.url).pathname).toBe('/api/ingredients/1');
    expect(await updated.body).toEqual({ isAvailable: false });
  });

  it('names the search field, marks the active filter and announces the number of ingredients', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();

    expect(screen.getByRole('searchbox', { name: 'Search ingredients' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: /Available/ }));
    expect(screen.getByRole('button', { name: /Available/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await screen.findByText(/^\d+ results?$/)).toHaveAttribute('aria-live', 'polite');
  });

  it('shows an error toast when the toggle fails', async () => {
    const user = userEvent.setup();
    mockApiError('put', '/api/ingredients/:id', 500, 'Server down');
    await renderLoadedPage();

    await user.click(screen.getByText('Sugar'));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Server down'));
  });

  it('creates an ingredient with its icon and confirms with a toast', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const created = captureRequest('post', '/api/ingredients');
    await user.click(screen.getByRole('button', { name: 'Add Ingredient' }));

    await user.type(within(dialog()).getByLabelText(/Name/), 'Mint');
    await user.click(within(dialog()).getByText('🌿'));
    await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

    expect(await created.body).toEqual({ name: 'Mint', icon: '🌿', nameTranslations: null });
    expect(await screen.findByText('Ingredient created')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sends a single request on a fast double click on save', async () => {
    const user = userEvent.setup();
    mockApiPending('post', '/api/ingredients');
    const created = captureRequest('post', '/api/ingredients');
    await renderLoadedPage();
    await user.click(screen.getByRole('button', { name: 'Add Ingredient' }));
    await user.type(within(dialog()).getByLabelText(/Name/), 'Mint');
    const save = within(dialog()).getByRole('button', { name: 'Save' });

    fireEvent.click(save);
    fireEvent.click(save);

    await waitFor(() => expect(save).toBeDisabled());
    expect(created.count()).toBe(1);
  });

  it.each([
    ['en', 'Add Ingredient', /^Name/, 'Save', 'Dismiss error'],
    ['fr', 'Ajouter un ingrédient', /^Nom/, 'Enregistrer', 'Masquer l’erreur'],
  ] as const)(
    'dismisses the refusal without losing the ingredient in %s',
    async (language, add, name, save, dismiss) => {
      await i18n.changeLanguage(language);
      const user = userEvent.setup();
      mockApiError('post', '/api/ingredients', 409, 'Conflict');
      await renderLoadedPage();
      await user.click(screen.getByRole('button', { name: add }));
      const modal = within(dialog());
      const input = modal.getByRole('textbox', { name });
      await user.type(input, 'Mint');
      const submit = modal.getByRole('button', { name: save });
      await user.click(submit);
      await modal.findByText('Conflict');
      await user.click(modal.getByRole('button', { name: dismiss }));
      expect(submit).toHaveFocus();
      expect(input).toHaveValue('Mint');
      expect(screen.queryByText('Conflict')).not.toBeInTheDocument();
    },
  );

  it('updates an ingredient, keeping its translations, and confirms with a toast', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const updated = captureRequest('put', '/api/ingredients/:id');
    await user.click(screen.getAllByRole('button', { name: 'Edit' })[1]!);

    const name = within(dialog()).getByDisplayValue('Sugar');
    await user.clear(name);
    await user.type(name, 'Cane sugar');
    await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

    expect((await updated.url).pathname).toBe('/api/ingredients/2');
    expect(await updated.body).toEqual({
      name: 'Cane sugar',
      icon: null,
      nameTranslations: { fr: 'Sucre', en: 'Sugar' },
    });
    expect(await screen.findByText('Ingredient updated')).toBeInTheDocument();
    // The edit button does not toggle the card it sits on.
    expect(updated.count()).toBe(1);
  });

  it('deletes an ingredient after confirmation, confirms with a toast and reloads the list', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const deleted = captureRequest('delete', '/api/ingredients/:id');
    const updated = captureRequest('put', '/api/ingredients/:id');
    const reloaded = captureRequest('get', '/api/ingredients');

    await confirmDeletion(user);

    expect(await screen.findByText('Ingredient deleted')).toBeInTheDocument();
    expect((await deleted.url).pathname).toBe('/api/ingredients/1');
    // The delete button does not toggle the card it sits on.
    expect(updated.count()).toBe(0);
    await waitFor(() => expect(reloaded.count()).toBe(1));
  });

  it('does not delete when the dialog is cancelled', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const deleted = captureRequest('delete', '/api/ingredients/:id');

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
    );

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(deleted.count()).toBe(0);
  });

  it('deletes an ingredient in use once the forced deletion is confirmed', async () => {
    const user = userEvent.setup();
    const requests = mockItemInUse('/api/ingredients/:id', {
      cocktails: [{ id: 5, name: 'Mojito', removedLines: 1 }],
      bottles: [],
      menus: [],
    });
    await renderLoadedPage();
    const reloaded = captureRequest('get', '/api/ingredients');

    await confirmDeletion(user);
    const forced = await screen.findByRole('alertdialog', { name: 'Delete “Lime” anyway?' });
    await user.click(within(forced).getByRole('checkbox'));
    await user.click(within(forced).getByRole('button', { name: 'Delete anyway' }));

    expect(await screen.findByText('Ingredient deleted: 1 cocktail changed.')).toBeInTheDocument();
    expect(requests.map((url) => `${url.pathname}${url.search}`)).toEqual([
      '/api/ingredients/1',
      '/api/ingredients/1?force=true',
    ]);
    await waitFor(() => expect(reloaded.count()).toBe(1));
  });

  it('shows no error when the forced deletion is cancelled, only what still uses it', async () => {
    const user = userEvent.setup();
    mockItemInUse(
      '/api/ingredients/:id',
      {
        cocktails: [{ id: 5, name: 'Mojito', removedLines: 1 }],
        bottles: [],
        menus: [],
      },
      'This ingredient is used by cocktails',
    );
    await renderLoadedPage();

    await confirmDeletion(user);
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
    );

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Nothing was deleted. Used by these cocktails: Mojito.',
      ),
    );
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
  });

  it('collapses the translations block again when another ingredient is opened', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();

    await user.click(screen.getAllByRole('button', { name: 'Edit' })[1]!);
    await user.click(within(dialog()).getByRole('button', { name: 'Translations' }));
    expect(within(dialog()).getByLabelText('Français')).toHaveValue('Sucre');
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);

    expect(within(dialog()).queryByLabelText('Français')).not.toBeInTheDocument();
  });
});
