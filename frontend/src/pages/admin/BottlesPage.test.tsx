import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CancelledError } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/msw/server';
import {
  createTestQueryClient,
  fireEvent,
  renderHook,
  screen,
  waitFor,
  within,
} from '../../test/test-utils';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { qk } from '../../queries/keys';
import { createQueryClient } from '../../queries/queryClient';
import { useUnits } from '../../queries/units';
import { useShortages } from '../../queries/shortages';
import { mockDownload } from '../../test/download';
import {
  buildBottle,
  buildCategoryListItem,
  buildCategoryType,
  buildShortage,
  buildUnitListItem,
} from '../../test/factories';
import {
  captureRequest,
  errorResponse,
  holdApiResponse,
  readJsonObject,
  mockApiError,
  mockApiPending,
  mockApiResponse,
  mockItemInUse,
  mockNetworkError,
  mockValidationError,
} from '../../test/msw/utils';
import type { Bottle } from '../../types';
import {
  bottleEditPath,
  bottlesInCategoryPath,
  newBottlePath,
} from '../../components/admin/bottles/bottleLinks';
import BottlesPage from './BottlesPage';
import UnitsPage from './UnitsPage';
import i18n from '../../i18n';

// The wizard has its own tests: here it only has to report an import or a close.
vi.mock('../../components/import/ImportBottlesWizard', () => ({
  default: ({ onClose, onImported }: { onClose: () => void; onImported?: () => void }) => (
    <div data-testid="import-wizard">
      <button onClick={onImported}>finish-import</button>
      <button onClick={onClose}>close-wizard</button>
    </div>
  ),
}));

const vodka = buildCategoryListItem({
  id: 1,
  name: 'Vodka',
  categoryType: buildCategoryType({ name: 'SPIRIT', color: 'blue' }),
  desiredStock: 2,
});
const gin = buildCategoryListItem({
  id: 2,
  name: 'Gin',
  categoryType: buildCategoryType({ name: 'SPIRIT', color: 'blue' }),
  desiredStock: 2,
});

const absolut = buildBottle({
  id: 1,
  name: 'Absolut',
  category: vodka,
  capacityMl: 700,
  remainingPercent: 80,
  purchasePrice: 25,
  alcoholPercentage: 40,
  location: 'Bar',
});
const hendricks = buildBottle({
  id: 2,
  name: 'Hendricks',
  category: gin,
  capacityMl: 500,
  remainingPercent: 20,
  openedAt: '2024-06-01T00:00:00.000Z',
  purchasePrice: null,
  alcoholPercentage: 41.4,
  location: null,
  isApero: true,
});
const emptyBottle = buildBottle({ ...absolut, id: 9, name: 'Finished rum', remainingPercent: 0 });

function mockBottles(bottles: Bottle[]) {
  mockApiResponse('get', '/api/bottles', bottles);
}

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  return renderWithFeedback(<BottlesPage />);
}

async function renderLoadedPage() {
  renderPage();
  await screen.findByText('Absolut');
}

function dialog() {
  return screen.getByRole('dialog');
}

async function openCreateForm(user: User) {
  await user.click(screen.getByRole('button', { name: 'Add Bottle' }));
}

function nameInput() {
  return within(dialog()).getByLabelText(/Name \(brand\)/);
}

async function confirmDeletion(user: User, question = 'Delete the bottle “Absolut”?') {
  await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
  const confirmation = await screen.findByRole('alertdialog');
  expect(confirmation).toHaveAccessibleDescription(question);
  await user.click(within(confirmation).getByRole('button', { name: 'Delete' }));
}

/** Reads the shortages like the sidebar badge of AdminLayout does. */
function ShortagesBadge() {
  const { data } = useShortages();
  return <span data-testid="shortages-badge">{data?.length ?? '-'}</span>;
}

beforeEach(() => {
  mockBottles([absolut, hendricks]);
  mockApiResponse('get', '/api/categories', [vodka, gin]);
});

afterEach(() => {
  clearToasts();
  vi.restoreAllMocks();
});

describe('BottlesPage', () => {
  describe('list', () => {
    it('lists the available bottles with their details', async () => {
      await renderLoadedPage();
      expect(screen.getByRole('heading', { level: 1, name: 'Bottles' })).toBeInTheDocument();
      expect(screen.getByText('Hendricks')).toBeInTheDocument();
      expect(screen.getByText('Vodka')).toBeInTheDocument();
      expect(screen.getByText('700 ml')).toBeInTheDocument();
      expect(screen.getByText('€25.00')).toBeInTheDocument();
      expect(screen.getByText('40% vol.')).toBeInTheDocument();
      expect(screen.getByText('Opened 06/01/2024')).toBeInTheDocument();
      expect(screen.getByText('Sealed')).toBeInTheDocument();
      expect(screen.getByText('Available bottles (2)')).toBeInTheDocument();
    });

    it.each([
      [0, '0% vol.'],
      [null, '-'],
      [12.5, '12.5% vol.'],
    ] as const)(
      'shows strength %s on a group and its bottles',
      async (alcoholPercentage, label) => {
        const user = userEvent.setup();
        const bottle = { ...absolut, alcoholPercentage };
        mockBottles([bottle, { ...bottle, id: 2 }]);
        renderPage();

        await user.click(await screen.findByRole('button', { name: /Absolut.*×2/ }));

        const column = screen.getByRole<HTMLTableCellElement>('columnheader', { name: /Alcohol/ });
        const rows = screen.getAllByRole<HTMLTableRowElement>('row', { name: /Absolut/ });
        expect(rows.map((row) => row.cells[column.cellIndex]?.textContent)).toEqual([
          label,
          label,
          label,
        ]);
      },
    );

    it('shows where each bottle is and the menu types it is offered on', async () => {
      mockBottles([absolut, { ...hendricks, isDigestif: true }]);
      await renderLoadedPage();

      expect(screen.getByRole('columnheader', { name: /Location/ })).toBeInTheDocument();
      expect(screen.getByText('Bar')).toHaveClass('px-4', 'py-3');
      expect(screen.getByText('Aperitif · Digestif')).toBeInTheDocument();
      expect(screen.getByText('Hendricks').closest('td')).toHaveTextContent(
        'HendricksAperitif · Digestif',
      );
      expect(screen.getByText('Absolut').closest('td')).toHaveTextContent(/^Absolut$/);
    });

    it('shows the places of a group and the menu types all its bottles share', async () => {
      mockBottles([
        { ...absolut, isApero: true, isDigestif: true },
        { ...absolut, id: 3, location: 'Cellar', isApero: true },
        { ...absolut, id: 4, location: null, isApero: true },
        hendricks,
      ]);
      renderPage();

      const toggle = await screen.findByRole('button', { name: /×3/ });

      expect(toggle).toHaveTextContent('AbsolutAperitif×3');
      expect(screen.getByText('Bar · Cellar')).toBeInTheDocument();
    });

    it('shows a price of 0, a gift, and a dash for a missing price', async () => {
      mockBottles([{ ...absolut, purchasePrice: 0 }, hendricks]);
      await renderLoadedPage();

      expect(screen.getByText('€0.00')).toBeInTheDocument();
      expect(
        screen.getAllByText('-').some((cell) => cell.classList.contains('max-2xl:hidden')),
      ).toBe(true);
    });

    it('keeps each number and its unit on one line, digits aligned', async () => {
      await renderLoadedPage();
      for (const value of ['700 ml', '€25.00', '40% vol.']) {
        expect(screen.getAllByText(value)[0]).toHaveClass(
          'px-4',
          'py-3',
          'whitespace-nowrap',
          'tabular-nums',
        );
      }
      expect(screen.getByRole('columnheader', { name: /Alcohol/ })).toHaveClass(
        'whitespace-nowrap',
      );
    });

    it('drops the opening and price columns below 96rem, header and cells alike', async () => {
      await renderLoadedPage();
      for (const header of [/Opened On/, /Purchase Price/]) {
        expect(screen.getByRole('columnheader', { name: header })).toHaveClass('max-2xl:hidden');
      }
      expect(screen.getAllByText('€25.00')[0]).toHaveClass('max-2xl:hidden');
      expect(screen.getByText('Opened 06/01/2024').closest('td')).toHaveClass('max-2xl:hidden');
      expect(screen.getByRole('columnheader', { name: /Name/ })).not.toHaveClass('max-2xl:hidden');
    });

    it('colors the fill level: brass above 50 %, danger at 20 % or less, never green', async () => {
      await renderLoadedPage();
      const fill = (tone: string) => document.querySelector(`.h-full.rounded-full.${tone}`);
      expect(fill('bg-accent')).not.toBeNull();
      expect(fill('bg-warning')).toBeNull();
      expect(fill('bg-danger')).not.toBeNull();
      expect(document.querySelector('.bg-success')).toBeNull();
    });

    it('never shows "no results" while the bottles are loading', () => {
      mockApiPending('get', '/api/bottles');
      renderPage();
      expect(screen.getByText('Loading...')).toBeInTheDocument();
      expect(screen.queryByText('No results')).not.toBeInTheDocument();
    });

    it('shows "no results" once loaded without bottles', async () => {
      mockBottles([]);
      renderPage();
      expect(await screen.findByText('No results')).toBeInTheDocument();
    });

    it('shows a load error with a retry button', async () => {
      const user = userEvent.setup();
      mockNetworkError('get', '/api/bottles');
      renderPage();
      const retry = await screen.findByRole('button', { name: 'Retry' });

      mockBottles([absolut, hendricks]);
      await user.click(retry);

      expect(await screen.findByText('Absolut')).toBeInTheDocument();
    });

    it('filters by name and by location', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();

      await user.type(screen.getByPlaceholderText('Search...'), 'abs');
      expect(screen.queryByText('Hendricks')).not.toBeInTheDocument();
      await user.clear(screen.getByPlaceholderText('Search...'));

      await user.type(screen.getByRole('combobox', { name: 'Filter by location' }), 'bar');
      expect(screen.getByText('Absolut')).toBeInTheDocument();
      expect(screen.queryByText('Hendricks')).not.toBeInTheDocument();
    });

    it('suggests the known locations and filters on the one picked', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();
      const location = screen.getByRole('combobox', { name: 'Filter by location' });

      await user.type(location, 'b');
      await user.click(screen.getByRole('option', { name: 'Bar' }));

      expect(location).toHaveValue('Bar');
      expect(screen.getByText('Absolut')).toBeInTheDocument();
      expect(screen.queryByText('Hendricks')).not.toBeInTheDocument();
    });

    it('filters by a typed category name', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();

      await user.type(screen.getByPlaceholderText('Filter by category'), 'gin');

      expect(screen.getByText('Hendricks')).toBeInTheDocument();
      expect(screen.queryByText('Absolut')).not.toBeInTheDocument();
    });

    it('sorts the category column on the localized name', async () => {
      const user = userEvent.setup();
      mockBottles([
        {
          ...absolut,
          category: { ...vodka, name: 'A-vodka', nameTranslations: { en: 'Zubrowka' } },
        },
        { ...hendricks, category: { ...gin, name: 'Z-gin', nameTranslations: { en: 'Gin' } } },
      ]);
      renderPage();
      await screen.findByText('Absolut');

      await user.click(screen.getByText('Category'));

      const names = screen
        .getAllByText(/Absolut|Hendricks/)
        .map((cell) => cell.textContent?.match(/Absolut|Hendricks/)?.[0]);
      expect(names).toEqual(['Hendricks', 'Absolut']);
    });

    it('groups identical bottles and lists them when the group is opened', async () => {
      const user = userEvent.setup();
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockBottles([absolut, { ...absolut, id: 3, remainingPercent: 40 }, hendricks]);
      try {
        renderPage();

        await user.click(await screen.findByText('×2'));

        expect(screen.getAllByText('Absolut')).toHaveLength(3);
        expect(screen.getByText('~60%')).toBeInTheDocument();
        const keyWarnings = consoleError.mock.calls.filter((args) =>
          args.some((arg) => typeof arg === 'string' && arg.includes('unique "key"')),
        );
        expect(keyWarnings).toHaveLength(0);
      } finally {
        consoleError.mockRestore();
      }
    });

    it('opens a group from the keyboard with a button that reports its state', async () => {
      const user = userEvent.setup();
      mockBottles([absolut, { ...absolut, id: 3 }, hendricks]);
      renderPage();
      const toggle = await screen.findByRole('button', { name: /×2/ });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');

      toggle.focus();
      await user.keyboard('{Enter}');

      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getAllByText('Absolut')).toHaveLength(3);
    });

    it('keeps a group open after a page change and back', async () => {
      const user = userEvent.setup();
      const singles = Array.from({ length: 25 }, (_, index) => ({
        ...hendricks,
        id: 100 + index,
        name: `Bottle ${index + 1}`,
      }));
      const group = [
        { ...absolut, id: 1 },
        { ...absolut, id: 2 },
      ];
      mockBottles([...singles, ...group]);
      renderPage();
      await screen.findByText('Bottle 1');

      await user.click(screen.getByText('2', { selector: 'nav button' }));
      await user.click(screen.getByText('×2'));
      expect(screen.getAllByText('Absolut')).toHaveLength(3);
      await user.click(screen.getByText('1', { selector: 'nav button' }));
      await user.click(screen.getByText('2', { selector: 'nav button' }));

      expect(screen.getAllByText('Absolut')).toHaveLength(3);
    });

    it('keeps a group open after a search hides it and shows it again', async () => {
      const user = userEvent.setup();
      mockBottles([absolut, { ...absolut, id: 3 }, hendricks]);
      renderPage();
      await user.click(await screen.findByText('×2'));

      await user.type(screen.getByPlaceholderText('Search...'), 'hend');
      expect(screen.queryByText('Absolut')).not.toBeInTheDocument();
      await user.clear(screen.getByPlaceholderText('Search...'));

      expect(screen.getAllByText('Absolut')).toHaveLength(3);
    });

    it('closes an open group on a second click', async () => {
      const user = userEvent.setup();
      mockBottles([absolut, { ...absolut, id: 3 }]);
      renderPage();
      await user.click(await screen.findByText('×2'));
      expect(screen.getAllByText('Absolut')).toHaveLength(3);

      await user.click(screen.getByText('×2'));

      expect(screen.getAllByText('Absolut')).toHaveLength(1);
    });

    it('keeps the empty bottles in a collapsed history', async () => {
      const user = userEvent.setup();
      mockBottles([absolut, hendricks, emptyBottle]);
      await renderLoadedPage();
      expect(screen.queryByText('Finished rum')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /History \(empty\) \(1\)/ }));

      expect(screen.getByText('Finished rum')).toBeInTheDocument();
      expect(screen.getByText('Available bottles (2)')).toBeInTheDocument();
    });

    it('shows the price of 0 of an empty bottle in the history', async () => {
      const user = userEvent.setup();
      mockBottles([absolut, { ...emptyBottle, purchasePrice: 0 }]);
      await renderLoadedPage();

      await user.click(screen.getByRole('button', { name: /History \(empty\)/ }));

      expect(screen.getByText('Finished rum').closest('tr')).toHaveTextContent('€0.00');
    });

    it.each([
      ['en', /History \(empty\)/, 'Edit', 'Delete'],
      ['fr', /Historique \(vides\)/, 'Modifier', 'Supprimer'],
    ])(
      'wraps 80-character unbroken names without clipping across groups, rows and history in %s',
      async (language, historyButton, editLabel, deleteLabel) => {
        await i18n.changeLanguage(language);
        const user = userEvent.setup();
        const groupName = 'G'.repeat(80);
        const standaloneName = 'S'.repeat(80);
        const historyName = 'H'.repeat(80);
        mockBottles([
          { ...absolut, id: 10, name: groupName, location: 'Bar', isApero: true },
          { ...absolut, id: 11, name: groupName, location: 'Cellar', isApero: true },
          { ...hendricks, id: 12, name: standaloneName },
          { ...emptyBottle, id: 13, name: historyName },
        ]);
        renderPage();

        const expectUnclippedWrap = (el: HTMLElement) => {
          expect(el).toHaveClass('wrap-break-word');
          expect(el).not.toHaveClass('truncate');
          expect(el).not.toHaveClass('overflow-hidden');
          expect(el.closest('td')).not.toHaveClass('overflow-hidden');
        };

        const groupToggle = await screen.findByRole('button', { name: new RegExp(groupName) });
        expect(groupToggle).toHaveClass('max-w-64');
        expect(groupToggle.querySelector('svg')).toHaveClass('shrink-0');
        expect(within(groupToggle).getByText('×2')).toHaveClass('shrink-0');
        const groupNameEl = within(groupToggle).getByText(groupName);
        expect(groupNameEl).toHaveClass('min-w-0');
        expectUnclippedWrap(groupNameEl);

        await user.click(groupToggle);
        const allGroupNames = screen.getAllByText(groupName);
        expect(allGroupNames).toHaveLength(3);
        const childNameEl = allGroupNames[1]!;
        expect(childNameEl).toHaveClass('max-w-58');
        expectUnclippedWrap(childNameEl);
        const childRow = childNameEl.closest('tr')!;
        expect(within(childRow).getByRole('button', { name: editLabel })).toBeInTheDocument();
        expect(within(childRow).getByRole('button', { name: deleteLabel })).toBeInTheDocument();

        const standaloneNameEl = screen.getByText(standaloneName);
        expect(standaloneNameEl).toHaveClass('max-w-64');
        expectUnclippedWrap(standaloneNameEl);
        const standaloneRow = standaloneNameEl.closest('tr')!;
        expect(within(standaloneRow).getByRole('button', { name: editLabel })).toBeInTheDocument();
        expect(
          within(standaloneRow).getByRole('button', { name: deleteLabel }),
        ).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: historyButton }));
        const historyNameEl = screen.getByText(historyName);
        expect(historyNameEl).toHaveClass('max-w-64', 'sm:max-w-md');
        expectUnclippedWrap(historyNameEl);
        const historyRow = historyNameEl.closest('tr')!;
        expect(within(historyRow).getByRole('button', { name: editLabel })).toBeInTheDocument();
        expect(within(historyRow).getByRole('button', { name: deleteLabel })).toBeInTheDocument();
      },
    );
  });

  describe('form', () => {
    it('disables the add button while no category is loaded', async () => {
      mockApiResponse('get', '/api/categories', []);
      await renderLoadedPage();

      const addButton = screen.getByRole('button', { name: 'Add Bottle' });
      expect(addButton).toBeDisabled();
      expect(addButton).toHaveAttribute('title', 'Create a category first to add bottles');
    });

    it('creates a bottle in the first category and confirms with a toast', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();
      const created = captureRequest('post', '/api/bottles');
      await openCreateForm(user);

      await user.type(nameInput(), 'New Whisky');
      await user.click(within(dialog()).getByLabelText('Can be served as an aperitif'));
      await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

      expect(await created.body).toEqual({
        name: 'New Whisky',
        categoryId: 1,
        purchasePrice: null,
        capacityMl: 700,
        remainingPercent: 100,
        openedAt: null,
        alcoholPercentage: null,
        location: null,
        isApero: true,
        isDigestif: false,
        quantity: 1,
      });
      expect(await screen.findByText('Bottle created')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('sends every field of the form', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();
      const created = captureRequest('post', '/api/bottles');
      await openCreateForm(user);
      const form = within(dialog());

      await user.type(nameInput(), 'Tanqueray');
      await user.selectOptions(form.getByLabelText('Category'), '2');
      fireEvent.change(form.getByLabelText('Capacity (ml)'), { target: { value: '1000' } });
      await user.type(form.getByLabelText('Purchase price (€)'), '32.5');
      fireEvent.change(form.getByLabelText(/Remaining \(%\)/), { target: { value: '60' } });
      await user.type(form.getByLabelText('Opened On'), '10/01/2026');
      await user.type(form.getByLabelText('Alcohol (% vol.)'), '43.1');
      await user.type(form.getByLabelText('Location'), 'Shelf');
      await user.click(form.getByLabelText('Can be served as a digestif'));
      await user.click(form.getByRole('button', { name: 'Save' }));

      expect(await created.body).toEqual({
        name: 'Tanqueray',
        categoryId: 2,
        purchasePrice: 32.5,
        capacityMl: 1000,
        remainingPercent: 60,
        openedAt: '2026-10-01',
        alcoholPercentage: 43.1,
        location: 'Shelf',
        isApero: false,
        isDigestif: true,
        quantity: 1,
      });
    });

    it('creates several identical bottles at once', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();
      const created = captureRequest('post', '/api/bottles');
      await openCreateForm(user);

      await user.type(nameInput(), 'Rum');
      // An emptied field snaps back to 1, so set the value in one go.
      fireEvent.change(within(dialog()).getByLabelText('Quantity'), { target: { value: '3' } });
      expect(within(dialog()).getByText('3 identical bottles will be created')).toBeInTheDocument();
      await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

      expect(await created.body).toMatchObject({ name: 'Rum', quantity: 3 });
    });

    it('sends a single request on a fast double click on save', async () => {
      const user = userEvent.setup();
      mockApiPending('post', '/api/bottles');
      const created = captureRequest('post', '/api/bottles');
      await renderLoadedPage();
      await openCreateForm(user);
      await user.type(nameInput(), 'Rum');
      const save = within(dialog()).getByRole('button', { name: 'Save' });

      fireEvent.click(save);
      fireEvent.click(save);

      await waitFor(() => expect(save).toBeDisabled());
      expect(created.count()).toBe(1);
    });

    it('does not submit "save and duplicate" when the name is empty', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();
      const created = captureRequest('post', '/api/bottles');
      await openCreateForm(user);

      await user.click(within(dialog()).getByRole('button', { name: 'Save and duplicate' }));

      expect(created.count()).toBe(0);
      expect((nameInput() as HTMLInputElement).validity.valueMissing).toBe(true);
    });

    it.each([
      [
        'en',
        'Add Bottle',
        'Name (brand)',
        'Save and duplicate',
        'Name: required',
        'Bottle created',
      ],
      [
        'fr',
        'Ajouter une bouteille',
        'Nom (marque)',
        'Enregistrer et dupliquer',
        'Nom : obligatoire',
        'Bouteille créée',
      ],
    ])(
      'clears the refusal on a successful duplicate without closing the form in %s',
      async (language, add, label, duplicate, error, success) => {
        await i18n.changeLanguage(language);
        const user = userEvent.setup();
        mockValidationError('post', '/api/bottles', [{ path: 'body.name', code: 'too_small' }]);
        await renderLoadedPage();
        await user.click(screen.getByRole('button', { name: add }));
        const modal = within(dialog());
        const name = modal.getByRole('textbox', { name: label });
        await user.type(name, '   ');
        const submit = modal.getByRole('button', { name: duplicate });
        await user.click(submit);
        await modal.findByText(error);
        expect(screen.getAllByText(error)).toHaveLength(1);
        expect(name).toHaveValue('   ');
        mockApiResponse('post', '/api/bottles', absolut, 201);
        await user.clear(name);
        await user.type(name, 'Absolut');
        expect(modal.getByRole('alert')).toHaveTextContent(error);
        await user.click(submit);
        await screen.findByText(success);
        expect(modal.getByRole('alert')).toBeEmptyDOMElement();
        expect(name).toHaveValue('Absolut');
      },
    );

    it('keeps a refused bottle edit and restores focus after dismissal', async () => {
      const user = userEvent.setup();
      mockApiError('put', '/api/bottles/:id', 409, 'Conflict');
      const queryClient = createQueryClient();
      queryClient.setQueryData(qk.cocktails, []);
      renderWithFeedback(<BottlesPage />, { queryClient });
      await screen.findByText('Absolut');
      await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
      await user.type(nameInput(), ' Gold{Enter}');
      const modal = within(dialog());
      const dismiss = await modal.findByRole('button', { name: 'Dismiss error' });
      expect(dismiss).toHaveFocus();
      expect(modal.getByRole('alert')).toHaveTextContent('Conflict');
      await user.click(dismiss);
      expect(modal.getByRole('button', { name: 'Save' })).toHaveFocus();
      expect(nameInput()).toHaveValue('Absolut Gold');
      expect(queryClient.getQueryState(qk.cocktails)?.isInvalidated).toBe(false);
    });

    it('creates the bottle and keeps the form open on "save and duplicate"', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();
      const created = captureRequest('post', '/api/bottles');
      await openCreateForm(user);

      await user.type(nameInput(), 'New Whisky');
      await user.click(within(dialog()).getByRole('button', { name: 'Save and duplicate' }));

      expect(await created.body).toMatchObject({ name: 'New Whisky', categoryId: 1 });
      expect(await screen.findByText('Bottle created')).toBeInTheDocument();
      expect(within(dialog()).getByDisplayValue('New Whisky')).toBeInTheDocument();

      // The intent is reset: a plain save afterwards closes the form.
      await user.click(within(dialog()).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(created.count()).toBe(2);
    });

    it('pressing Enter in the name field saves and closes the form', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();
      const created = captureRequest('post', '/api/bottles');
      await openCreateForm(user);

      await user.type(nameInput(), 'New Whisky{Enter}');

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(created.count()).toBe(1);
    });

    it('opens the edit form filled with the bottle', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();

      await user.click(screen.getAllByRole('button', { name: 'Edit' })[1]!);

      expect(screen.getByText('Edit Bottle')).toBeInTheDocument();
      expect(nameInput()).toHaveValue('Hendricks');
      expect(within(dialog()).getByLabelText('Opened On')).toHaveValue('06/01/2024');
      expect(within(dialog()).getByLabelText('Can be served as an aperitif')).toBeChecked();
      expect(within(dialog()).getByLabelText('Can be served as a digestif')).not.toBeChecked();
      expect(
        within(dialog()).queryByRole('button', { name: 'Save and duplicate' }),
      ).not.toBeInTheDocument();
    });

    it.each([200, 409])(
      'protects the reopened bottle while the first PUT awaits HTTP %i',
      async (status) => {
        const user = userEvent.setup();
        const client = createTestQueryClient();
        const writes: number[] = [];
        const requests: number[] = [];
        let release = () => {};
        const pending = new Promise<void>((resolve) => {
          release = resolve;
        });
        server.use(
          http.put('/api/bottles/1', async ({ request }) => {
            const remaining = Number((await readJsonObject(request)).remainingPercent);
            requests.push(remaining);
            if (remaining === 60) {
              await pending;
              if (status === 409) return errorResponse(409, 'Old refusal');
            }
            writes.push(remaining);
            return HttpResponse.json({ ...absolut, remainingPercent: remaining });
          }),
        );
        renderWithFeedback(<BottlesPage />, { queryClient: client });
        await screen.findByText('Absolut');
        const edit = async (value: number) => {
          await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
          fireEvent.change(within(dialog()).getByRole('slider'), { target: { value } });
          return within(dialog()).getByRole('button', { name: /Save$/ });
        };
        await user.click(await edit(60));
        await waitFor(() => expect(requests).toEqual([60]));
        await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
        const save = await edit(30);
        expect.soft(save).toBeDisabled();
        expect.soft(save).toHaveAttribute('aria-busy', 'true');
        await user.click(save);
        await waitFor(() => expect(client.isMutating()).toBe(1));
        expect.soft(requests).toEqual([60]);
        release();
        await waitFor(() => expect(client.isMutating()).toBe(0));
        expect(writes).toEqual(status === 200 ? [60] : []);
        await waitFor(() => expect(save).toBeEnabled());
        expect(within(dialog()).getByRole('slider')).toHaveValue('30');
        expect(within(dialog()).getByRole('alert')).toBeEmptyDOMElement();
        expect(screen.queryByText('Old refusal')).not.toBeInTheDocument();
        await user.click(save);
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(requests).toEqual([60, 30]);
        expect(writes).toEqual(status === 200 ? [60, 30] : [30]);
      },
    );

    it('lets another bottle save while the first update is detached', async () => {
      const user = userEvent.setup();
      const client = createTestQueryClient();
      const release = holdApiResponse('put', '/api/bottles/1', { error: 'Old refusal' }, 409);
      const second = captureRequest('put', '/api/bottles/2');
      renderWithFeedback(<BottlesPage />, { queryClient: client });
      await screen.findByText('Absolut');
      await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
      await user.click(within(dialog()).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(client.isMutating()).toBe(1));
      await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
      await user.click(screen.getAllByRole('button', { name: 'Edit' })[1]!);
      await user.click(within(dialog()).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(second.count()).toBe(1);
      expect(client.isMutating()).toBe(1);
      release();
      await waitFor(() => expect(client.isMutating()).toBe(0));
      expect(screen.queryByText('Old refusal')).not.toBeInTheDocument();
    });

    it('updates a bottle without a quantity and confirms with a toast', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();
      const updated = captureRequest('put', '/api/bottles/:id');
      await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);

      await user.clear(nameInput());
      await user.type(nameInput(), 'Absolut Elyx');
      await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

      expect((await updated.url).pathname).toBe('/api/bottles/1');
      const body = await updated.body;
      expect(body).toMatchObject({
        name: 'Absolut Elyx',
        purchasePrice: 25,
        alcoholPercentage: 40,
        location: 'Bar',
      });
      expect(body).not.toHaveProperty('quantity');
      expect(await screen.findByText('Bottle updated')).toBeInTheDocument();
    });

    it('refreshes the shortages badge after a bottle is updated, without leaving the page', async () => {
      const user = userEvent.setup();
      renderWithFeedback(
        <>
          <BottlesPage />
          <ShortagesBadge />
        </>,
      );
      await screen.findByText('Absolut');
      await waitFor(() => expect(screen.getByTestId('shortages-badge')).toHaveTextContent('0'));
      mockApiResponse('get', '/api/shortages', [buildShortage({ category: { id: 1 } })]);
      const shortagesReloaded = captureRequest('get', '/api/shortages');

      await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]!);
      await user.click(within(dialog()).getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(screen.getByTestId('shortages-badge')).toHaveTextContent('1'));
      expect(shortagesReloaded.count()).toBe(1);
    });
  });

  describe('deletion', () => {
    const mule = { id: 4, name: 'Moscow Mule' };
    const other = { id: 5, name: 'Daiquiri' };
    const impact = { cocktails: [{ ...mule, removedLines: 2 }], bottles: [], menus: [] };
    const dash = buildUnitListItem({ id: 1, name: 'Dash' });
    const spoon = buildUnitListItem({ id: 2, name: 'Spoon', cocktails: [other] });
    const before = [
      { ...dash, cocktails: [mule] },
      { ...spoon, cocktails: [mule, other] },
    ];

    function observeFreshUnits() {
      const queryClient = createQueryClient();
      queryClient.setQueryData(qk.units, before);
      const reads = captureRequest('get', '/api/units');
      renderHook(useUnits, { queryClient });
      const expectUnchanged = async () => {
        await waitFor(() => expect(queryClient.isFetching() + queryClient.isMutating()).toBe(0));
        expect(reads.count()).toBe(0);
        expect(queryClient.getQueryState(qk.units)?.isInvalidated).toBe(false);
      };
      return { queryClient, expectUnchanged };
    }

    async function requestForcedDelete(
      user: User,
      queryClient: ReturnType<typeof createQueryClient>,
    ) {
      mockApiResponse('get', '/api/bottles/1/deletion-impact', impact);
      const requests = mockItemInUse('/api/bottles/:id', impact);
      const page = renderWithFeedback(<BottlesPage />, { queryClient });
      await screen.findByText('Absolut');
      await confirmDeletion(user);
      const forced = within(
        await screen.findByRole('alertdialog', { name: 'Delete “Absolut” anyway?' }),
      );
      expect(forced.getByText(/Moscow Mule: 2 lines removed/)).toBeVisible();
      const submit = forced.getByRole('button', { name: 'Delete anyway' });
      expect(submit).toBeDisabled();
      expect(requests).toMatchObject([{ pathname: '/api/bottles/1', search: '' }]);
      const accept = async () => {
        await user.click(
          forced.getByRole('checkbox', {
            name: 'I understand that these recipes will be changed',
          }),
        );
        await user.click(submit);
      };
      return {
        page,
        requests,
        accept,
        cancel: () => user.click(forced.getByRole('button', { name: 'Cancel' })),
      };
    }

    function expectForcedBottleDeletion(requests: URL[]) {
      expect(requests.map(({ pathname, search }) => pathname + search)).toEqual([
        '/api/bottles/1',
        '/api/bottles/1?force=true',
      ]);
    }

    it('refreshes cached unit usages on the next visit after a forced bottle deletion', async () => {
      const user = userEvent.setup();
      const queryClient = createQueryClient();
      queryClient.setQueryData(qk.units, before);
      mockApiResponse('get', '/api/units', [dash, spoon]);
      const reads = captureRequest('get', '/api/units');
      const { page, requests, accept } = await requestForcedDelete(user, queryClient);
      expect(queryClient.getQueryState(qk.units)?.isInvalidated).toBe(false);
      const reloaded = captureRequest('get', '/api/bottles');
      await accept();
      await screen.findByText('Bottle deleted: 1 cocktail changed.');
      await waitFor(() => expect(reloaded.count()).toBe(1));
      page.unmount();
      expect(reads.count()).toBe(0);
      renderWithFeedback(<UnitsPage />, { queryClient });
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      expect(reads.count()).toBe(1);
      await user.click(
        await screen.findByRole('button', { name: 'Show the 1 recipe that uses Spoon' }),
      );
      expect(screen.getByRole('link', { name: other.name })).toBeVisible();
      expect(screen.queryByRole('link', { name: mule.name })).not.toBeInTheDocument();
      await user.click(within(dialog()).getByRole('button', { name: 'Close' }));

      // Another writer may already have reused the unit.
      const deletions = mockItemInUse('/api/units/1', {
        ...impact,
        cocktails: [{ ...other, removedLines: 1 }],
      });
      const row = screen.getByText('Unused').closest('tr')!;
      await user.click(within(row).getByRole('button', { name: 'Delete' }));
      const confirmation = within(await screen.findByRole('alertdialog'));
      expect(deletions).toHaveLength(0);
      await user.click(confirmation.getByRole('button', { name: 'Delete' }));
      await screen.findByText(/Change the unit of these recipe lines first/);
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(deletions.map((url) => url.search)).toEqual(['']);
      expectForcedBottleDeletion(requests);
    });

    it('replaces an outstanding first usage read after a forced bottle deletion', async () => {
      const queryClient = createQueryClient();
      const user = userEvent.setup();
      const { requests, accept } = await requestForcedDelete(user, queryClient);
      const finish = holdApiResponse('get', '/api/units', before);
      const signals: AbortSignal[] = [];
      server.use(
        http.get('/api/units', ({ request }) => {
          signals.push(request.signal);
        }),
      );
      const { result } = renderHook(useUnits, { queryClient });
      await waitFor(() => expect(signals).toHaveLength(1));
      const first = queryClient.getQueryCache().find({ queryKey: qk.units })!.promise;
      mockApiResponse('get', '/api/units', [dash, spoon]);
      const reads = captureRequest('get', '/api/units');
      await accept();
      await screen.findByText('Bottle deleted: 1 cocktail changed.');
      finish();
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      expect(reads.count()).toBe(1);
      await expect(first).rejects.toBeInstanceOf(CancelledError);
      expect(signals[0]?.aborted).toBe(true);
      expect(queryClient.getQueryState(qk.units)?.dataUpdateCount).toBe(1);
      await waitFor(() => expect(result.current.data).toEqual([dash, spoon]));
      expectForcedBottleDeletion(requests);
    });

    it('deletes a bottle after confirmation and refreshes everything that shows bottles', async () => {
      const user = userEvent.setup();
      const { queryClient, expectUnchanged } = observeFreshUnits();
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      renderWithFeedback(<BottlesPage />, { queryClient });
      await screen.findByText('Absolut');
      const deleted = captureRequest('delete', '/api/bottles/:id');

      await confirmDeletion(user);

      expect(await screen.findByText('Bottle deleted')).toBeInTheDocument();
      await expectUnchanged();
      expect(deleted.count()).toBe(1);
      expect(await deleted.url).toMatchObject({ pathname: '/api/bottles/1', search: '' });
      const refreshed = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
      expect(refreshed).toEqual([
        qk.cocktails,
        qk.bottles,
        qk.shortages,
        qk.categories,
        qk.menus,
        qk.availability,
      ]);
    });

    it('deletes an empty bottle from the history', async () => {
      const user = userEvent.setup();
      mockBottles([emptyBottle]);
      const deleted = captureRequest('delete', '/api/bottles/:id');
      renderPage();
      await user.click(await screen.findByRole('button', { name: /History \(empty\)/ }));

      await confirmDeletion(user, 'Delete the bottle “Finished rum”?');

      expect((await deleted.url).pathname).toBe('/api/bottles/9');
    });

    it('does not delete when the dialog is cancelled', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();
      const deleted = captureRequest('delete', '/api/bottles/:id');

      await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
      await user.click(
        within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
      );

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(deleted.count()).toBe(0);
    });

    it('names the menus the deletion removes the bottle from before asking', async () => {
      const user = userEvent.setup();
      mockApiResponse('get', '/api/bottles/:id/deletion-impact', {
        cocktails: [],
        bottles: [],
        menus: [
          { id: 2, name: 'Winter menu', isPublic: true },
          { id: 3, name: 'Terrace', isPublic: false },
        ],
      });
      const impact = captureRequest('get', '/api/bottles/:id/deletion-impact');
      await renderLoadedPage();

      await confirmDeletion(
        user,
        'Delete the bottle “Absolut”? It will be removed from 2 menus: Winter menu (published), Terrace.',
      );

      expect((await impact.url).pathname).toBe('/api/bottles/1/deletion-impact');
      expect(await screen.findByText('Bottle deleted')).toBeInTheDocument();
    });

    it('names the menus in French, with the plural and the gender of a bottle', async () => {
      const user = userEvent.setup();
      await i18n.changeLanguage('fr');
      mockApiResponse('get', '/api/bottles/:id/deletion-impact', {
        cocktails: [],
        bottles: [],
        menus: [
          { id: 2, name: 'Carte d’hiver', isPublic: true },
          { id: 3, name: 'Apéro terrasse', isPublic: false },
        ],
      });
      await renderLoadedPage();

      await user.click(screen.getAllByRole('button', { name: 'Supprimer' })[0]!);

      expect(await screen.findByRole('alertdialog')).toHaveAccessibleDescription(
        'Supprimer la bouteille « Absolut » ? Elle sera retirée de 2 cartes : Carte d’hiver (publiée), Apéro terrasse.',
      );
    });

    it('asks nothing and deletes nothing when the menus of the bottle cannot be read', async () => {
      const user = userEvent.setup();
      mockApiError('get', '/api/bottles/:id/deletion-impact', 404, 'Resource not found');
      const deleted = captureRequest('delete', '/api/bottles/:id');
      await renderLoadedPage();

      await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);

      await waitFor(() =>
        expect(screen.getByRole('alert')).toHaveTextContent('Resource not found'),
      );
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(deleted.count()).toBe(0);
    });

    it.each([409, 200])(
      'keeps unit usages when the forced DELETE removes no lines (HTTP %i)',
      async (status) => {
        const user = userEvent.setup();
        const { queryClient, expectUnchanged } = observeFreshUnits();
        const { requests, accept } = await requestForcedDelete(user, queryClient);
        const path = '/api/bottles/1';
        // The server recomputes the impact at deletion time.
        const result = { deleted: true, message: 'Deleted', impact: { ...impact, cocktails: [] } };
        mockApiResponse('delete', path, status === 409 ? { error: 'Conflict' } : result, status);
        const forced = captureRequest('delete', path);
        await accept();
        await screen.findByText(status === 409 ? 'Conflict' : 'Bottle deleted');
        await expectUnchanged();
        expect(requests.map((url) => url.search)).toEqual(['']);
        expect((await forced.url).search).toBe('?force=true');
        expect(forced.count()).toBe(1);
      },
    );

    it('retries only the usage read after a 429 following a forced bottle deletion', async () => {
      const user = userEvent.setup();
      const queryClient = createQueryClient();
      queryClient.setQueryData(qk.units, before);
      const { page, requests, accept } = await requestForcedDelete(user, queryClient);
      mockApiError('get', '/api/units', 429, 'Busy');
      const refused = captureRequest('get', '/api/units');
      await accept();
      await screen.findByText('Bottle deleted: 1 cocktail changed.');
      page.unmount();
      renderWithFeedback(<UnitsPage />, { queryClient });
      const retry = await screen.findByRole('button', { name: 'Retry' });
      expect(refused.count()).toBe(1);
      expect(
        screen.getByRole('button', { name: 'Show the 1 recipe that uses Dash' }),
      ).toBeVisible();
      mockApiResponse('get', '/api/units', [dash, spoon]);
      const reads = captureRequest('get', '/api/units');
      await user.click(retry);
      await screen.findByText('Unused');
      expect(reads.count()).toBe(1);
      expectForcedBottleDeletion(requests);
    });

    it('keeps a bottle in use when the forced deletion is cancelled', async () => {
      const user = userEvent.setup();
      const { queryClient, expectUnchanged } = observeFreshUnits();
      const { requests, cancel } = await requestForcedDelete(user, queryClient);
      await cancel();

      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent(
          'Nothing was deleted. Used by these cocktails: Moscow Mule.',
        ),
      );
      expect(screen.getByRole('alert')).toBeEmptyDOMElement();
      await expectUnchanged();
      expect(requests.map(({ pathname, search }) => pathname + search)).toEqual(['/api/bottles/1']);
      expect(screen.getByText('Absolut')).toBeInTheDocument();
    });
  });

  describe('import and export', () => {
    it('opens and closes the import wizard', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();

      await user.click(screen.getByRole('button', { name: 'Import' }));
      expect(screen.getByTestId('import-wizard')).toBeInTheDocument();
      await user.click(screen.getByText('close-wizard'));

      expect(screen.queryByTestId('import-wizard')).not.toBeInTheDocument();
    });

    it('refreshes the bottles, categories and category types after an import', async () => {
      const user = userEvent.setup();
      const queryClient = createTestQueryClient();
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      renderWithFeedback(<BottlesPage />, { queryClient });
      await screen.findByText('Absolut');
      const reloaded = captureRequest('get', '/api/bottles');

      await user.click(screen.getByRole('button', { name: 'Import' }));
      await user.click(screen.getByText('finish-import'));

      const refreshed = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
      expect(refreshed).toEqual([
        qk.bottles,
        qk.shortages,
        qk.categories,
        qk.menus,
        qk.availability,
        qk.categoryTypes,
      ]);
      await waitFor(() => expect(reloaded.count()).toBe(1));
    });

    it('exports the filtered bottles in the chosen format', async () => {
      const user = userEvent.setup();
      const downloads = mockDownload();
      await renderLoadedPage();
      const exported = captureRequest('post', '/api/bottles/export');
      await user.type(screen.getByPlaceholderText('Search...'), 'abs');

      await user.click(screen.getByRole('button', { name: 'Export 1 bottle' }));
      await user.click(screen.getByText('Export (CSV)'));

      expect(await exported.body).toMatchObject({ format: 'csv', ids: [absolut.id] });
      // Saved under the name sent by the server (Content-Disposition)
      await waitFor(() => expect(downloads).toEqual(['bottles.csv']));
      expect(screen.queryByText('Export (JSON)')).not.toBeInTheDocument();
    });

    it('exports in JSON', async () => {
      const user = userEvent.setup();
      const downloads = mockDownload();
      await renderLoadedPage();
      const exported = captureRequest('post', '/api/bottles/export');

      await user.click(screen.getByRole('button', { name: 'Export 2 bottles' }));
      await user.click(screen.getByText('Export (JSON)'));

      expect(await exported.body).toMatchObject({
        format: 'json',
        ids: [absolut.id, hendricks.id],
      });
      await waitFor(() => expect(downloads).toHaveLength(1));
      // The menu closes: its button takes the focus back.
      expect(screen.getByRole('button', { name: 'Export 2 bottles' })).toHaveFocus();
    });

    it('closes the export menu on a click outside', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();

      await user.click(screen.getByRole('button', { name: 'Export 2 bottles' }));
      expect(screen.getByText('Export (JSON)')).toBeInTheDocument();
      await user.click(screen.getByText('Bottles'));

      expect(screen.queryByText('Export (JSON)')).not.toBeInTheDocument();
    });

    it('closes the export menu on Escape and gives the focus back to its button', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();
      const exportButton = screen.getByRole('button', { name: 'Export 2 bottles' });

      await user.click(exportButton);
      expect(exportButton).toHaveAttribute('aria-expanded', 'true');
      await user.keyboard('{Escape}');

      expect(screen.queryByText('Export (JSON)')).not.toBeInTheDocument();
      expect(exportButton).toHaveAttribute('aria-expanded', 'false');
      expect(exportButton).toHaveFocus();
    });

    it('names its filter fields and announces the number of bottles once filtered', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();
      const search = screen.getByRole('searchbox', { name: 'Search bottles' });
      expect(screen.getByRole('combobox', { name: 'Filter by category' })).toBeInTheDocument();

      await user.type(search, 'abs');

      expect(await screen.findByText(/^\d+ results?$/)).toHaveAttribute('aria-live', 'polite');
    });

    it('shows an export failure in an error toast', async () => {
      const user = userEvent.setup();
      mockApiError('post', '/api/bottles/export', 500, 'Export failed');
      await renderLoadedPage();

      await user.click(screen.getByRole('button', { name: 'Export 2 bottles' }));
      await user.click(screen.getByText('Export (JSON)'));

      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Export failed'));
    });
  });

  describe('links from other pages', () => {
    function visit(path: string) {
      window.history.pushState({}, '', path);
    }

    afterEach(() => {
      window.history.replaceState({}, '', '/');
    });

    it('opens the form of the bottle a link names, then forgets the request', async () => {
      const user = userEvent.setup();
      visit(bottleEditPath(2));
      renderPage();

      expect(await screen.findByText('Edit Bottle')).toBeInTheDocument();
      expect(nameInput()).toHaveValue('Hendricks');
      await waitFor(() => expect(window.location.search).toBe(''));
      expect(window.location.pathname).toBe('/admin/bottles');

      await user.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('opens the form of a new bottle in the category a link names', async () => {
      visit(newBottlePath(2));
      renderPage();

      const category = await within(await screen.findByRole('dialog')).findByLabelText('Category');
      expect(category).toHaveValue('2');
      expect(nameInput()).toHaveValue('');
      await waitFor(() => expect(window.location.search).toBe(''));
    });

    function categoryFilter() {
      return screen.getByRole('combobox', { name: 'Filter by category' });
    }

    it('lists only the bottles of the category a link names, with its name in the filter', async () => {
      visit(bottlesInCategoryPath(2));
      renderPage();

      expect(await screen.findByText('Hendricks')).toBeInTheDocument();
      expect(screen.queryByText('Absolut')).not.toBeInTheDocument();
      await waitFor(() => expect(categoryFilter()).toHaveValue('Gin'));
      expect(window.location.search).toBe('?categoryId=2');
    });

    it('keeps the category filter when a link also opens a bottle', async () => {
      visit('/admin/bottles?categoryId=2&edit=2');
      renderPage();

      expect(await screen.findByText('Edit Bottle')).toBeInTheDocument();
      await waitFor(() => expect(window.location.search).toBe('?categoryId=2'));
    });

    it('writes the picked category in the address, and removes it when the filter is cleared', async () => {
      const user = userEvent.setup();
      await renderLoadedPage();

      await user.type(categoryFilter(), 'vod');
      await user.click(screen.getByRole('option', { name: 'Vodka' }));

      expect(window.location.search).toBe('?categoryId=1');
      expect(categoryFilter()).toHaveValue('Vodka');
      expect(screen.queryByText('Hendricks')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Clear' }));

      expect(window.location.search).toBe('');
      expect(categoryFilter()).toHaveValue('');
      expect(screen.getByText('Hendricks')).toBeInTheDocument();
    });

    it('drops the picked category from the address once the admin types another name', async () => {
      const user = userEvent.setup();
      visit(bottlesInCategoryPath(1));
      renderPage();
      await waitFor(() => expect(categoryFilter()).toHaveValue('Vodka'));

      await user.type(categoryFilter(), 'x');

      expect(window.location.search).toBe('');
      expect(categoryFilter()).toHaveValue('Vodkax');
    });

    it('filters nothing for a category id that names no category', async () => {
      visit(bottlesInCategoryPath(99));
      renderPage();

      expect(await screen.findByText('Hendricks')).toBeInTheDocument();
      await waitFor(() => expect(screen.getByText('Absolut')).toBeInTheDocument());
      expect(categoryFilter()).toHaveValue('');
    });

    it('opens nothing for a bottle or a category that does not exist', async () => {
      visit('/admin/bottles?edit=99&newInCategory=abc');
      await renderLoadedPage();

      await waitFor(() => expect(window.location.search).toBe(''));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
