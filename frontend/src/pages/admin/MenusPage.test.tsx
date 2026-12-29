import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { createTestQueryClient, fireEvent, screen, waitFor, within } from '../../test/test-utils';
import { qk } from '../../queries/keys';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { buildCocktailDetail, buildMenuOverview } from '../../test/factories';
import {
  captureRequest,
  holdApiResponse,
  mockApiError,
  mockApiPending,
  mockApiResponse,
} from '../../test/msw/utils';
import i18n from '../../i18n';
import { axe } from '../../test/axe';
import MenusPage from './MenusPage';

const aperitifs = buildMenuOverview({
  id: 1,
  name: 'Apéritifs',
  slug: 'aperitifs',
  type: 'APEROS',
  _count: { cocktails: 0, bottles: 5 },
});
const digestifs = buildMenuOverview({
  id: 2,
  name: 'Digestifs',
  slug: 'digestifs',
  type: 'DIGESTIFS',
  isPublic: false,
  _count: { cocktails: 0, bottles: 2 },
});
const summer = buildMenuOverview({
  id: 3,
  name: 'Summer Menu',
  slug: 'summer',
  description: 'Summer cocktails',
  _count: { cocktails: 8, bottles: 0 },
  visibleCount: { cocktails: 7, bottles: 0 },
});
const summerAperos = buildMenuOverview({
  id: 4,
  name: 'Summer Aperos',
  slug: 'summer-aperos',
  type: 'APEROS',
  _count: { cocktails: 0, bottles: 3 },
  visibleCount: { cocktails: 0, bottles: 1 },
});

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  return renderWithFeedback(<MenusPage />);
}

async function renderLoadedPage() {
  renderPage();
  await screen.findByText('Summer Menu');
}

function dialog() {
  return screen.getByRole('dialog');
}

async function fillCreateForm(user: User, name: string, slug: string) {
  await user.click(screen.getByRole('button', { name: 'Add Menu' }));
  await user.type(within(dialog()).getByLabelText(/Name/), name);
  await user.type(within(dialog()).getByLabelText(/Menu address/), slug);
}

beforeEach(() => {
  window.history.pushState({}, '', '/admin/menus');
  mockApiResponse('get', '/api/menus', [aperitifs, digestifs, summer, summerAperos]);
});

afterEach(clearToasts);

describe('MenusPage', () => {
  it('lists the menus with their type, visibility and content', async () => {
    await renderLoadedPage();
    expect(screen.getByRole('heading', { name: 'Menus' })).toBeInTheDocument();
    expect(screen.getByText('Cocktails')).toBeInTheDocument();
    expect(screen.getAllByText('Aperitifs')).toHaveLength(2);
    expect(screen.getAllByText('Digestifs')).toHaveLength(2);
    expect(screen.getAllByText('Yes')).toHaveLength(3);
    expect(screen.getAllByText('No')).toHaveLength(1);
    expect(screen.getByText('5 bottles')).toBeInTheDocument();
  });

  it('counts the items guests see, as the home page does, then the others (U26)', async () => {
    await renderLoadedPage();

    expect(screen.getByRole('cell', { name: '7 cocktails · 1 hidden' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '1 bottle · 2 hidden or empty' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '5 bottles' })).toBeInTheDocument();
  });

  it('links each address to the public page, a preview for an unpublished menu (U26)', async () => {
    await renderLoadedPage();

    expect(screen.getByRole('columnheader', { name: /Menu address/ })).toBeInTheDocument();
    const published = screen.getByRole('link', { name: '/menu/summer' });
    expect(published).toHaveAttribute('href', '/menu/summer');
    expect(published).toHaveAttribute('title', 'Public URL');
    const unpublished = screen.getByRole('link', { name: '/menu/digestifs' });
    expect(unpublished).toHaveAttribute('href', '/menu/digestifs');
    expect(unpublished).toHaveAttribute(
      'title',
      'Preview: guests cannot see this menu until it is published',
    );
  });

  it('links each menu to its editor, the bottle editor for a bottle menu', async () => {
    await renderLoadedPage();
    const editLinks = screen.getAllByRole('link', { name: 'Edit' });
    expect(editLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/admin/menus/1/bottles',
      '/admin/menus/2/bottles',
      '/admin/menus/3',
      '/admin/menus/4/bottles',
    ]);
    expect(screen.getByRole('link', { name: 'Summer Menu' })).toHaveAttribute(
      'href',
      '/admin/menus/3',
    );
  });

  it('marks the system menus and offers no deletion for them, unlike a personal bottle menu', async () => {
    await renderLoadedPage();
    expect(screen.getAllByText('(system menu, filled by the checked bottles)')).toHaveLength(2);
    const rows = screen.getAllByRole('row').slice(1);
    const deletable = rows.filter((row) => within(row).queryByRole('button', { name: 'Delete' }));
    expect(deletable.map((row) => within(row).getAllByRole('link')[0]!.textContent)).toEqual([
      'Summer Menu',
      'Summer Aperos',
    ]);
  });

  it('never shows "no results" while the menus are loading', () => {
    mockApiPending('get', '/api/menus');
    renderPage();
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByText('No results')).not.toBeInTheDocument();
  });

  it('shows "no results" once loaded without menus', async () => {
    mockApiResponse('get', '/api/menus', []);
    renderPage();
    expect(await screen.findByText('No results')).toBeInTheDocument();
  });

  it('ignores accents in menu names and slugs without dropping punctuation', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/menus', [
      buildMenuOverview({ id: 8, name: 'Été', slug: 'summer' }),
      buildMenuOverview({ id: 9, name: 'Summer', slug: 'ete-2026' }),
      digestifs,
    ]);
    renderPage();
    await screen.findByText('Été');
    const search = screen.getByRole('searchbox');
    await user.type(search, 'e\u0301TE');
    expect(screen.getByText('Été')).toBeInTheDocument();
    expect(screen.getByText('Summer')).toBeInTheDocument();
    expect(screen.queryByText('/menu/digestifs')).not.toBeInTheDocument();
    await user.clear(search);
    await user.type(search, '-');
    expect(screen.queryByText('Été')).not.toBeInTheDocument();
    expect(screen.getByText('Summer')).toBeInTheDocument();
  });

  it('filters the menus by name or slug', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();

    await user.type(screen.getByPlaceholderText('Search...'), 'summ');

    expect(screen.getByText('Summer Menu')).toBeInTheDocument();
    expect(
      screen.queryByText('(system menu, filled by the checked bottles)'),
    ).not.toBeInTheDocument();
  });

  it('creates a cocktail menu by default with a cleaned slug, confirms with a toast and opens its editor', async () => {
    const user = userEvent.setup();
    mockApiResponse(
      'post',
      '/api/menus',
      buildMenuOverview({ id: 9, name: 'Winter', slug: 'winter-menu-' }),
      201,
    );
    await renderLoadedPage();
    const created = captureRequest('post', '/api/menus');
    await fillCreateForm(user, 'Winter', 'Winter Menu!');
    await user.type(within(dialog()).getByLabelText('Description'), 'Hot drinks');
    await user.click(within(dialog()).getByRole('switch', { name: 'Public' }));

    await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

    expect(await created.body).toEqual({
      name: 'Winter',
      slug: 'winter-menu-',
      description: 'Hot drinks',
      isPublic: true,
      type: 'COCKTAILS',
    });
    expect(await screen.findByText('Menu created')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe('/admin/menus/9');
  });

  it('creates an aperitifs menu and opens the bottle editor', async () => {
    const user = userEvent.setup();
    mockApiResponse(
      'post',
      '/api/menus',
      buildMenuOverview({
        id: 9,
        name: 'Summer aperitif',
        slug: 'summer-aperitif',
        type: 'APEROS',
      }),
      201,
    );
    await renderLoadedPage();
    const created = captureRequest('post', '/api/menus');
    await fillCreateForm(user, 'Summer aperitif', 'summer-aperitif');
    const type = within(dialog()).getByRole('combobox', { name: 'Type' });
    expect(type).toHaveValue('COCKTAILS');
    expect(type).toHaveAccessibleDescription(
      'Cannot be changed later. Aperitifs and digestifs menus hold bottles, chosen among the bottles checked for their type.',
    );
    expect(
      within(type)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Cocktails', 'Aperitifs', 'Digestifs']);

    await user.selectOptions(type, 'APEROS');
    await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

    expect(await created.body).toEqual({
      name: 'Summer aperitif',
      slug: 'summer-aperitif',
      description: '',
      isPublic: false,
      type: 'APEROS',
    });
    await waitFor(() => expect(window.location.pathname).toBe('/admin/menus/9/bottles'));
  });

  it('keeps a slug conflict in the form until dismissal or cancellation', async () => {
    const user = userEvent.setup();
    mockApiError('post', '/api/menus', 409, 'This slug is already used');
    await renderLoadedPage();
    await fillCreateForm(user, 'Summer 2', 'summer');

    await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

    const modal = within(dialog());
    const dismiss = await modal.findByRole('button', { name: 'Dismiss error' });
    expect(dismiss).toHaveFocus();
    expect(modal.getByRole('alert')).toHaveTextContent('This slug is already used');
    expect(screen.getAllByText('This slug is already used')).toHaveLength(1);
    await user.keyboard('{Enter}');
    expect(modal.getByRole('button', { name: 'Save' })).toHaveFocus();
    expect(modal.getByRole('alert')).toBeEmptyDOMElement();
    expect(modal.getByDisplayValue('summer')).toBeInTheDocument();

    await user.keyboard('{Enter}');
    await modal.findByText('This slug is already used');
    await user.click(modal.getByRole('button', { name: 'Cancel' }));
    await fillCreateForm(user, 'Autumn', 'autumn');
    expect(within(dialog()).getByRole('alert')).toBeEmptyDOMElement();
  });

  it('keeps the French conflict accessible until the corrected address is saved', async () => {
    await i18n.changeLanguage('fr');
    const user = userEvent.setup();
    mockApiError('post', '/api/menus', 409, 'Cette entrée existe déjà');
    await renderLoadedPage();
    await user.click(screen.getByRole('button', { name: 'Ajouter une carte' }));
    const modal = within(dialog());
    await user.type(modal.getByRole('textbox', { name: 'Nom' }), 'Hiver');
    const slug = modal.getByRole('textbox', { name: 'Adresse de la carte' });
    await user.type(slug, 'summer{Enter}');
    expect(await modal.findByRole('button', { name: 'Masquer l’erreur' })).toHaveFocus();
    expect(await axe(dialog())).toHaveNoViolations();
    await user.clear(slug);
    await user.type(slug, 'hiver');
    expect(modal.getByRole('alert')).toHaveTextContent('Cette entrée existe déjà');
    mockApiResponse('post', '/api/menus', buildMenuOverview({ id: 8, slug: 'hiver' }), 201);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(window.location.pathname).toBe('/admin/menus/8'));
    expect(screen.queryByText('Cette entrée existe déjà')).not.toBeInTheDocument();
  });

  it.each([201, 409])(
    'ignores a late %i for a cancelled draft while accepting a new submission',
    async (status) => {
      const user = userEvent.setup();
      const client = createTestQueryClient();
      const release = holdApiResponse(
        'post',
        '/api/menus',
        status === 201 ? summer : { error: 'Old refusal' },
        status,
      );
      renderWithFeedback(<MenusPage />, { queryClient: client });
      await screen.findByText('Summer Menu');
      await fillCreateForm(user, 'Summer', 'summer');
      await user.click(within(dialog()).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(client.isMutating()).toBe(1));
      await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));

      await fillCreateForm(user, 'Winter', 'winter');
      mockApiError('post', '/api/menus', 409, 'New refusal');
      await user.click(within(dialog()).getByRole('button', { name: 'Save' }));
      await within(dialog()).findByText('New refusal');
      release();
      await waitFor(() => expect(client.isMutating()).toBe(0));
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('New refusal');
      expect(screen.queryByText('Old refusal')).not.toBeInTheDocument();
      expect(window.location.pathname).toBe('/admin/menus');
    },
  );

  it('sends a single request on a fast double click on save', async () => {
    const user = userEvent.setup();
    mockApiPending('post', '/api/menus');
    const created = captureRequest('post', '/api/menus');
    await renderLoadedPage();
    await fillCreateForm(user, 'Winter', 'winter');
    const save = within(dialog()).getByRole('button', { name: 'Save' });

    fireEvent.click(save);
    fireEvent.click(save);

    await waitFor(() => expect(save).toBeDisabled());
    expect(created.count()).toBe(1);
  });

  it('starts from an empty form after a creation', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    await fillCreateForm(user, 'Winter', 'winter');
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: 'Add Menu' }));

    expect(within(dialog()).getByLabelText(/Name/)).toHaveValue('');
  });

  it('deletes a menu after confirmation and confirms with a toast', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const deleted = captureRequest('delete', '/api/menus/:id');

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    const confirmation = await screen.findByRole('alertdialog');
    expect(confirmation).toHaveAccessibleDescription('Delete the menu “Summer Menu”?');
    await user.click(within(confirmation).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Menu deleted')).toBeInTheDocument();
    expect((await deleted.url).pathname).toBe('/api/menus/3');
  });

  it('marks the cached cocktails stale once a menu is deleted, as their editor lists their menus (E-66)', async () => {
    const user = userEvent.setup();
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(qk.cocktail(1), buildCocktailDetail({ id: 1 }));
    renderWithFeedback(<MenusPage />, { queryClient });
    await screen.findByText('Summer Menu');

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );

    await waitFor(() =>
      expect(queryClient.getQueryState(qk.cocktail(1))?.isInvalidated).toBe(true),
    );
  });

  it('does not delete when the dialog is cancelled', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const deleted = captureRequest('delete', '/api/menus/:id');

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
    );

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(deleted.count()).toBe(0);
  });
});
