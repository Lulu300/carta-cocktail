import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { render, renderHook, screen, waitFor, within } from '../../test/test-utils';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import i18n from '../../i18n';
import { qk } from '../../queries/keys';
import { createQueryClient } from '../../queries/queryClient';
import { useShortages } from '../../queries/shortages';
import { axe } from '../../test/axe';
import {
  buildCategoryType,
  buildIngredientListItem,
  buildMenuSummary,
  buildPublicCocktail,
  buildPublicMenu,
  buildShortage,
  buildShortageBottle,
  buildUnit,
} from '../../test/factories';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { server } from '../../test/msw/server';
import {
  captureRequest,
  holdApiResponse,
  mockApiError,
  mockApiPending,
  mockApiResponse,
} from '../../test/msw/utils';
import IngredientsPage from './IngredientsPage';
import ShortagesPage from './ShortagesPage';

const vodka = buildShortage({
  category: { id: 1, name: 'Vodka', desiredStock: 3, minimumPercent: 30 },
  totalPercent: 100,
  requiredPercent: 230,
  bottles: [buildShortageBottle({ id: 11, name: 'Absolut', remainingPercent: 100 })],
  cocktails: [
    { id: 31, name: 'Moscow Mule', isAvailable: false },
    { id: 32, name: 'Cosmopolitan', isAvailable: true },
  ],
});
const gin = buildShortage({
  category: {
    id: 2,
    name: 'Gin',
    nameTranslations: { en: 'Dry gin', fr: 'Gin sec' },
    categoryType: { name: 'LIQUEUR', nameTranslations: { en: 'Liqueur' }, color: 'purple' },
    desiredStock: 1,
  },
  totalPercent: 20,
  requiredPercent: 30,
  bottles: [
    buildShortageBottle({ id: 21, name: 'Tanqueray', remainingPercent: 0 }),
    buildShortageBottle({
      id: 22,
      name: 'Hendricks',
      remainingPercent: 20,
      capacityMl: 500,
      openedAt: '2026-11-02T00:00:00.000Z',
      location: 'Top shelf',
    }),
  ],
});
const rum = buildShortage({
  category: { id: 3, name: 'Rum', desiredStock: 2, minimumPercent: 30 },
  totalPercent: 0,
  requiredPercent: 130,
  totalUsable: 0,
  bottles: [],
});

function mockShortages(items = [vodka, gin]) {
  mockApiResponse('get', '/api/shortages', items);
}

/** The card of a category, found by its title. */
function getCard(name: string): HTMLElement {
  return screen.getByRole('article', { name });
}

/** The part of a card under a section title. */
function getSection(card: HTMLElement, name: string): HTMLElement {
  return within(card).getByRole('heading', { level: 3, name }).parentElement!;
}

/** The bottles listed in a card, in order. */
function bottleItems(card: HTMLElement): HTMLElement[] {
  return within(card).queryAllByRole('listitem');
}

describe('ingredient availability in shortages', () => {
  afterEach(clearToasts);

  // One full bottle is below the 2.3-bottle threshold but enough for both recipes.
  // Only the Mule needs ginger. The server puts unavailable recipes first.
  const mule = { id: 31, name: 'Moscow Mule' };
  const bothAvailable = {
    ...vodka,
    cocktails: [vodka.cocktails[1]!, { ...mule, isAvailable: true }],
  };
  const previewPath = '/api/ingredients/availability-impact';
  const bulkPath = '/api/ingredients/bulk-availability';
  const switchPath = '/api/ingredients/7';
  const shortagesPath = '/api/shortages';

  function expectRecipes(available: boolean) {
    const section = getSection(getCard('Vodka'), 'Cocktails that use it (2)');
    const rows = within(section).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual(
      available ? ['Cosmopolitan', 'Moscow Mule'] : ['Moscow MuleUnavailable', 'Cosmopolitan'],
    );
  }

  async function prepare(action: 'switch' | 'bulk' | 'undo', available: boolean) {
    const user = userEvent.setup();
    const queryClient = createQueryClient();
    const ginger = buildIngredientListItem({
      id: 7,
      name: 'Ginger',
      isAvailable: !available,
      cocktails: [mule],
    });
    const mint = buildIngredientListItem({ id: 8, name: 'Mint', isAvailable: !available });
    mockApiResponse('get', '/api/ingredients', [ginger, mint]);
    mockApiResponse('get', previewPath, {
      ingredientIds: action === 'switch' ? [7] : [7, 8],
      cocktails: [mule],
    });
    // Mint changed elsewhere after the preview. Only ginger can be undone.
    mockApiResponse('post', bulkPath, { message: 'OK', updated: 1, ids: [7] });
    const preview = captureRequest('get', previewPath);
    const posts = captureRequest('post', bulkPath);
    const page = renderWithFeedback(<IngredientsPage />, { queryClient });
    const toggle = await screen.findByRole('switch', { name: 'Ginger', checked: !available });
    const state = available ? 'available' : 'unavailable';
    const next = { ...ginger, isAvailable: available };
    const other = { ...mint, isAvailable: action === 'switch' ? !available : available };
    mockApiResponse('get', '/api/ingredients', [next, other]);

    async function confirmBulk() {
      await user.click(screen.getByRole('button', { name: 'All ' + state }));
      const dialog = await screen.findByRole('alertdialog', {
        name: 'Make 2 ingredients ' + state + '?',
      });
      expect(dialog).toHaveTextContent('Moscow Mule');
      expect(posts.count()).toBe(0);
      await user.click(within(dialog).getByRole('button', { name: 'Make them ' + state }));
      expect(await posts.body).toEqual({ available, ids: [7, 8] });
      await screen.findByText('1 ingredient made ' + state);
    }

    if (action === 'undo') {
      await confirmBulk();
      await screen.findByRole('switch', { name: 'Ginger', checked: available });
      mockApiResponse('get', '/api/ingredients', [ginger, other]);
    }
    const write =
      action === 'switch' ? captureRequest('put', switchPath) : captureRequest('post', bulkPath);
    async function change() {
      if (action === 'switch') {
        await user.click(toggle);
        expect(await write.body).toEqual({ isAvailable: available });
      } else if (action === 'bulk') {
        await confirmBulk();
      } else {
        await user.click(screen.getByRole('button', { name: 'Undo' }));
        expect(await write.body).toEqual({ available: !available, ids: [7] });
        await screen.findByText('Previous availability restored');
      }
      expect(preview.count()).toBe(1);
      expect(Object.fromEntries((await preview.url).searchParams)).toEqual({
        available: String(available),
        ...(action === 'switch' && { ids: '7' }),
      });
      await waitFor(() => expect(queryClient.isMutating()).toBe(0));
      page.unmount();
    }
    return { queryClient, user, change, write };
  }

  describe.each(['inactive', 'sidebar', 'pending'] as const)('%s query', (mode) => {
    it.each([
      ['switch', false],
      ['switch', true],
      ['bulk', false],
      ['bulk', true],
      ['undo', false],
      ['undo', true],
    ] as const)('refreshes after %s (set available to %s)', async (action, available) => {
      const { queryClient, change, write } = await prepare(action, available);
      const after = action === 'undo' ? !available : available;
      const previous = after ? vodka : bothAvailable;
      const menu = { id: 1, name: 'Summer', slug: 'summer' };
      const guests = [
        [qk.publicMenus, [buildMenuSummary(menu)]],
        [qk.publicUnits, [buildUnit()]],
        [qk.publicMenu(menu.slug, 'guest'), buildPublicMenu(menu)],
        [qk.publicCocktail(mule.id, 'guest'), buildPublicCocktail(mule)],
      ] as const;
      for (const [key, data] of guests) queryClient.setQueryData(key, structuredClone(data));
      queryClient.setQueryData(qk.availability, {});
      mockShortages([previous]);
      const release =
        mode === 'pending' ? holdApiResponse('get', shortagesPath, [previous]) : undefined;
      const first = captureRequest('get', shortagesPath);
      // AdminLayout keeps this hook mounted even when the shortages page closes.
      if (mode !== 'inactive') renderHook(useShortages, { queryClient });
      if (!release) {
        const visit = render(<ShortagesPage />, { queryClient });
        await screen.findByRole('article', { name: 'Vodka' });
        expectRecipes(!after);
        visit.unmount();
      }
      await first.url;
      expect(first.count()).toBe(1);
      mockShortages([after ? bothAvailable : vodka]);
      const refresh = captureRequest('get', shortagesPath);
      await change();
      expect.soft(refresh.count()).toBe(mode === 'inactive' ? 0 : 1);
      release?.();
      render(<ShortagesPage />, { queryClient });
      await screen.findByRole('article', { name: 'Vodka' });
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      expect.soft(refresh.count()).toBe(1);
      expect(write.count()).toBe(1);
      expect(queryClient.getQueryState(qk.availability)?.isInvalidated).toBe(true);
      for (const [key, data] of guests) {
        const state = queryClient.getQueryState(key);
        expect(state?.data).toEqual(data);
        expect(state?.dataUpdateCount).toBe(1);
        expect(state?.isInvalidated).toBe(false);
      }
      await waitFor(() => expectRecipes(after));
    });
  });

  it('abandons the first read on unmount and reads once on return after a switch', async () => {
    const { queryClient, change, write } = await prepare('switch', false);
    const release = holdApiResponse('get', shortagesPath, [bothAvailable]);
    const signals: AbortSignal[] = [];
    server.use(
      http.get(shortagesPath, ({ request }) => {
        signals.push(request.signal);
      }),
    );
    const visit = render(<ShortagesPage />, { queryClient });
    await waitFor(() => expect(signals).toHaveLength(1));
    expect(signals[0]!.aborted).toBe(false);
    visit.unmount();
    // The last observer left before the write, so the switch did not cause this abort.
    expect(signals[0]!.aborted).toBe(true);
    const state = () => queryClient.getQueryState(qk.shortages);
    expect(state()).toMatchObject({
      fetchStatus: 'idle',
      dataUpdateCount: 0,
      isInvalidated: false,
    });

    mockShortages([vodka]);
    const reads = captureRequest('get', shortagesPath);
    await change();
    expect(state()).toMatchObject({ fetchStatus: 'idle', dataUpdateCount: 0, isInvalidated: true });
    expect(reads.count()).toBe(0);
    render(<ShortagesPage />, { queryClient });
    await screen.findByRole('article', { name: 'Vodka' });
    release();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(state()).toMatchObject({ data: [vodka], dataUpdateCount: 1, isInvalidated: false });
    expectRecipes(false);
    expect(reads.count()).toBe(1);
    expect(write.count()).toBe(1);
  });

  it('keeps the last confirmed recipes after a refused switch', async () => {
    mockApiError('put', switchPath, 409, 'Conflict');
    const { queryClient, change, write } = await prepare('switch', false);
    queryClient.setQueryData(qk.shortages, [bothAvailable]);
    const confirmed = queryClient.getQueryState(qk.shortages);
    const reads = captureRequest('get', shortagesPath);
    await change();
    expect(queryClient.getQueryCache().find({ queryKey: qk.shortages })?.isStale()).toBe(false);
    expect(queryClient.getQueryState(qk.shortages)).toEqual(confirmed);
    renderWithFeedback(<ShortagesPage />, { queryClient });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(queryClient.getQueryState(qk.shortages)).toEqual(confirmed);
    expect(screen.getByRole('alert')).toHaveTextContent('Conflict');
    expectRecipes(true);
    expect(reads.count()).toBe(0);
    expect(write.count()).toBe(1);
  });

  it('retries a failed shortages read without resending the switch', async () => {
    const { queryClient, user, change, write } = await prepare('switch', false);
    queryClient.setQueryData(qk.shortages, [bothAvailable]);
    mockApiError('get', shortagesPath, 429, 'Busy');
    const failed = captureRequest('get', shortagesPath);
    await change();
    render(<ShortagesPage />, { queryClient });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(failed.count()).toBe(1);
    mockShortages([vodka]);
    const retried = captureRequest('get', shortagesPath);
    await user.click(retry);
    await screen.findByRole('article', { name: 'Vodka' });
    expectRecipes(false);
    expect(retried.count()).toBe(1);
    expect(write.count()).toBe(1);
  });
});

describe('ShortagesPage', () => {
  it('shows a card per short category, with its localized name and type badge', async () => {
    mockShortages();
    render(<ShortagesPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Shortages' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Vodka' })).toBeInTheDocument();
    // English name of the category and of its type, with the badge color of the type
    expect(screen.getByRole('heading', { name: 'Dry gin' })).toBeInTheDocument();
    expect(within(getCard('Dry gin')).getByText('Liqueur')).toHaveClass('bg-purple-500/20');
    expect(within(getCard('Vodka')).getByText('SPIRIT')).toHaveClass('bg-blue-500/20');
  });

  describe('type badge of a category whose type name HTML would hide', () => {
    // Data older than v1.9.0 can hold ' SPIRIT ' next to 'SPIRIT', and a type with an empty name.
    const shortageOfType = (
      name: string,
      type: string,
      nameTranslations?: Record<string, string>,
    ) =>
      buildShortage({
        category: {
          name,
          type,
          categoryType: buildCategoryType({
            name: type,
            nameTranslations: nameTranslations ?? null,
            color: 'gray',
          }),
        },
      });

    it('tells the stored names apart, and labels the empty name', async () => {
      mockShortages([
        shortageOfType('Rum', ' SPIRIT '),
        shortageOfType('Gin', 'SPIRIT'),
        shortageOfType('Water', ''),
      ]);
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      expect(within(getCard('Rum')).getByText('␣SPIRIT␣ (with spaces)')).toBeInTheDocument();
      expect(within(getCard('Gin')).getByText('SPIRIT')).toBeInTheDocument();
      expect(within(getCard('Water')).getByText('(no name)')).toBeInTheDocument();
    });

    it('adds the stored name to a translation that would hide it', async () => {
      const nameTranslations = { en: 'Spirits' };
      mockShortages([
        shortageOfType('Rum', ' SPIRIT ', nameTranslations),
        shortageOfType('Gin', 'SPIRIT', nameTranslations),
      ]);
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      expect(
        within(getCard('Rum')).getByText('Spirits – ␣SPIRIT␣ (with spaces)'),
      ).toBeInTheDocument();
      expect(within(getCard('Gin')).getByText('Spirits')).toBeInTheDocument();
    });
  });

  /** The figure that follows a label in a card. */
  const figureOf = (card: HTMLElement, label: string) =>
    within(card).getByText(label).nextElementSibling?.textContent;

  it('shows the stock and the requirement in bottles, then the settings of the category', async () => {
    mockShortages([vodka, { ...rum, totalPercent: 115 }]);
    render(<ShortagesPage />);

    await screen.findByRole('heading', { name: 'Vodka' });
    const card = getCard('Vodka');
    // The bar is unlabelled by itself: the card says what it compares
    expect(within(card).getByText('Stock left compared with the alert threshold')).toBeVisible();
    expect(figureOf(card, 'Stock left')).toBe('1 bottle');
    expect(figureOf(card, 'Alert threshold')).toBe('2.3 bottles');
    expect(figureOf(card, 'Bottles not empty')).toBe('1');
    expect(figureOf(card, 'Desired stock')).toBe('3');
    expect(figureOf(card, 'Threshold of the last bottle')).toBe('30%');
    // 115% is a bottle and 15% of the next one, not a percentage of anything
    expect(figureOf(getCard('Rum'), 'Stock left')).toBe('1.15 bottles');
  });

  /** The sentence of a card that tells what is missing. */
  const summaryOf = (name: string) =>
    within(getCard(name)).getByText(/^(You are missing|Il vous manque)/).textContent;

  describe('summary in words', () => {
    it('counts what is missing to reach the desired stock, not the alert threshold', async () => {
      mockShortages();
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Vodka' });
      expect(summaryOf('Vodka')).toBe(
        'You are missing the equivalent of 2 bottles to reach the desired stock of 3.',
      );
      expect(
        within(getCard('Vodka')).getByText(
          'Alert when the stock falls below 2.3 bottles: 2 full bottles and a last one at 30%.',
        ),
      ).toBeInTheDocument();
      expect(summaryOf('Dry gin')).toBe(
        'You are missing the equivalent of 0.8 bottles to reach the desired stock of 1.',
      );
      expect(
        within(getCard('Dry gin')).getByText(
          'Alert when the stock falls below 0.3 bottles: a single bottle at 30%.',
        ),
      ).toBeInTheDocument();
    });

    it.each([
      // desired, threshold, stock, required, missing, alert
      [3, 0, 100, 200, '2 bottles', '2 bottles'],
      [2, 100, 150, 200, '0.5 bottles', '2 bottles'],
      [2, 30, 100, 130, '1 bottle', '1.3 bottles'],
      // Rounded up to a tenth, never down to nothing
      [1, 100, 99, 100, '0.1 bottles', '1 bottle'],
      [3, 30, 115, 230, '1.9 bottles', '2.3 bottles'],
    ])(
      'with a desired stock of %i, a threshold of %i%% and %i%% left',
      async (desiredStock, minimumPercent, totalPercent, requiredPercent, missing, alert) => {
        mockShortages([
          {
            ...rum,
            category: { ...rum.category, desiredStock, minimumPercent },
            totalPercent,
            requiredPercent,
          },
        ]);
        render(<ShortagesPage />);

        await screen.findByRole('heading', { name: 'Rum' });
        expect(summaryOf('Rum')).toBe(
          `You are missing the equivalent of ${missing} to reach the desired stock of ${desiredStock}.`,
        );
        expect(figureOf(getCard('Rum'), 'Alert threshold')).toBe(alert);
      },
    );

    it('counts levels as bottle equivalents, whatever the capacities', async () => {
      mockShortages([
        {
          ...rum,
          totalPercent: 70,
          bottles: [
            buildShortageBottle({ id: 41, capacityMl: 1000, remainingPercent: 50 }),
            buildShortageBottle({ id: 42, capacityMl: 200, remainingPercent: 20 }),
          ],
        },
      ]);
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      // 2 - 0.5 - 0.2, not a sum of millilitres
      expect(summaryOf('Rum')).toBe(
        'You are missing the equivalent of 1.3 bottles to reach the desired stock of 2.',
      );
    });
  });

  describe('bottles of each category', () => {
    afterEach(() => {
      window.history.replaceState({}, '', '/');
    });

    it('lists them in the order received, each with its level, size and state', async () => {
      mockShortages();
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Dry gin' });
      const card = getCard('Dry gin');
      expect(
        within(card).getByRole('heading', { name: 'Bottles of this category (2)' }),
      ).toBeInTheDocument();
      const [empty, low] = bottleItems(card);
      expect(within(empty!).getByRole('link', { name: 'Tanqueray' })).toBeInTheDocument();
      expect(within(empty!).getByText('Empty')).toBeInTheDocument();
      expect(within(empty!).getByText('0%')).toBeInTheDocument();
      expect(within(empty!).getByText('700 ml · Sealed')).toBeInTheDocument();

      expect(within(low!).getByRole('link', { name: 'Hendricks' })).toBeInTheDocument();
      expect(within(low!).queryByText('Empty')).not.toBeInTheDocument();
      expect(within(low!).getByText('20%')).toBeInTheDocument();
      expect(within(low!).getByText('500 ml · Opened · Top shelf')).toBeInTheDocument();
      const bar = low!.querySelector<HTMLElement>('[style]');
      expect(bar).toHaveStyle({ width: '20%' });
    });

    it('links each bottle to its form on the bottles page', async () => {
      const user = userEvent.setup();
      mockShortages();
      render(<ShortagesPage />);

      const link = await screen.findByRole('link', { name: 'Hendricks' });
      expect(link).toHaveAttribute('href', '/admin/bottles?edit=22');
      expect(screen.getByRole('link', { name: 'Absolut' })).toHaveAttribute(
        'href',
        '/admin/bottles?edit=11',
      );

      await user.click(link);
      expect(`${window.location.pathname}${window.location.search}`).toBe('/admin/bottles?edit=22');
    });

    it('says when a category has no bottle, and offers to add one in it', async () => {
      const user = userEvent.setup();
      mockShortages([rum]);
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      const card = getCard('Rum');
      expect(within(card).getByText('No bottles in this category.')).toBeInTheDocument();
      expect(bottleItems(card)).toHaveLength(0);
      const add = within(card).getByRole('link', { name: 'Add a bottle' });
      expect(add).toHaveAttribute('href', '/admin/bottles?newInCategory=3');

      await user.click(add);
      expect(`${window.location.pathname}${window.location.search}`).toBe(
        '/admin/bottles?newInCategory=3',
      );
    });

    it('offers to add a bottle in a category that has some too', async () => {
      mockShortages();
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Vodka' });
      expect(within(getCard('Vodka')).getByRole('link', { name: 'Add a bottle' })).toHaveAttribute(
        'href',
        '/admin/bottles?newInCategory=1',
      );
      expect(within(getCard('Vodka')).queryByText('No bottles in this category.')).toBeNull();
    });

    it('links to the bottles of the category, filtered on it', async () => {
      const user = userEvent.setup();
      mockShortages([rum]);
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      const link = within(getCard('Rum')).getByRole('link', {
        name: 'See the bottles of this category',
      });
      expect(link).toHaveAttribute('href', '/admin/bottles?categoryId=3');

      await user.click(link);
      expect(`${window.location.pathname}${window.location.search}`).toBe(
        '/admin/bottles?categoryId=3',
      );
    });

    it('has no accessibility violation', async () => {
      mockShortages([vodka, gin, rum]);
      const { container } = render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      expect(await axe(container)).toHaveNoViolations();
    });
  });

  // Both section titles only give a total, so cards with the same totals repeat them.
  describe.each([
    ['en', 'Dry gin', 'Shopping list', 'Shopping list (bottles)'],
    ['fr', 'Gin sec', 'Liste des courses', 'Liste des courses (bouteilles)'],
  ])('landmarks of cards with the same totals, in %s', (language, ginName, openList, listTitle) => {
    // One bottle and two cocktails, as Vodka.
    const otherRum = buildShortage({
      category: rum.category,
      totalPercent: 100,
      requiredPercent: 130,
      bottles: [buildShortageBottle({ id: 31, name: 'Havana Club', remainingPercent: 100 })],
      cocktails: [
        { id: 33, name: 'Mojito', isAvailable: false },
        { id: 34, name: 'Daiquiri', isAvailable: true },
      ],
    });
    // Category names are unique, their translations are not: two cards can show the same title.
    const otherGin = buildShortage({
      ...gin,
      category: { ...gin.category, id: 4, name: 'Genever' },
      bottles: [
        buildShortageBottle({ id: 41, name: 'Bols', remainingPercent: 0 }),
        buildShortageBottle({ id: 42, name: 'Rutte', remainingPercent: 20 }),
      ],
    });

    it.each([
      ['closed', false],
      ['open', true],
    ])('are unique with the shopping list %s', async (_state, isOpen) => {
      await i18n.changeLanguage(language);
      const user = userEvent.setup();
      mockShortages([vodka, otherRum, gin, otherGin]);
      const { container } = render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      expect(screen.getAllByRole('heading', { name: ginName })).toHaveLength(2);
      const toggle = screen.getByRole('button', { name: openList });
      if (isOpen) await user.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', String(isOpen));
      expect(screen.queryAllByRole('region', { name: listTitle })).toHaveLength(isOpen ? 1 : 0);
      const cards = screen.getAllByRole('article');
      expect(cards).toHaveLength(4);
      // Soft, so that axe still runs and reports the duplicated names when this fails.
      for (const card of cards) expect.soft(within(card).queryAllByRole('region')).toEqual([]);

      const results = await axe(container);
      // Of moderate impact, so toHaveNoViolations would let it through.
      expect(results.violations.filter(({ id }) => id === 'landmark-unique')).toEqual([]);
      expect(results).toHaveNoViolations();
    });
  });

  it('keeps the section titles and tabs through the links of a card in order', async () => {
    const user = userEvent.setup();
    mockShortages([vodka]);
    render(<ShortagesPage />);

    await screen.findByRole('heading', { name: 'Vodka' });
    const card = getCard('Vodka');
    expect(
      within(card)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['Bottles of this category (1)', 'Cocktails that use it (2)']);
    const links = within(card).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual([
      'Absolut',
      '+Add a bottle',
      'See the bottles of this category',
      'Moscow Mule',
      'Cosmopolitan',
    ]);
    links[0]!.focus();
    for (const link of links.slice(1)) {
      await user.tab();
      expect(link).toHaveFocus();
    }
  });

  describe('cocktails that use each category', () => {
    it('names them with a link to each one, and says which ones are unavailable', async () => {
      mockShortages();
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Vodka' });
      const card = getCard('Vodka');
      const section = getSection(card, 'Cocktails that use it (2)');
      const [mule, cosmopolitan] = within(section).getAllByRole('listitem');
      expect(within(mule!).getByRole('link', { name: 'Moscow Mule' })).toHaveAttribute(
        'href',
        '/admin/cocktails/31',
      );
      expect(within(mule!).getByText('Unavailable')).toBeInTheDocument();
      expect(within(cosmopolitan!).getByRole('link', { name: 'Cosmopolitan' })).toHaveAttribute(
        'href',
        '/admin/cocktails/32',
      );
      expect(within(cosmopolitan!).queryByText('Unavailable')).toBeNull();
    });

    it('says when no cocktail uses the category', async () => {
      mockShortages([rum]);
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      const card = getCard('Rum');
      expect(getSection(card, 'Cocktails that use it (0)')).toHaveTextContent(
        'No cocktail uses this category.',
      );
    });
  });

  describe('in French', () => {
    beforeEach(async () => {
      await i18n.changeLanguage('fr');
    });

    it.each([
      // threshold, desired, stock, required, missing, alert
      [0, 3, 100, 200, '2 bouteilles', '2 bouteilles'],
      [100, 2, 150, 200, '0,5 bouteille', '2 bouteilles'],
      // The plural of the example of the task: a desired stock of 3 with 1 bottle left
      [30, 3, 100, 230, '2 bouteilles', '2,3 bouteilles'],
    ])(
      'words a threshold of %i%% with a desired stock of %i',
      async (minimumPercent, desiredStock, totalPercent, requiredPercent, missing, alert) => {
        mockShortages([
          {
            ...rum,
            category: { ...rum.category, desiredStock, minimumPercent },
            totalPercent,
            requiredPercent,
          },
        ]);
        render(<ShortagesPage />);

        await screen.findByRole('heading', { name: 'Rum' });
        expect(summaryOf('Rum')).toBe(
          `Il vous manque l'équivalent de ${missing} pour atteindre le stock souhaité de ${desiredStock}.`,
        );
        expect(figureOf(getCard('Rum'), "Seuil d'alerte")).toBe(alert);
      },
    );

    it('writes the summary, the bottles and the empty category in French', async () => {
      mockShortages([gin, { ...rum, totalPercent: 90 }]);
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Gin sec' });
      const ginCard = getCard('Gin sec');
      expect(
        within(ginCard).getByText(
          "Il vous manque l'équivalent de 0,8 bouteille pour atteindre le stock souhaité de 1.",
        ),
      ).toBeInTheDocument();
      expect(
        within(ginCard).getByText(
          'Alerte quand le stock passe sous 0,3 bouteille : une seule bouteille à 30 %.',
        ),
      ).toBeInTheDocument();
      expect(within(ginCard).getByText('Vide')).toBeInTheDocument();
      expect(within(ginCard).getByText('500 ml · Ouverte · Top shelf')).toBeInTheDocument();

      const rumCard = getCard('Rum');
      expect(
        within(rumCard).getByText(
          "Il vous manque l'équivalent de 1,1 bouteille pour atteindre le stock souhaité de 2.",
        ),
      ).toBeInTheDocument();
      expect(
        within(rumCard).getByText(
          'Alerte quand le stock passe sous 1,3 bouteille : 1 bouteille pleine et une dernière à 30 %.',
        ),
      ).toBeInTheDocument();
      expect(
        within(rumCard).getByText('Aucune bouteille dans cette catégorie.'),
      ).toBeInTheDocument();
      expect(
        within(rumCard).getByRole('link', { name: 'Ajouter une bouteille' }),
      ).toBeInTheDocument();
      expect(
        within(rumCard).getByText("Stock restant par rapport au seuil d'alerte"),
      ).toBeInTheDocument();
      expect(figureOf(rumCard, 'Stock restant')).toBe('0,9 bouteille');
      expect(figureOf(rumCard, "Seuil d'alerte")).toBe('1,3 bouteille');
      expect(figureOf(getCard('Gin sec'), 'Seuil de la dernière bouteille')).toBe('30%');
      expect(
        within(rumCard).getByRole('link', { name: 'Voir les bouteilles de cette catégorie' }),
      ).toBeInTheDocument();
      expect(
        within(rumCard).getByText("Aucun cocktail n'utilise cette catégorie."),
      ).toBeInTheDocument();
    });
  });

  it('shows a message when nothing is short', async () => {
    mockShortages([]);
    render(<ShortagesPage />);
    expect(await screen.findByText('All stock levels are sufficient!')).toBeInTheDocument();
  });

  it('shows a loading message instead of "no shortages" while loading', () => {
    mockApiPending('get', '/api/shortages');
    render(<ShortagesPage />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByText('All stock levels are sufficient!')).not.toBeInTheDocument();
  });

  it('shows an error with a retry button when loading fails', async () => {
    const user = userEvent.setup();
    mockApiError('get', '/api/shortages', 500, 'Database unavailable');
    render(<ShortagesPage />);

    expect(await screen.findByText('An error occurred')).toBeInTheDocument();
    expect(screen.queryByText('All stock levels are sufficient!')).not.toBeInTheDocument();

    mockShortages();
    const retried = captureRequest('get', '/api/shortages');
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { name: 'Vodka' })).toBeInTheDocument();
    expect(retried.count()).toBe(1);
    expect(screen.queryByText('An error occurred')).not.toBeInTheDocument();
  });

  it('renders a full bar instead of NaN when the required percent is 0', async () => {
    mockShortages([{ ...vodka, totalPercent: 0, requiredPercent: 0 }]);
    render(<ShortagesPage />);
    await screen.findByRole('heading', { name: 'Vodka' });

    const bar = getCard('Vodka').querySelector('.bg-danger');
    expect(bar).toHaveStyle({ width: '100%' });
  });
});
