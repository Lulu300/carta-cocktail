import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import {
  act,
  createTestQueryClient,
  fireEvent,
  screen,
  waitFor,
  within,
} from '../../test/test-utils';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { axe } from '../../test/axe';
import { buildUnitListItem } from '../../test/factories';
import {
  captureRequest,
  mockApiError,
  mockApiPending,
  mockApiResponse,
  mockNetworkError,
  mockRateLimited,
  mockValidationError,
} from '../../test/msw/utils';
import { qk } from '../../queries/keys';
import i18n from '../../i18n';
import UnitsPage from './UnitsPage';

const centiliter = buildUnitListItem({
  id: 1,
  name: 'Centiliter',
  abbreviation: 'cl',
  conversionFactorToMl: 10,
});
const piece = buildUnitListItem({
  id: 2,
  name: 'Piece',
  abbreviation: 'pc',
  conversionFactorToMl: null,
  cocktails: [
    { id: 5, name: 'Mojito' },
    { id: 6, name: 'Old Fashioned' },
  ],
});

// What the form sends for a unit without a plural or a translated abbreviation
const NO_PLURAL = {
  pluralName: null,
  pluralNameTranslations: null,
  abbreviationTranslations: null,
};

function renderPage() {
  return renderWithFeedback(<UnitsPage />);
}

async function renderLoadedPage() {
  renderPage();
  await screen.findByText('Centiliter');
}

function dialog() {
  return screen.getByRole('dialog');
}

async function fillCreateForm(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
  abbreviation: string,
) {
  await user.click(screen.getByRole('button', { name: 'Add Unit' }));
  await user.type(within(dialog()).getByLabelText(/Name/), name);
  await user.type(within(dialog()).getByLabelText(/Abbreviation/), abbreviation);
}

beforeEach(() => {
  mockApiResponse('get', '/api/units', [centiliter, piece]);
});

afterEach(clearToasts);

describe('UnitsPage', () => {
  it('lists the units with their conversion', async () => {
    await renderLoadedPage();
    expect(screen.getByRole('heading', { name: 'Units' })).toBeInTheDocument();
    expect(screen.getByText('Piece')).toBeInTheDocument();
    expect(screen.getByText('1 cl = 10 ml')).toBeInTheDocument();
    expect(screen.getByText('Not convertible')).toBeInTheDocument();
  });

  it('never shows "no results" while the units are loading', async () => {
    mockApiPending('get', '/api/units');
    renderPage();

    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByText('No results')).not.toBeInTheDocument();
  });

  it('shows "no results" once loaded without units', async () => {
    mockApiResponse('get', '/api/units', []);
    renderPage();
    expect(await screen.findByText('No results')).toBeInTheDocument();
  });

  it('shows a load error with a retry button', async () => {
    const user = userEvent.setup();
    mockNetworkError('get', '/api/units');
    renderPage();
    const retry = await screen.findByRole('button', { name: 'Retry' });

    mockApiResponse('get', '/api/units', [centiliter, piece]);
    await user.click(retry);

    expect(await screen.findByText('Centiliter')).toBeInTheDocument();
    expect(screen.queryByText('No results')).not.toBeInTheDocument();
  });

  it('creates a unit, closes the modal and confirms with a toast', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const created = captureRequest('post', '/api/units');
    const reloaded = captureRequest('get', '/api/units');
    await fillCreateForm(user, 'Milliliter', 'ml');
    await user.type(within(dialog()).getByLabelText('Conversion factor (ml)'), '1');

    await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await created.body).toEqual({
      name: 'Milliliter',
      abbreviation: 'ml',
      conversionFactorToMl: 1,
      nameTranslations: null,
      ...NO_PLURAL,
    });
    expect(screen.getByText('Unit created')).toBeInTheDocument();
    // The list reloads once after the creation
    await waitFor(() => expect(reloaded.count()).toBe(1));
  });

  it('sends an empty conversion factor as null', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const created = captureRequest('post', '/api/units');
    await fillCreateForm(user, 'Pinch', 'pinch');

    await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

    expect(await created.body).toEqual({
      name: 'Pinch',
      abbreviation: 'pinch',
      conversionFactorToMl: null,
      nameTranslations: null,
      ...NO_PLURAL,
    });
  });

  it('sends a single request on a fast double click, with the button busy meanwhile', async () => {
    const user = userEvent.setup();
    mockApiPending('post', '/api/units');
    const created = captureRequest('post', '/api/units');
    await renderLoadedPage();
    await fillCreateForm(user, 'Dash', 'dash');
    const save = within(dialog()).getByRole('button', { name: 'Save' });

    fireEvent.click(save);
    fireEvent.click(save);

    await waitFor(() => expect(save).toBeDisabled());
    expect(save).toHaveAttribute('aria-busy', 'true');
    expect(created.count()).toBe(1);
  });

  it('keeps the modal open and shows the error when saving fails', async () => {
    const user = userEvent.setup();
    mockApiError('post', '/api/units', 409, 'This unit already exists');
    await renderLoadedPage();
    await fillCreateForm(user, 'Centiliter', 'cl');

    await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('This unit already exists'),
    );
    expect(dialog()).toBeInTheDocument();
  });

  // A name of spaces passes the `required` of the form, then the backend refuses it.
  it.each([
    ['en', 'Add Unit', /^Name/, /^Abbreviation/, 'Save', 'Name: required'],
    ['fr', 'Ajouter une unité', /^Nom/, /^Abréviation/, 'Enregistrer', 'Nom : obligatoire'],
  ] as const)(
    'names the refused unit field once in %s',
    async (language, add, name, abbreviation, save, message) => {
      await i18n.changeLanguage(language);
      const user = userEvent.setup();
      mockValidationError('post', '/api/units', [{ path: 'body.name', code: 'too_small' }]);
      await renderLoadedPage();
      await user.click(screen.getByRole('button', { name: add }));
      const modal = within(dialog());
      await user.type(modal.getByRole('textbox', { name }), '   ');
      await user.type(modal.getByRole('textbox', { name: abbreviation }), 'cl');
      await user.click(modal.getByRole('button', { name: save }));
      await waitFor(() => expect(modal.getByRole('alert')).toHaveTextContent(message));
      expect(screen.getAllByText(message)).toHaveLength(1);
      expect(screen.queryByText('Validation error')).not.toBeInTheDocument();
    },
  );

  it('opens the edit modal filled with the unit, an empty factor for a piece unit', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();

    await user.click(screen.getAllByRole('button', { name: 'Edit' })[1]!);

    expect(screen.getByText('Edit Unit')).toBeInTheDocument();
    expect(within(dialog()).getByDisplayValue('Piece')).toBeInTheDocument();
    expect(within(dialog()).getByLabelText('Conversion factor (ml)')).toHaveValue(null);
  });

  it('updates a unit and confirms with a toast', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const updated = captureRequest('put', '/api/units/:id');
    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);

    const name = within(dialog()).getByDisplayValue('Centiliter');
    await user.clear(name);
    await user.type(name, 'Centilitre');
    await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

    expect((await updated.url).pathname).toBe('/api/units/1');
    expect(await updated.body).toEqual({
      name: 'Centilitre',
      abbreviation: 'cl',
      nameTranslations: null,
      ...NO_PLURAL,
      menuDisplay: 'ABBREVIATION',
    });
    expect(await screen.findByText('Unit updated')).toBeInTheDocument();
  });

  it('deletes a unit after confirmation in the dialog', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const deleted = captureRequest('delete', '/api/units/:id');

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    const confirmation = await screen.findByRole('alertdialog');
    expect(confirmation).toHaveAccessibleDescription('Delete the unit “Centiliter”?');
    await user.click(within(confirmation).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Unit deleted')).toBeInTheDocument();
    expect((await deleted.url).pathname).toBe('/api/units/1');
  });

  it('does not delete when the dialog is cancelled', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const deleted = captureRequest('delete', '/api/units/:id');

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
    );

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(deleted.count()).toBe(0);
  });

  it('shows the backend message and the cocktails that use a unit it refuses to delete', async () => {
    const user = userEvent.setup();
    mockApiResponse(
      'delete',
      '/api/units/:id',
      {
        error: 'This unit is used by cocktails',
        details: {
          cocktails: [{ id: 5, name: 'Mojito', removedLines: 1 }],
          bottles: [],
          menus: [],
        },
      },
      409,
    );
    await renderLoadedPage();

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );

    const alert = await screen.findByText(/This unit is used by cocktails/);
    expect(alert).toHaveTextContent(
      'This unit is used by cocktails. Used by these cocktails: Mojito.',
    );
    expect(alert).toHaveTextContent('Change the unit of these recipe lines first, then delete it.');
    // A recipe line needs a unit: there is nothing to force.
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete anyway' })).not.toBeInTheDocument();
    expect(screen.getByText('Centiliter')).toBeInTheDocument();
  });

  it('says how many recipes use each unit', async () => {
    await renderLoadedPage();

    expect(screen.getByRole('columnheader', { name: 'Recipes' })).toBeInTheDocument();
    expect(screen.getByText('Unused')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Show the 2 recipes that use Piece' }),
    ).toHaveTextContent('2 recipes');
  });

  it('lists the recipes that use a unit, each a link to its editor', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();

    await user.click(screen.getByRole('button', { name: 'Show the 2 recipes that use Piece' }));

    const usage = screen.getByRole('dialog', { name: 'Recipes using Piece' });
    expect(usage).toHaveTextContent('2 recipes use this unit:');
    expect(within(usage).getByRole('link', { name: 'Mojito' })).toHaveAttribute(
      'href',
      '/admin/cocktails/5',
    );
    expect(within(usage).getByRole('link', { name: 'Old Fashioned' })).toHaveAttribute(
      'href',
      '/admin/cocktails/6',
    );
    expect(usage).not.toHaveTextContent('Change the unit of these recipe lines first');
  });

  it('lists the recipes to change instead of deleting a unit in use', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const deleted = captureRequest('delete', '/api/units/:id');

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[1]!);

    const blocked = screen.getByRole('dialog', { name: 'Piece cannot be deleted' });
    expect(within(blocked).getAllByRole('link')).toHaveLength(2);
    expect(blocked).toHaveTextContent(
      'Change the unit of these recipe lines first, then delete it.',
    );
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    await user.click(within(blocked).getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(deleted.count()).toBe(0);
  });

  it('filters the units by name or abbreviation', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();

    await user.type(screen.getByPlaceholderText('Search...'), 'pc');

    expect(screen.getByText('Piece')).toBeInTheDocument();
    expect(screen.queryByText('Centiliter')).not.toBeInTheDocument();
  });

  it('sends the translations typed in the translations block', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const created = captureRequest('post', '/api/units');
    await fillCreateForm(user, 'Gram', 'g');

    await user.click(within(dialog()).getByRole('button', { name: 'Translations' }));
    await user.type(within(dialog()).getByLabelText('Français'), 'Gramme');
    await user.type(within(dialog()).getByLabelText('English'), 'Gram');
    await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

    expect(await created.body).toEqual({
      name: 'Gram',
      abbreviation: 'g',
      conversionFactorToMl: null,
      nameTranslations: { fr: 'Gramme', en: 'Gram' },
      ...NO_PLURAL,
    });
  });

  // E-69 (U35): what the public recipe writes for a quantity of the unit
  // The API decides, with the same rule as for any client: no copy of it here
  it('leaves the menu display of a new unit to the API until the admin picks one', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    await fillCreateForm(user, 'Deciliter', 'dl');

    const display = within(dialog()).getByLabelText('On the menu');
    expect(display).toHaveValue('');
    expect(within(display).getByRole('option', { selected: true })).toHaveTextContent(
      'Automatic: the abbreviation if converted to ml, the name otherwise',
    );
  });

  it('offers no automatic menu display for a unit that exists', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();

    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);

    const display = within(dialog()).getByLabelText('On the menu');
    expect(display).toHaveValue('ABBREVIATION');
    expect(within(display).queryByRole('option', { name: /Automatic/ })).not.toBeInTheDocument();
  });

  it('sends the plural, its translations, the translated abbreviation and the menu display', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    const created = captureRequest('post', '/api/units');
    await fillCreateForm(user, 'Feuille', 'feuille');

    await user.type(within(dialog()).getByLabelText('Plural'), 'Feuilles');
    await user.click(within(dialog()).getByRole('button', { name: 'Translations of the plural' }));
    const plurals = within(dialog()).getByRole('group', { name: 'Translations of the plural' });
    await user.type(within(plurals).getByLabelText('English'), 'Leaves');
    await user.click(
      within(dialog()).getByRole('button', { name: 'Translations of the abbreviation' }),
    );
    const abbreviations = within(dialog()).getByRole('group', {
      name: 'Translations of the abbreviation',
    });
    await user.type(within(abbreviations).getByLabelText('English'), 'leaf');
    await user.selectOptions(
      within(dialog()).getByLabelText('On the menu'),
      'Quantity only, before the ingredient (½ lime)',
    );
    await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

    expect(await created.body).toEqual({
      name: 'Feuille',
      abbreviation: 'feuille',
      conversionFactorToMl: null,
      nameTranslations: null,
      pluralName: 'Feuilles',
      pluralNameTranslations: { en: 'Leaves' },
      abbreviationTranslations: { en: 'leaf' },
      menuDisplay: 'NONE',
    });
  });

  it('fills the plural and the menu display of the unit being edited', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/units', [
      buildUnitListItem({
        name: 'Tablespoon',
        abbreviation: 'tbsp',
        pluralName: 'Tablespoons',
        abbreviationTranslations: { fr: 'c. à s.' },
        menuDisplay: 'NAME',
      }),
    ]);
    renderPage();
    await screen.findByText('Tablespoon');

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(
      within(dialog()).getByRole('button', { name: 'Translations of the abbreviation' }),
    );

    expect(within(dialog()).getByLabelText('Plural')).toHaveValue('Tablespoons');
    expect(within(dialog()).getByLabelText('Français')).toHaveValue('c. à s.');
    expect(within(dialog()).getByLabelText('On the menu')).toHaveValue('NAME');
  });

  it('fills the translations of the unit being edited', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/units', [
      buildUnitListItem({
        name: 'Litre',
        abbreviation: 'l',
        conversionFactorToMl: 1000,
        nameTranslations: { fr: 'Litre', en: 'Liter' },
      }),
    ]);
    renderPage();
    // The list shows the name in the UI language
    await screen.findByText('Liter');

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Translations' }));

    expect(within(dialog()).getByLabelText('English')).toHaveValue('Liter');
  });

  it('collapses the translations block again when another unit is opened', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();

    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
    await user.click(within(dialog()).getByRole('button', { name: 'Translations' }));
    expect(within(dialog()).getByLabelText('Français')).toBeInTheDocument();
    await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getAllByRole('button', { name: 'Edit' })[1]!);

    expect(within(dialog()).getByDisplayValue('Piece')).toBeInTheDocument();
    expect(within(dialog()).queryByLabelText('Français')).not.toBeInTheDocument();
  });

  it('closes the modal on cancel', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    await user.click(screen.getByRole('button', { name: 'Add Unit' }));

    await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('UnitsPage accessibility', () => {
  it.each([
    ['fr', 1, '1 recette', /^Voir .*Pièce$/, 'Recettes utilisant Pièce'],
    ['fr', 2, '2 recettes', /^Voir .*Pièce$/, 'Recettes utilisant Pièce'],
    ['en', 1, '1 recipe', /^Show .*Piece$/, 'Recipes using Piece'],
    ['en', 2, '2 recipes', /^Show .*Piece$/, 'Recipes using Piece'],
  ] as const)(
    'keeps the usage label and dialog after a refused refresh (%s, count %i)',
    async (language, count, label, name, title) => {
      await i18n.changeLanguage(language);
      const user = userEvent.setup();
      const queryClient = createTestQueryClient();
      const unit = { ...piece, nameTranslations: { fr: 'Pièce', en: 'Piece' } };
      mockApiResponse('get', '/api/units', [
        { ...unit, cocktails: piece.cocktails.slice(0, count) },
      ]);
      renderWithFeedback(<UnitsPage />, { queryClient });

      async function checkUsage() {
        const button = await screen.findByRole('button', { name });
        expect(button).toBeVisible();
        expect(button.textContent).toBe(label);
        expect.soft(button).toHaveAccessibleName(expect.stringContaining(` ${label} `));
        await user.click(button);
        const usage = screen.getByRole('dialog', { name: title });
        expect(within(usage).getAllByRole('link')).toHaveLength(count);
        expect(within(usage).getByRole('link', { name: 'Mojito' })).toBeVisible();

        // Simulate Escape's cancel event. Only a browser restores focus natively.
        fireEvent(usage, new Event('cancel', { cancelable: true }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(button).toHaveFocus();
      }

      await checkUsage();
      mockRateLimited('get', '/api/units', 1);
      await act(() => queryClient.refetchQueries({ queryKey: qk.units }));
      const retry = await screen.findByRole('button', {
        name: language === 'fr' ? 'Réessayer' : 'Retry',
      });
      await checkUsage();

      mockApiResponse('get', '/api/units', [{ ...unit, cocktails: [] }]);
      await user.click(retry);
      const unused = await screen.findByRole('cell', {
        name: language === 'fr' ? 'Inutilisée' : 'Unused',
      });
      expect(within(unused).queryByRole('button')).not.toBeInTheDocument();
    },
  );

  it('has no serious accessibility violation with the form modal open', async () => {
    const user = userEvent.setup();
    const { container } = renderPage();
    await screen.findByText('Centiliter');
    await user.click(screen.getByRole('button', { name: 'Add Unit' }));

    expect(screen.getByRole('dialog', { name: 'Add Unit' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no serious accessibility violation with the recipes of a unit open', async () => {
    const user = userEvent.setup();
    const { container } = renderPage();
    await screen.findByText('Centiliter');
    await user.click(screen.getByRole('button', { name: 'Show the 2 recipes that use Piece' }));

    expect(screen.getByRole('dialog', { name: 'Recipes using Piece' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('closes the form modal with Escape', async () => {
    const user = userEvent.setup();
    await renderLoadedPage();
    await user.click(screen.getByRole('button', { name: 'Add Unit' }));

    fireEvent(dialog(), new Event('cancel', { cancelable: true }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
