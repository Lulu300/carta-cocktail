import { describe, it, expect, vi, afterEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { createTestQueryClient, screen, waitFor, within } from '../../test/test-utils';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { axe } from '../../test/axe';
import { mockApiError, mockApiResponse, mockItemInUse } from '../../test/msw/utils';
import { qk } from '../../queries/keys';
import { categories as categoriesApi } from '../../services/api';
import type { DeletionImpact } from '../../types';
import { useForcedDelete, useForcedDeleteCrudMutations } from './useForcedDelete';

const CATEGORY_PATH = '/api/categories/:id';
const usedByRecipes: DeletionImpact = {
  cocktails: [
    { id: 4, name: 'Moscow Mule', removedLines: 1 },
    { id: 5, name: 'Mojito', removedLines: 2 },
  ],
  bottles: [],
  menus: [],
};
const holdsBottles: DeletionImpact = {
  cocktails: [],
  bottles: [{ id: 7, name: 'Absolut' }],
  menus: [],
};
const listedInMenus: DeletionImpact['menus'] = [
  { id: 2, name: 'Winter menu', isPublic: true },
  { id: 3, name: 'Terrace', isPublic: false },
];

function DeleteButton() {
  const deleteCategory = useForcedDelete({
    deleteItem: categoriesApi.delete,
    invalidates: [qk.categories],
    deletedMessage: 'categories.deleted',
  });
  return <button onClick={() => deleteCategory({ id: 3, name: 'Vodka' })}>delete-category</button>;
}

function renderButton() {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const view = renderWithFeedback(<DeleteButton />, { queryClient });
  const refreshedKeys = () => invalidate.mock.calls.map(([filters]) => filters?.queryKey);
  return { ...view, refreshedKeys };
}

async function requestDeletion(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'delete-category' }));
}

function forcedConfirmation() {
  return screen.getByRole('alertdialog');
}

function deleteAnywayButton() {
  return within(forcedConfirmation()).getByRole('button', { name: 'Delete anyway' });
}

afterEach(clearToasts);

describe('useForcedDelete', () => {
  it('deletes an unused item and refreshes the queries of the page', async () => {
    const user = userEvent.setup();
    const { refreshedKeys } = renderButton();

    await requestDeletion(user);

    expect(await screen.findByText('Category deleted')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(refreshedKeys()).toEqual([qk.categories]);
  });

  it('lists the cocktails an item is used by, with the lines each one loses', async () => {
    const user = userEvent.setup();
    mockItemInUse(CATEGORY_PATH, usedByRecipes);
    const { container } = renderButton();

    await requestDeletion(user);

    const confirmation = await screen.findByRole('alertdialog', {
      name: 'Delete “Vodka” anyway?',
    });
    expect(confirmation).toHaveAccessibleDescription(
      'These recipes will lose the matching lines and become incomplete. This action cannot be undone.',
    );
    expect(confirmation).toHaveTextContent('2 cocktails changed:');
    expect(confirmation).toHaveTextContent('Moscow Mule: 1 line removed');
    expect(confirmation).toHaveTextContent('Mojito: 2 lines removed');
    expect(
      within(confirmation).getByRole('checkbox', {
        name: 'I understand that these recipes will be changed',
      }),
    ).not.toBeChecked();
    expect(within(confirmation).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('keeps "Delete anyway" disabled until the risks are acknowledged', async () => {
    const user = userEvent.setup();
    mockItemInUse(CATEGORY_PATH, usedByRecipes);
    renderButton();

    await requestDeletion(user);
    await screen.findByRole('alertdialog');

    expect(deleteAnywayButton()).toBeDisabled();
    await user.click(within(forcedConfirmation()).getByRole('checkbox'));
    expect(deleteAnywayButton()).toBeEnabled();
  });

  it('forces the deletion once confirmed, summarises its impact and refreshes the recipes', async () => {
    const user = userEvent.setup();
    const requests = mockItemInUse(CATEGORY_PATH, usedByRecipes);
    const { refreshedKeys } = renderButton();

    await requestDeletion(user);
    await screen.findByRole('alertdialog');
    await user.click(within(forcedConfirmation()).getByRole('checkbox'));
    await user.click(deleteAnywayButton());

    expect(await screen.findByText('Category deleted: 2 cocktails changed.')).toBeInTheDocument();
    expect(requests.map((url) => url.search)).toEqual(['', '?force=true']);
    expect(refreshedKeys()).toEqual([
      qk.categories,
      qk.cocktails,
      qk.availability,
      qk.shortages,
      qk.bottles,
      qk.menus,
    ]);
  });

  it('lists the bottles of a category and counts them in the summary', async () => {
    const user = userEvent.setup();
    mockItemInUse(CATEGORY_PATH, holdsBottles);
    renderButton();

    await requestDeletion(user);

    const confirmation = await screen.findByRole('alertdialog');
    expect(confirmation).toHaveAccessibleDescription(
      'The bottles of this category will be deleted too. This action cannot be undone.',
    );
    expect(confirmation).toHaveTextContent('1 bottle deleted:');
    expect(within(confirmation).getByRole('listitem')).toHaveTextContent('Absolut');
    await user.click(
      within(confirmation).getByRole('checkbox', {
        name: 'I understand that these bottles will be deleted',
      }),
    );
    await user.click(deleteAnywayButton());

    expect(await screen.findByText('Category deleted: 1 bottle deleted.')).toBeInTheDocument();
  });

  it('links each recipe and bottle to its editor, and cancels the deletion when one is followed', async () => {
    const user = userEvent.setup();
    const requests = mockItemInUse(CATEGORY_PATH, {
      cocktails: usedByRecipes.cocktails,
      bottles: holdsBottles.bottles,
      menus: [],
    });
    renderButton();

    await requestDeletion(user);

    const confirmation = await screen.findByRole('alertdialog');
    expect(within(confirmation).getByRole('link', { name: 'Absolut' })).toHaveAttribute(
      'href',
      '/admin/bottles?edit=7',
    );
    await user.click(within(confirmation).getByRole('link', { name: 'Mojito: 2 lines removed' }));

    expect(window.location.pathname).toBe('/admin/cocktails/5');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(
      await within(screen.getByRole('status')).findByText(/^Nothing was deleted\./),
    ).toBeInTheDocument();
    expect(requests).toHaveLength(1);
    window.history.replaceState(null, '', '/');
  });

  it('lists the menus the deletion changes, published ones marked', async () => {
    const user = userEvent.setup();
    mockItemInUse(CATEGORY_PATH, { ...holdsBottles, menus: listedInMenus });
    renderButton();

    await requestDeletion(user);

    const confirmation = await screen.findByRole('alertdialog');
    expect(confirmation).toHaveTextContent('2 menus changed:');
    const items = within(confirmation)
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(items).toEqual(['Absolut', 'Winter menu (published)', 'Terrace']);
  });

  it('asks to accept both the changed recipes and the deleted bottles of a category', async () => {
    const user = userEvent.setup();
    mockItemInUse(CATEGORY_PATH, {
      cocktails: usedByRecipes.cocktails,
      bottles: holdsBottles.bottles,
      menus: [],
    });
    renderButton();

    await requestDeletion(user);

    const confirmation = await screen.findByRole('alertdialog');
    expect(confirmation).toHaveAccessibleDescription(
      'These recipes will lose the matching lines and become incomplete. The bottles of this category will be deleted too. This action cannot be undone.',
    );
    await user.click(
      within(confirmation).getByRole('checkbox', {
        name: 'I understand that these recipes will be changed and these bottles deleted',
      }),
    );
    await user.click(deleteAnywayButton());

    expect(
      await screen.findByText('Category deleted: 1 bottle deleted, 2 cocktails changed.'),
    ).toBeInTheDocument();
  });

  it('deletes nothing when cancelled and says so in a neutral toast that keeps the list', async () => {
    const user = userEvent.setup();
    const requests = mockItemInUse(CATEGORY_PATH, usedByRecipes, 'Used by cocktail recipes');
    const { refreshedKeys } = renderButton();

    await requestDeletion(user);
    await screen.findByRole('alertdialog');
    await user.click(within(forcedConfirmation()).getByRole('button', { name: 'Cancel' }));

    expect(
      await within(screen.getByRole('status')).findByText(
        'Nothing was deleted. Used by these cocktails: Moscow Mule, Mojito.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
    expect(requests).toHaveLength(1);
    expect(refreshedKeys()).toEqual([]);
  });

  it('does not offer to force a conflict that lists nothing, such as an older backend', async () => {
    const user = userEvent.setup();
    mockApiError('delete', CATEGORY_PATH, 409, 'Conflict');
    renderButton();

    await requestDeletion(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('Conflict');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('reports a forced deletion that fails', async () => {
    const user = userEvent.setup();
    mockItemInUse(CATEGORY_PATH, usedByRecipes);
    renderButton();
    await requestDeletion(user);
    await screen.findByRole('alertdialog');
    mockApiResponse('delete', CATEGORY_PATH, { error: 'Database is locked' }, 500);

    await user.click(within(forcedConfirmation()).getByRole('checkbox'));
    await user.click(deleteAnywayButton());

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Database is locked'));
  });
});

describe('useForcedDeleteCrudMutations', () => {
  function CrudDeleteButton() {
    const { remove } = useForcedDeleteCrudMutations({
      key: qk.categories,
      api: categoriesApi,
      invalidates: [qk.availability],
      messages: {
        created: 'categories.created',
        updated: 'categories.updated',
        deleted: 'categories.deleted',
      },
    });
    return <button onClick={() => remove({ id: 3, name: 'Vodka' })}>delete-category</button>;
  }

  it('refreshes the entity list and the extra keys declared once, and shows the deleted toast', async () => {
    mockApiResponse('delete', CATEGORY_PATH, { impact: { cocktails: [], bottles: [], menus: [] } });
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    renderWithFeedback(<CrudDeleteButton />, { queryClient });

    await requestDeletion(userEvent.setup());

    expect(await screen.findByText('Category deleted')).toBeInTheDocument();
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      qk.categories,
      qk.availability,
    ]);
  });
});
