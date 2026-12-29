import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, screen, waitFor, within, createTestQueryClient } from '../../test/test-utils';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import userEvent from '@testing-library/user-event';
import CocktailsPage from './CocktailsPage';
import i18n from '../../i18n';
import { cocktailsWithAvailabilityPath } from '../../components/admin/cocktails/availabilityStatus';
import { qk } from '../../queries/keys';
import { ApiError } from '../../services/api';
import {
  buildAvailability,
  buildCocktail,
  buildIngredientAvailability,
  buildLowStockResource,
} from '../../test/factories';
import { buildFormerAvailability, buildMeasuredLine } from '../../test/formerAvailabilities';
import {
  captureRequest,
  holdApiResponse,
  mockApiResponse,
  mockNetworkError,
  mockRateLimited,
} from '../../test/msw/utils';
import type { Cocktail, CocktailAvailability, IngredientAvailability } from '../../types';

// Builds a ZIP of every selected recipe: services/exportZip.test.ts covers it.
vi.mock('../../services/exportZip', () => ({
  exportCocktailsAsZip: vi.fn(),
}));

// The wizard has its own tests: here it only has to close.
vi.mock('../../components/import/ImportCocktailWizard', () => ({
  default: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="import-wizard">
      <button onClick={onClose}>close</button>
    </div>
  ),
}));

import { exportCocktailsAsZip } from '../../services/exportZip';

const mojito = buildCocktail({
  id: 1,
  name: 'Mojito',
  description: 'Classic',
  notes: 'Jus de citron frais',
  tags: 'rum,lime',
});
const negroni = buildCocktail({ id: 2, name: 'Negroni', imagePath: 'negroni.jpg' });

function missingLine(id: number, name: string): IngredientAvailability {
  return buildIngredientAvailability({ cocktailIngredientId: id, name, nameTranslations: null });
}

const mockAvailabilities = {
  1: buildAvailability({ cocktailId: 1, maxServings: 5 }),
  2: buildAvailability({
    cocktailId: 2,
    isAvailable: false,
    maxServings: 0,
    ingredients: [missingLine(5, 'Campari')],
  }),
};

function mockCocktails(cocktails: Cocktail[]) {
  mockApiResponse('get', '/api/cocktails', cocktails);
}

// The page asks for confirmation and reports through toasts.
const render = renderWithFeedback;

describe('CocktailsPage', () => {
  afterEach(clearToasts);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exportCocktailsAsZip).mockResolvedValue(undefined);
    mockCocktails([mojito, negroni]);
    mockApiResponse('get', '/api/availability/cocktails', mockAvailabilities);
  });

  it('renders title and action buttons', async () => {
    render(<CocktailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Mojito')).toBeInTheDocument();
    });

    expect(screen.getByText('Cocktails')).toBeInTheDocument();
    expect(screen.getByText('Batch export')).toBeInTheDocument();
    expect(screen.getByText('Import')).toBeInTheDocument();
    expect(screen.getByText('Add Cocktail')).toBeInTheDocument();
    // The real export button of each card
    expect(screen.getAllByTitle('Export')).toHaveLength(2);
  });

  it('displays cocktail cards after loading', async () => {
    render(<CocktailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Mojito')).toBeInTheDocument();
    });

    expect(screen.getByText('Negroni')).toBeInTheDocument();
    expect(screen.getByText('Classic')).toBeInTheDocument();
    expect(screen.getByText('rum')).toBeInTheDocument();
    expect(screen.getByText('lime')).toBeInTheDocument();
    expect(screen.getByTestId('cocktails-grid-view')).toBeInTheDocument();
  });

  it('switches between grid and list views', async () => {
    const user = userEvent.setup();
    render(<CocktailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Mojito')).toBeInTheDocument();
    });

    expect(screen.getByTestId('cocktails-grid-view')).toBeInTheDocument();
    expect(screen.queryByTestId('cocktails-list-view')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'List view' }));

    expect(screen.getByTestId('cocktails-list-view')).toBeInTheDocument();
    expect(screen.queryByTestId('cocktails-grid-view')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Grid view' }));

    expect(screen.getByTestId('cocktails-grid-view')).toBeInTheDocument();
  });

  it('matches multiple search terms across recipe fields', async () => {
    const user = userEvent.setup();
    render(<CocktailsPage />);

    const search = await screen.findByPlaceholderText('Search...');
    await user.type(search, 'rum citron');

    expect(screen.getByText('Mojito')).toBeInTheDocument();
    expect(screen.queryByText('Negroni')).not.toBeInTheDocument();
  });

  it('shows noResults when empty', async () => {
    mockCocktails([]);

    render(<CocktailsPage />);

    await waitFor(() => {
      expect(screen.getByText('No results')).toBeInTheDocument();
    });
  });

  it('shows availability badges after loading', async () => {
    render(<CocktailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Mojito')).toBeInTheDocument();
    });

    // Mojito: 5 doses, an opaque pill at the top left of the photo (the mock-ups' place)
    const servings = screen.getByText('5 servings');
    expect(servings).toHaveClass('on-media');
    expect(servings.parentElement).toHaveClass('absolute', 'top-2.5', 'left-2.5');

    // Negroni: unavailable (red badge)
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
  });

  it('still lists cocktails, without availability badges, when availability fails to load', async () => {
    const user = userEvent.setup();
    mockNetworkError('get', '/api/availability/cocktails');
    render(<CocktailsPage />);

    await screen.findAllByText('Mojito');
    const retry = await screen.findByRole('button', { name: 'Retry' });
    mockApiResponse('get', '/api/availability/cocktails', mockAvailabilities);
    await user.click(retry);

    expect(await screen.findByText('5 servings')).toBeInTheDocument();
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
  });

  it('hides availability while it reloads after an import', async () => {
    const user = userEvent.setup();
    render(<CocktailsPage />);
    expect(await screen.findByText('5 servings')).toBeInTheDocument();

    const releaseReload = holdApiResponse('get', '/api/availability/cocktails', mockAvailabilities);
    await user.click(screen.getByText('Import'));
    await user.click(screen.getByText('close'));

    expect(screen.queryByText('5 servings')).not.toBeInTheDocument();
    releaseReload();
    expect(await screen.findByText('5 servings')).toBeInTheDocument();
  });

  it('shows missing ingredients warning on unavailable cocktails', async () => {
    render(<CocktailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Negroni')).toBeInTheDocument();
    });

    expect(screen.getByText('Campari')).toBeInTheDocument();
  });

  it('enters selection mode and shows checkboxes on batch export click', async () => {
    const user = userEvent.setup();
    render(<CocktailsPage />);

    await waitFor(() => {
      expect(screen.getByText('Mojito')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Batch export'));

    // Select all checkbox and export ZIP button should appear
    expect(screen.getByText('Select all')).toBeInTheDocument();
    expect(screen.getByText(/Export ZIP \(.+\)/)).toBeInTheDocument();

    // Card checkboxes should be visible (one per cocktail card)
    const checkboxes = screen.getAllByRole('checkbox');
    // select-all + one per card = 3 total
    expect(checkboxes.length).toBeGreaterThanOrEqual(2);
  });

  it('selects and exports only the filtered cocktails with "select all"', async () => {
    const user = userEvent.setup();
    const daiquiri = buildCocktail({ id: 3, name: 'Daiquiri' });
    mockCocktails([mojito, negroni, daiquiri]);
    render(<CocktailsPage />);

    const search = await screen.findByPlaceholderText('Search...');
    await screen.findByText('Daiquiri');
    await user.type(search, 'rum citron');
    expect(screen.queryByText('Daiquiri')).not.toBeInTheDocument();

    await user.click(screen.getByText('Batch export'));
    const selectAll = screen.getByLabelText('Select all');
    await user.click(selectAll);
    expect(selectAll).toBeChecked();

    await user.click(screen.getByText(/Export ZIP \(.+\)/));

    await waitFor(() => {
      expect(exportCocktailsAsZip).toHaveBeenCalledWith([1]);
    });
  });

  it('unchecking "select all" clears only the filtered cocktails', async () => {
    const user = userEvent.setup();
    render(<CocktailsPage />);

    await screen.findByText('Negroni');
    await user.click(screen.getByText('Batch export'));

    // Select Negroni while it is visible, then filter it out
    const negroniCard = screen.getByText('Negroni').closest('div.rounded-card');
    if (!(negroniCard instanceof HTMLElement)) throw new Error('No card for Negroni');
    await user.click(negroniCard);

    await user.type(screen.getByPlaceholderText('Search...'), 'rum citron');
    const selectAll = screen.getByLabelText('Select all');
    expect(selectAll).not.toBeChecked();

    await user.click(selectAll);
    expect(selectAll).toBeChecked();
    await user.click(selectAll);
    expect(selectAll).not.toBeChecked();

    // Negroni stays selected: the export button still counts one cocktail
    await user.click(screen.getByText(/Export ZIP \(.+\)/));
    await waitFor(() => {
      expect(exportCocktailsAsZip).toHaveBeenCalledWith([2]);
    });
  });

  it('opens import wizard modal on import button click', async () => {
    const user = userEvent.setup();
    render(<CocktailsPage />);

    expect(screen.queryByTestId('import-wizard')).not.toBeInTheDocument();

    await user.click(screen.getByText('Import'));

    expect(screen.getByTestId('import-wizard')).toBeInTheDocument();

    // Closing the wizard hides it
    await user.click(screen.getByText('close'));

    await waitFor(() => {
      expect(screen.queryByTestId('import-wizard')).not.toBeInTheDocument();
    });
  });

  it('refreshes every list an import may change when the import wizard closes', async () => {
    const user = userEvent.setup();
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    render(<CocktailsPage />, { queryClient });
    await screen.findAllByText('Mojito');
    const cocktailsReloaded = captureRequest('get', '/api/cocktails');
    const availabilityReloaded = captureRequest('get', '/api/availability/cocktails');

    await user.click(screen.getByText('Import'));
    await user.click(screen.getByText('close'));

    const refreshed = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(refreshed).toEqual([
      qk.cocktails,
      qk.availability,
      qk.units,
      qk.categories,
      qk.categoryTypes,
      qk.bottles,
      qk.ingredients,
      qk.shortages,
    ]);
    await waitFor(() => expect(cocktailsReloaded.count()).toBe(1));
    await waitFor(() => expect(availabilityReloaded.count()).toBe(1));
  });

  it('deletes a cocktail once the dialog is confirmed, then refreshes the list', async () => {
    const user = userEvent.setup();
    render(<CocktailsPage />);
    await screen.findByText('Mojito');
    const deleted = captureRequest('delete', '/api/cocktails/:id');
    const reloaded = captureRequest('get', '/api/cocktails');

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
    );
    expect(deleted.count()).toBe(0);

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    const confirmation = await screen.findByRole('alertdialog');
    expect(confirmation).toHaveAccessibleDescription('Delete the cocktail “Mojito”?');
    await user.click(within(confirmation).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Cocktail deleted')).toBeInTheDocument();
    expect((await deleted.url).pathname).toBe('/api/cocktails/1');
    await waitFor(() => expect(reloaded.count()).toBe(1));
  });

  it('names the menus the deletion removes the cocktail from, published ones included', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/cocktails/:id/deletion-impact', {
      cocktails: [],
      bottles: [],
      menus: [
        { id: 4, name: 'Winter menu', isPublic: true },
        { id: 5, name: 'Terrace', isPublic: false },
      ],
    });
    const impact = captureRequest('get', '/api/cocktails/:id/deletion-impact');
    render(<CocktailsPage />);
    await screen.findByText('Mojito');

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);

    expect(await screen.findByRole('alertdialog')).toHaveAccessibleDescription(
      'Delete the cocktail “Mojito”? It will be removed from 2 menus: Winter menu (published), Terrace.',
    );
    expect((await impact.url).pathname).toBe('/api/cocktails/1/deletion-impact');
  });

  it('says it in French, with the plural, the gender and the published menu', async () => {
    const user = userEvent.setup();
    await i18n.changeLanguage('fr');
    mockApiResponse('get', '/api/cocktails/:id/deletion-impact', {
      cocktails: [],
      bottles: [],
      menus: [{ id: 4, name: 'Carte d’hiver', isPublic: true }],
    });
    render(<CocktailsPage />);
    await screen.findByText('Mojito');

    await user.click(screen.getAllByRole('button', { name: 'Supprimer' })[0]!);

    expect(await screen.findByRole('alertdialog')).toHaveAccessibleDescription(
      'Supprimer le cocktail « Mojito » ? Il sera retiré d’une carte : Carte d’hiver (publiée).',
    );
  });

  it.each(['Plan an evening', 'Batch export'])(
    'returns keyboard focus to %s on cancellation',
    async (name) => {
      const user = userEvent.setup();
      render(<CocktailsPage />);
      await screen.findByText('Mojito');
      const button = (label: string) => screen.getByRole('button', { name: label });
      await user.click(button(name));
      button('Cancel').focus();
      await user.keyboard('{Enter}');
      expect(button(name)).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(screen.queryByTestId('import-wizard')).toBeNull();
      expect(button('Cancel')).toBeVisible();
      await user.click(button('Cancel'));
      expect(button(name)).toHaveFocus();
      await user.click(button('Import'));
      expect(screen.getByTestId('import-wizard')).toBeVisible();
    },
  );

  it('lets the search keep focus when an active batch export finishes', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.mocked(exportCocktailsAsZip).mockReturnValueOnce(pending);
    const user = userEvent.setup();
    render(<CocktailsPage />);
    await screen.findByText('Mojito');
    const batch = () => screen.getByRole('button', { name: 'Batch export' });
    await user.click(batch());
    await user.click(screen.getByText('Cancel'));
    await user.click(batch());
    await user.click(screen.getByLabelText('Select all'));
    await user.click(screen.getByText('Export ZIP (2)'));
    const search = screen.getByPlaceholderText('Search...');
    await user.click(search);
    await act(async () => {
      finish();
      await pending;
    });
    expect(batch()).toBeVisible();
    expect(search).toHaveFocus();
  });

  it.each(['success', 'failure'])('keeps an evening open after a late ZIP %s', async (outcome) => {
    let finish = () => {};
    const pending = new Promise<void>((resolve, reject) => {
      finish = () => (outcome === 'success' ? resolve() : reject(new Error('Old ZIP failed')));
    });
    vi.mocked(exportCocktailsAsZip).mockReturnValueOnce(pending);
    const user = userEvent.setup();
    render(<CocktailsPage />);
    await screen.findByText('Mojito');
    const click = (name: string) => user.click(screen.getByRole('button', { name }));
    await click('Batch export');
    await user.click(screen.getByRole('checkbox', { name: 'Mojito' }));
    await click('Export ZIP (1)');
    expect(exportCocktailsAsZip).toHaveBeenCalledWith([1]);
    await click('Cancel');
    await click('Plan an evening');
    await user.click(screen.getByLabelText('Select all'));
    await click('Set glass counts (2)');
    const glasses = (name: string) =>
      screen.getByRole('spinbutton', { name: 'Glasses of ' + name });
    await user.clear(glasses('Mojito'));
    await user.type(glasses('Mojito'), '4');
    await user.clear(glasses('Negroni'));
    await user.type(glasses('Negroni'), '3');
    await act(async () => {
      finish();
      await pending.catch(() => {});
    });
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(glasses('Mojito')).toHaveValue(4);
    expect(glasses('Negroni')).toHaveValue(3);
    expect(glasses('Negroni')).toHaveFocus();
    expect(screen.queryByText('Old ZIP failed')).toBeNull();
    await click('Close');
    expect(screen.getByLabelText('Select all')).toBeChecked();
  });

  it('reports a failed batch export in a toast and keeps the selection', async () => {
    const user = userEvent.setup();
    vi.mocked(exportCocktailsAsZip).mockRejectedValue(new Error('Export failed'));
    render(<CocktailsPage />);
    await screen.findByText('Mojito');

    await user.click(screen.getByText('Batch export'));
    await user.click(screen.getByRole('checkbox', { name: 'Mojito' }));
    await user.click(screen.getByText(/Export ZIP \(.+\)/));

    expect(await screen.findByText('Export failed')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Mojito' })).toBeChecked();
  });

  it('names every recipe to repair when lines without source block a batch export', async () => {
    const user = userEvent.setup();
    const line = { line: 0, sourceType: 'BOTTLE', quantity: 4, unitAbbreviation: 'cl' };
    const details = {
      cocktails: [
        { id: 1, name: 'Mojito', lines: [line] },
        { id: 2, name: 'Negroni', lines: [{ ...line, line: 2, sourceType: 'GARNISH' }] },
      ],
    };
    vi.mocked(exportCocktailsAsZip).mockRejectedValue(
      new ApiError(409, 'Not possible', { error: 'Not possible', details }),
    );
    render(<CocktailsPage />);
    await screen.findByText('Mojito');
    await user.click(screen.getByText('Batch export'));
    await user.click(screen.getByRole('checkbox', { name: 'Mojito' }));
    await user.click(screen.getByRole('checkbox', { name: 'Negroni' }));
    await user.click(screen.getByText(/Export ZIP \(.+\)/));

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveAccessibleDescription(/To export the other recipes now, deselect these/);
    expect(within(dialog).getByText('Row 1: bottle not found (4 cl)')).toBeInTheDocument();
    expect(within(dialog).getByText('Row 3: unknown source (4 cl)')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Negroni' })).toHaveAttribute(
      'href',
      '/admin/cocktails/2',
    );

    // Closed, the selection is still there to change
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('checkbox', { name: 'Mojito' })).toBeChecked();
    expect(screen.getByRole('button', { name: /Export ZIP/ })).toBeEnabled();
  });

  it('leaves the selection mode and clears the selection on cancel', async () => {
    const user = userEvent.setup();
    render(<CocktailsPage />);
    await screen.findByText('Mojito');

    await user.click(screen.getByText('Batch export'));
    await user.click(screen.getByRole('checkbox', { name: 'Mojito' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByText('Batch export'));

    expect(screen.getByRole('checkbox', { name: 'Mojito' })).not.toBeChecked();
  });

  it('selects a cocktail with a click on its row in the list view', async () => {
    const user = userEvent.setup();
    render(<CocktailsPage />);
    await screen.findByText('Mojito');
    await user.click(screen.getByRole('button', { name: 'List view' }));
    await user.click(screen.getByText('Batch export'));

    await user.click(screen.getByText('Negroni'));
    await user.click(screen.getByText(/Export ZIP \(.+\)/));

    await waitFor(() => {
      expect(exportCocktailsAsZip).toHaveBeenCalledWith([2]);
    });
    expect(await screen.findByRole('button', { name: 'Batch export' })).toBeVisible();
  });

  it('lists the stock warnings, among them the category lines without an available preferred bottle', async () => {
    mockApiResponse('get', '/api/availability/cocktails', {
      ...mockAvailabilities,
      1: {
        ...mockAvailabilities[1],
        lowStock: [buildLowStockResource({ name: 'Rum', servings: 2 })],
        ingredients: [
          missingLine(1, 'Mint'),
          missingLine(2, 'Lime'),
          missingLine(3, 'Soda'),
          buildIngredientAvailability({
            cocktailIngredientId: 4,
            sourceType: 'CATEGORY',
            name: 'White rum',
            isAvailable: true,
            availableCount: 5,
            preferredAvailable: false,
          }),
        ],
      },
    });
    render(<CocktailsPage />);

    expect(await screen.findByRole('link', { name: 'White rum' })).toBeInTheDocument();
    expect(screen.getByText('⚠️ No preferred bottle available')).toBeInTheDocument();
    expect(screen.getByText('⚠️ Low stock')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rum' })).toBeInTheDocument();
    expect(screen.getByText('— only 2 servings left')).toBeInTheDocument();
    expect(screen.getByText('+1 more')).toBeInTheDocument();
  });

  it('shows a cocktail switched off as withdrawn, not with its servings (U17)', async () => {
    mockApiResponse('get', '/api/availability/cocktails', {
      ...mockAvailabilities,
      1: buildAvailability({
        cocktailId: 1,
        maxServings: 14,
        offered: false,
        availableToGuests: false,
      }),
    });
    render(<CocktailsPage />);

    expect(await screen.findByText('Withdrawn by you')).toBeInTheDocument();
    expect(screen.queryByText('14 servings')).not.toBeInTheDocument();
  });

  it('shows an empty recipe as such, not as unlimited servings (U18)', async () => {
    mockApiResponse('get', '/api/availability/cocktails', {
      ...mockAvailabilities,
      1: buildAvailability({ cocktailId: 1, isAvailable: false, maxServings: 0, ingredients: [] }),
    });
    render(<CocktailsPage />);

    expect(await screen.findByText('Empty recipe')).toBeInTheDocument();
  });

  describe('availability filter and sort (U21)', () => {
    const spritz = buildCocktail({ id: 3, name: 'Spritz' });
    const daiquiri = buildCocktail({ id: 4, name: 'Daiquiri' });
    const americano = buildCocktail({ id: 5, name: 'Americano' });

    beforeEach(() => {
      mockCocktails([mojito, negroni, spritz, daiquiri, americano]);
      mockApiResponse('get', '/api/availability/cocktails', {
        ...mockAvailabilities,
        3: buildAvailability({ cocktailId: 3, maxServings: 2 }),
        4: buildAvailability({ cocktailId: 4, maxServings: 30, offered: false }),
        5: buildAvailability({
          cocktailId: 5,
          isAvailable: false,
          maxServings: 0,
          ingredients: [],
        }),
      });
    });

    /** The names of the cocktails shown, in order. */
    async function shownNames(): Promise<string[]> {
      const view = await screen.findByTestId('cocktails-grid-view');
      return within(view)
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent ?? '');
    }

    it('counts the cocktails of each filter and keeps only those of the picked one', async () => {
      const user = userEvent.setup();
      render(<CocktailsPage />);
      const filters = await screen.findByRole('group', { name: 'Availability' });
      expect(await within(filters).findByRole('button', { name: 'Can be made (1)' })).toBeVisible();
      expect(within(filters).getByRole('button', { name: 'Low stock (1)' })).toBeVisible();
      expect(within(filters).getByRole('button', { name: 'Cannot be made (2)' })).toBeVisible();
      expect(within(filters).getByRole('button', { name: 'Withdrawn (1)' })).toBeVisible();

      await user.click(within(filters).getByRole('button', { name: 'Cannot be made (2)' }));
      expect(await shownNames()).toEqual(['Americano', 'Negroni']);
      expect(within(filters).getByRole('button', { name: 'Cannot be made (2)' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      await user.click(within(filters).getByRole('button', { name: 'Can be made (1)' }));
      expect(await shownNames()).toEqual(['Mojito']);

      await user.click(within(filters).getByRole('button', { name: 'All' }));
      expect(await shownNames()).toHaveLength(5);
    });

    describe('in the address', () => {
      afterEach(() => {
        window.history.replaceState({}, '', '/');
      });

      it('does not present a missing availability filter as an empty result', async () => {
        const user = userEvent.setup();
        window.history.pushState({}, '', cocktailsWithAvailabilityPath('available'));
        mockNetworkError('get', '/api/availability/cocktails');
        render(<CocktailsPage />);
        const retry = await screen.findByRole('button', { name: 'Retry' });
        expect(screen.queryByText('No results')).not.toBeInTheDocument();
        mockApiResponse('get', '/api/availability/cocktails', mockAvailabilities);
        await user.click(retry);
        expect(await screen.findByText('Mojito')).toBeVisible();
        expect(screen.queryByText('Negroni')).not.toBeInTheDocument();
      });

      it.each([false, true])(
        'distinguishes partial availability from zero results (known match: %s)',
        async (known) => {
          const user = userEvent.setup();
          window.history.pushState({}, '', cocktailsWithAvailabilityPath('available'));
          const queryClient = createTestQueryClient();
          queryClient.setQueryData(qk.availability, known ? { 1: mockAvailabilities[1] } : {});
          mockCocktails([mojito, negroni]);
          mockRateLimited('get', '/api/availability/cocktails', 5);
          const list = captureRequest('get', '/api/cocktails');
          render(<CocktailsPage />, { queryClient });
          const retry = await screen.findByRole('button', { name: 'Retry' });
          expect.soft(screen.queryByText('No results')).not.toBeInTheDocument();
          expect(screen.getByRole('button', { name: 'Can be made' })).toHaveAttribute(
            'aria-pressed',
            'true',
          );
          if (known) expect(screen.getByText('Mojito')).toBeVisible();
          expect(screen.getByText('Availability is unknown for some cocktails.')).toBeVisible();
          const refused = captureRequest('get', '/api/availability/cocktails');
          await user.click(retry);
          await refused.body;
          await waitFor(() => expect(retry).toBeEnabled());
          expect(screen.queryByText('No results')).not.toBeInTheDocument();
          mockApiResponse('get', '/api/availability/cocktails', mockAvailabilities);
          await user.click(retry);
          expect(await screen.findByRole('button', { name: 'Can be made (1)' })).toHaveAttribute(
            'aria-pressed',
            'true',
          );
          expect(screen.getByText('Mojito')).toBeVisible();
          expect(
            screen.queryByText('Availability is unknown for some cocktails.'),
          ).not.toBeInTheDocument();
          expect(list.count()).toBe(1);
        },
      );

      it('paginates known matches and keeps the selected ids when availability recovers', async () => {
        const user = userEvent.setup();
        window.history.pushState({}, '', cocktailsWithAvailabilityPath('available'));
        const queryClient = createTestQueryClient();
        queryClient.setQueryData(qk.availability, { 1: mockAvailabilities[1] });
        mockCocktails([mojito, { ...negroni, name: 'Mojito II', tags: 'rum' }, spritz]);
        mockRateLimited('get', '/api/availability/cocktails', 5);
        render(<CocktailsPage />, { queryClient });
        const retry = await screen.findByRole('button', { name: 'Retry' });
        await user.type(screen.getByPlaceholderText('Search...'), 'Mojito');
        await user.click(screen.getByRole('button', { name: 'Filter by tags' }));
        await user.click(screen.getByRole('checkbox', { name: 'rum' }));
        await user.keyboard('{Escape}');
        expect(screen.getByText('Availability is unknown for some cocktails.')).toBeVisible();
        expect(screen.getByText('1-1 of 1')).toBeVisible();
        await user.click(screen.getByText('Batch export'));
        await user.click(screen.getByLabelText('Select all'));
        expect(screen.getByText(/Export ZIP \(1\)/)).toBeVisible();
        mockApiResponse('get', '/api/availability/cocktails', {
          1: mockAvailabilities[1],
          2: buildAvailability({ cocktailId: 2, maxServings: 5 }),
          3: buildAvailability({ cocktailId: 3, maxServings: 5 }),
        });
        await user.click(retry);
        expect(await screen.findByText('1-2 of 2')).toBeVisible();
        expect(screen.getByLabelText('Select all')).not.toBeChecked();
        expect(screen.getByText(/Export ZIP \(1\)/)).toBeVisible();
        expect(screen.getByPlaceholderText('Search...')).toHaveValue('Mojito');
        await user.click(screen.getByText(/Export ZIP \(1\)/));
        await waitFor(() => expect(exportCocktailsAsZip).toHaveBeenCalledWith([1]));
      });

      it('opens on the filter a link names, such as the dashboard tile', async () => {
        window.history.pushState({}, '', cocktailsWithAvailabilityPath('available'));
        render(<CocktailsPage />);

        const filters = await screen.findByRole('group', { name: 'Availability' });
        expect(await shownNames()).toEqual(['Mojito']);
        expect(within(filters).getByRole('button', { name: /^Can be made/ })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
      });

      it('writes the picked filter in the address, and removes it for all', async () => {
        const user = userEvent.setup();
        render(<CocktailsPage />);
        const filters = await screen.findByRole('group', { name: 'Availability' });

        await user.click(within(filters).getByRole('button', { name: /^Withdrawn/ }));
        expect(window.location.search).toBe('?availability=withdrawn');
        expect(await shownNames()).toEqual(['Daiquiri']);

        await user.click(within(filters).getByRole('button', { name: 'All' }));
        expect(window.location.search).toBe('');
      });

      it('shows every cocktail for a filter it does not know', async () => {
        window.history.pushState({}, '', '/admin/cocktails?availability=maybe');
        render(<CocktailsPage />);

        expect(await shownNames()).toHaveLength(5);
      });
    });

    it('sorts by servings, the most first, withdrawn cocktails last', async () => {
      const user = userEvent.setup();
      render(<CocktailsPage />);
      expect(await shownNames()).toEqual(['Americano', 'Daiquiri', 'Mojito', 'Negroni', 'Spritz']);

      await user.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'servings');

      expect(await shownNames()).toEqual(['Mojito', 'Spritz', 'Americano', 'Negroni', 'Daiquiri']);
    });

    it.each([
      ['a response from before the flag', false],
      ['the flag', true],
    ])('sorts no stock limit first, then the measured servings, with %s (C-78)', async (...row) => {
      const [, flagged] = row;
      const availabilityOf = (
        maxServings: number,
        overrides: Partial<CocktailAvailability> = {},
      ): CocktailAvailability =>
        flagged
          ? buildAvailability({ maxServings, ...overrides })
          : buildFormerAvailability({ maxServings, ...overrides });
      const unlimited = flagged ? { unlimitedServings: true } : {};
      mockApiResponse('get', '/api/availability/cocktails', {
        1: availabilityOf(999, { ingredients: [buildMeasuredLine(999)] }),
        2: availabilityOf(999, unlimited),
        3: availabilityOf(1166, { ingredients: [buildMeasuredLine(1166)] }),
        4: availabilityOf(999, { ...unlimited, offered: false, availableToGuests: false }),
        5: availabilityOf(999, unlimited),
      });
      const user = userEvent.setup();
      render(<CocktailsPage />);
      await user.selectOptions(await screen.findByRole('combobox', { name: 'Sort' }), 'servings');

      // The name decides between the two without limit; the withdrawn one is last all the same
      await waitFor(async () =>
        expect(await shownNames()).toEqual([
          'Americano',
          'Negroni',
          'Spritz',
          'Mojito',
          'Daiquiri',
        ]),
      );
    });
  });

  it('filters the cocktails by tag, ignoring case', async () => {
    const user = userEvent.setup();
    mockCocktails([
      mojito,
      { ...negroni, tags: 'Bitter, RUM' },
      buildCocktail({ id: 3, name: 'Spritz', tags: 'bitter' }),
    ]);
    render(<CocktailsPage />);
    await screen.findByText('Spritz');

    await user.click(screen.getByRole('button', { name: 'Filter by tags' }));
    await user.click(screen.getByRole('checkbox', { name: 'rum' }));

    expect(screen.getByText('Mojito')).toBeInTheDocument();
    expect(screen.getByText('Negroni')).toBeInTheDocument();
    expect(screen.queryByText('Spritz')).not.toBeInTheDocument();
  });

  it('toggles a cocktail with its checkbox in the list view', async () => {
    const user = userEvent.setup();
    render(<CocktailsPage />);
    await screen.findByText('Mojito');
    await user.click(screen.getByRole('button', { name: 'List view' }));
    await user.click(screen.getByText('Batch export'));

    const checkbox = screen.getByRole('checkbox', { name: 'Mojito' });
    await user.click(checkbox);
    expect(checkbox).toBeChecked();
    await user.click(checkbox);
    expect(checkbox).not.toBeChecked();
  });

  it('offers to retry when the list fails to load', async () => {
    const user = userEvent.setup();
    mockNetworkError('get', '/api/cocktails');
    render(<CocktailsPage />);

    const retry = await screen.findByRole('button', { name: 'Retry' });
    mockCocktails([mojito, negroni]);
    await user.click(retry);

    expect(await screen.findByText('Mojito')).toBeInTheDocument();
  });
});
