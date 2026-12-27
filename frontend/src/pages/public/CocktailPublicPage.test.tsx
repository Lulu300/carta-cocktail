import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest';
import userEvent from '@testing-library/user-event';
import { act, createTestQueryClient, render, screen, waitFor, within } from '../../test/test-utils';
import { readBraceBlock, readIndexStylesheet } from '../../test/cssBlock';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { axe } from '../../test/axe';
import { mockDownload } from '../../test/download';
import { server } from '../../test/msw/server';
import i18n from '../../i18n';
import {
  buildBottle,
  buildCategory,
  buildPublicCocktail,
  buildCocktailIngredient,
  buildIngredient,
  buildMenuSection,
  buildPublicMenu,
  buildPublicMenuCocktail,
  buildSiteSettings,
  buildUnit,
} from '../../test/factories';
import {
  captureRequest,
  holdApiResponse,
  mockApiError,
  mockApiPending,
  mockApiResponse,
  mockNetworkError,
} from '../../test/msw/utils';
import { SiteSettingsProvider } from '../../contexts/SiteSettingsContext';
import { qk } from '../../queries/keys';
import type { CocktailExportFormat } from '../../types';
import Toaster from '../../components/ui/Toaster';
import CocktailPublicPage from './CocktailPublicPage';

const mockNavigate = vi.fn();
const mockUseAuth = vi.fn();
const mockParams = { id: '42', slug: 'summer-menu' };

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useParams: () => ({ ...mockParams }),
    useNavigate: () => mockNavigate,
  };
});

const vermouth = buildCategory({ id: 10, name: 'Vermouth', minimumPercent: 0 });

const negroni = buildPublicCocktail({
  id: 42,
  name: 'Negroni',
  description: 'Bitter and bright',
  notes: 'Use the large mixing glass.',
  imagePath: 'cocktails/negroni.jpg',
  tags: 'classic,bitter',
  ingredients: [
    buildCocktailIngredient({
      id: 1,
      cocktailId: 42,
      quantity: 30,
      unitId: 2,
      unit: buildUnit({ id: 2, name: 'Millilitre', abbreviation: 'ml', conversionFactorToMl: 1 }),
      sourceType: 'CATEGORY',
      ingredient: null,
      categoryId: 10,
      category: vermouth,
      position: 0,
      preferredBottles: [
        {
          id: 8,
          cocktailIngredientId: 1,
          bottleId: 100,
          bottle: buildBottle({
            id: 100,
            name: 'Cocchi Vermouth di Torino',
            category: vermouth,
            capacityMl: 750,
          }),
        },
      ],
    }),
  ],
  instructions: [{ id: 1, stepNumber: 1, text: 'Stir with ice.' }],
});

/** index.css without its comments. */
const stylesheet = readIndexStylesheet().replaceAll(/\/\*[\s\S]*?\*\//g, '');

/** The recipe's print block follows the menu toolbar's own print rules. */
function printRules(): string {
  const marker = '@media print';
  return readBraceBlock(stylesheet.slice(stylesheet.lastIndexOf(marker)), marker);
}

/** What index.css says of the names of quantity-list on a screen from 20rem. */
function nameRule(): string[] {
  const list = stylesheet.slice(stylesheet.indexOf('@utility quantity-list'));
  const wide = list.slice(list.indexOf('@media screen and (min-width: 20rem)'));
  const rule = /& > dd \{([^}]*)\}/.exec(wide)?.[1] ?? '';
  return rule
    .split(';')
    .map((line) => line.trim())
    .filter(Boolean);
}

describe('CocktailPublicPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApiResponse('get', '/api/public/cocktails/:id', negroni);
  });

  it('loads the cocktail of the URL and shows the recipe with its quantities', async () => {
    mockUseAuth.mockReturnValue({ user: null });
    const request = captureRequest('get', '/api/public/cocktails/:id');

    render(<CocktailPublicPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Negroni' })).toBeInTheDocument();
    expect((await request.url).pathname).toBe('/api/public/cocktails/42');
    expect(screen.getByText('Vermouth')).toBeInTheDocument();
    expect(screen.getByText('Stir with ice.')).toBeInTheDocument();
    // The unit converter turns the quantity into a button once the units are loaded
    expect(await screen.findByRole('button', { name: '30 ml' })).toBeInTheDocument();
  });

  describe('Comptoir style', () => {
    beforeEach(() => mockUseAuth.mockReturnValue({ user: null }));

    it('writes the description in the real italic of the title font, the tags as plain text', async () => {
      render(<CocktailPublicPage />);

      expect(await screen.findByRole('heading', { level: 1, name: 'Negroni' })).toHaveClass(
        'font-serif',
        'text-display',
      );
      expect(screen.getByText('Bitter and bright')).toHaveClass('font-serif', 'italic');
      expect(screen.getByText('classic · bitter')).toHaveClass('text-fg-muted');
    });

    it('aligns the quantities in a column of tabular figures, next to the names', async () => {
      render(<CocktailPublicPage />);

      const quantity = await screen.findByRole('button', { name: '30 ml' });
      const term = quantity.closest('dt');
      expect(term).toHaveClass('font-semibold', 'tabular-nums');
      expect(term?.parentElement).toHaveClass('quantity-list');
      expect(term?.nextElementSibling).toHaveTextContent('Vermouth');
      // The quantity stays in the text color: only the chevron says it converts
      expect(quantity.className).not.toMatch(/accent/);
    });

    // quantity-list (index.css) keeps the arrow after the last word with "dt > div > button"
    it('lets the list style the arrow of a quantity, not the units it opens', async () => {
      render(<CocktailPublicPage />);
      const quantity = await screen.findByRole('button', { name: '30 ml' });

      await userEvent.click(quantity);

      const list = quantity.closest('.quantity-list')!;
      expect(within(list as HTMLElement).getAllByRole('button').length).toBeGreaterThan(1);
      expect([...list.querySelectorAll(':scope > dt > div > button')]).toEqual([quantity]);
      expect([...quantity.children].map(({ tagName }) => tagName)).toEqual(['SPAN', 'svg']);
    });

    // jsdom has no layout, and the layout tests of the E2E suite only run in Chromium, which sizes
    // the column alike with "width: min-content". WebKit does not: it counts the whole name.
    it('sizes the column of the names by their longest word in every browser', () => {
      expect(nameRule()).toEqual(['min-width: 100%', 'max-width: min-content']);
    });

    it('numbers the steps in brass figures of the title font, without a pill', async () => {
      render(<CocktailPublicPage />);

      const step = (await screen.findByText('Stir with ice.')).closest('li');
      const number = within(step!).getByText('1');
      expect(number).toHaveClass('font-serif', 'text-accent', 'lining-nums');
      expect(number.className).not.toMatch(/rounded|bg-/);
    });

    it('names the menu and the section of the cocktail when the menu is in the cache, without a request', async () => {
      const queryClient = createTestQueryClient();
      // No handler for the menu route: a request for it would fail the test
      queryClient.setQueryData(
        qk.publicMenu('summer-menu', 'guest'),
        buildPublicMenu({
          name: 'Winter menu',
          slug: 'summer-menu',
          sections: [buildMenuSection({ id: 10, name: 'The classics' })],
          cocktails: [buildPublicMenuCocktail({ id: 1, cocktailId: 42, menuSectionId: 10 })],
        }),
      );

      render(<CocktailPublicPage />, { queryClient });

      await screen.findByRole('heading', { level: 1, name: 'Negroni' });
      expect(screen.getByText('The classics')).toHaveClass('eyebrow');
      const back = screen.getByRole('link', { name: 'Back to menu, Winter menu' });
      expect(back).toHaveTextContent('Winter menu');
    });

    it('keeps the generic back link and no eyebrow on a direct visit', async () => {
      render(<CocktailPublicPage />);

      await screen.findByRole('heading', { level: 1, name: 'Negroni' });
      expect(screen.getByRole('link', { name: 'Back to menu' })).toBeInTheDocument();
      // The title opens the recipe: no section above it
      expect(
        screen.getByRole('heading', { level: 1, name: 'Negroni' }).previousElementSibling,
      ).toBeNull();
    });

    it('titles the recipe blocks with small capitals followed by a brass rule', async () => {
      render(<CocktailPublicPage />);

      expect(await screen.findByRole('heading', { level: 2, name: 'Ingredients' })).toHaveClass(
        'eyebrow',
        'rule-after',
      );
      expect(screen.getByRole('heading', { level: 2, name: 'Preparation' })).toHaveClass(
        'eyebrow',
        'rule-after',
      );
    });
  });

  it('fetches the photo first, in the copy that fills the recipe card', async () => {
    mockUseAuth.mockReturnValue({ user: null });

    render(<CocktailPublicPage />);

    const photo = await screen.findByRole('img', { name: 'Negroni' });
    expect(photo).toHaveAttribute('src', '/uploads/cocktails/negroni.jpg');
    expect(photo).toHaveAttribute('srcset', expect.stringContaining('negroni-480.webp 480w'));
    expect(photo).toHaveAttribute(
      'sizes',
      '(min-width: 72rem) 26rem, (min-width: 64rem) 36vw, 92vw',
    );
    expect(photo).toHaveAttribute('fetchpriority', 'high');
    expect(photo).not.toHaveAttribute('loading');
  });

  describe('layout', () => {
    it('puts the photo on the left of the recipe from lg, in a 4:5 frame that stays in view', async () => {
      mockUseAuth.mockReturnValue({ user: null });
      const { container } = render(<CocktailPublicPage />);

      const photo = await screen.findByRole('img', { name: 'Negroni' });
      const card = container.querySelector('#recipe-card');
      expect(card).toHaveClass('lg:grid', 'lg:grid-cols-[5fr_7fr]');
      expect(photo.parentElement).toHaveClass(
        'aspect-[4/3]',
        'lg:aspect-[4/5]',
        'lg:sticky',
        'photo-frame',
      );
      expect(card?.parentElement).toHaveClass('recipe-page', '[--recipe-width:72rem]');
    });

    it('keeps a recipe without a photo in one column of readable width', async () => {
      mockApiResponse('get', '/api/public/cocktails/:id', { ...negroni, imagePath: null });
      mockUseAuth.mockReturnValue({ user: null });
      const { container } = render(<CocktailPublicPage />);

      await screen.findByRole('heading', { level: 1, name: 'Negroni' });
      const card = container.querySelector('#recipe-card');
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
      expect(card).not.toHaveClass('lg:grid');
      expect(card?.parentElement).toHaveClass('recipe-page', '[--recipe-width:42rem]');
    });
  });

  it('keeps the recipe and tab title offline and replaces both after a 404', async () => {
    const queryClient = createTestQueryClient();
    mockUseAuth.mockReturnValue({ user: null });
    mockApiResponse('get', '/api/public/settings', buildSiteSettings({ siteName: 'Chez Lulu' }));

    render(
      <SiteSettingsProvider>
        <CocktailPublicPage />
      </SiteSettingsProvider>,
      { queryClient },
    );

    await waitFor(() => expect(document.title).toBe('Negroni · Chez Lulu'));

    mockNetworkError('get', '/api/public/cocktails/:id');
    await act(() => queryClient.refetchQueries());
    expect(screen.getByText('Stir with ice.')).toBeInTheDocument();
    expect(document.title).toBe('Negroni · Chez Lulu');

    mockApiError('get', '/api/public/cocktails/:id', 404, 'Not found');
    await act(() => queryClient.refetchQueries());
    expect(await screen.findByRole('alert')).toHaveTextContent('Cocktail not found');
    expect(screen.queryByText('Stir with ice.')).not.toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Cocktail not found · Chez Lulu'));

    mockNetworkError('get', '/api/public/cocktails/:id');
    await act(() => queryClient.refetchQueries());
    expect(screen.queryByText('Stir with ice.')).not.toBeInTheDocument();
    expect(document.title).toBe('Cocktail not found · Chez Lulu');

    mockApiResponse('get', '/api/public/cocktails/:id', { ...negroni, name: 'Revised Negroni' });
    await act(() => queryClient.refetchQueries());
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Revised Negroni' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Revised Negroni · Chez Lulu'));
  });

  it('shows notes and preferred bottles for logged-in admins', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' } });

    render(<CocktailPublicPage />);

    await waitFor(() => {
      expect(screen.getByText('Negroni')).toBeInTheDocument();
    });

    expect(screen.getByText('Notes')).toBeInTheDocument();
    expect(screen.getByText('Use the large mixing glass.')).toBeInTheDocument();
    expect(screen.getByText('Preferred Bottles')).toBeInTheDocument();
    expect(screen.getByText('Cocchi Vermouth di Torino')).toBeInTheDocument();
  });

  it('keeps admin-only notes hidden for public visitors', async () => {
    mockUseAuth.mockReturnValue({ user: null });

    render(<CocktailPublicPage />);

    await waitFor(() => {
      expect(screen.getByText('Negroni')).toBeInTheDocument();
    });

    expect(screen.queryByText('Use the large mixing glass.')).not.toBeInTheDocument();
    expect(screen.queryByText('Cocchi Vermouth di Torino')).not.toBeInTheDocument();
  });

  // jsdom applies no print stylesheet: these are the elements its selectors must reach
  it('gives the print rules one element each, in the recipe card only', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' } });
    renderWithFeedback(<CocktailPublicPage />);
    const card = (await screen.findByText('Bitter and bright')).closest('#recipe-card')!;
    const reached = (selector: string) => [...card.querySelectorAll(selector)];

    // The only text that keeps its size when the others grow
    expect(reached('.italic')).toEqual([screen.getByText('Bitter and bright')]);
    expect(reached('ol > li > span:first-child')).toEqual([
      screen.getByText('1', { selector: 'li > span' }),
    ]);
    const notes = screen.getByText('Use the large mixing glass.');
    expect(reached('.leading-6')).toEqual([notes]);
    expect(reached('article > .bg-surface')).toEqual([notes.parentElement]);
    // The only title beside the quantities: its longest word sets the width of the names
    expect(reached('dd .eyebrow')).toEqual([screen.getByText('Preferred Bottles')]);
    const titleRow = screen.getByRole('heading', { name: 'Ingredients' }).parentElement;
    expect(reached('section > div')).toEqual([titleRow]);
    expect(titleRow).toContainElement(screen.getByRole('spinbutton'));
    expect(card.parentElement).toHaveClass('recipe-page');
  });

  it('prints the admin notes on white when the browser includes backgrounds', () => {
    expect(printRules()).toMatch(
      /#recipe-card article > \.bg-surface \{[^}]*background-color: white;/,
    );
  });

  it.each([
    { count: 9, aligned: 0 },
    { count: 10, aligned: 10 },
    { count: 12, aligned: 12 },
  ])('gives $aligned of $count printed steps a column for two figures', async (steps) => {
    const { count, aligned } = steps;
    const instructions = Array.from({ length: count }, (_, index) => ({
      id: index + 1,
      stepNumber: index + 1,
      text: `Step ${index + 1}`,
    }));
    mockUseAuth.mockReturnValue({ user: null });
    mockApiResponse('get', '/api/public/cocktails/:id', { ...negroni, instructions });
    const { container } = render(<CocktailPublicPage />);
    await screen.findByText('Step 1');
    const selector = /#recipe-card ol > li:nth-last-child\([^{]*(?= \{)/.exec(printRules())![0];

    expect(container.querySelectorAll('#recipe-card ol > li')).toHaveLength(count);
    expect(container.querySelectorAll(selector)).toHaveLength(aligned);
  });

  // Without the font of the site, a clipped line cut the figures that go under it
  it('prints the figures of the steps whole, whatever the font that draws them', () => {
    const rules = [...printRules().matchAll(/^ {2}(#recipe-card ol[^{}]*) \{([^{}]*)\}/gm)].map(
      ([, selector = '', body = '']) => ({ selector, body }),
    );
    const bodyOf = (selector: string) =>
      rules
        .filter((rule) => rule.selector === selector)
        .map((rule) => rule.body)
        .join('');

    expect(rules.map((rule) => rule.body).join('')).not.toMatch(/overflow|clip/);
    // What the letters take past their line adds no empty page
    expect(bodyOf('#recipe-card ol > li')).toContain('contain: layout;');
    expect(bodyOf('#recipe-card ol > li > span:first-child')).toContain(
      "font-family: 'Cormorant Garamond Variable', 'Times New Roman', serif;",
    );
  });

  // The shopping list and the menu print too. Firefox 104, still supported, ignores :has().
  it('keeps the print rules of the recipe off the other pages', () => {
    const paper = printRules();

    const selectors = [...paper.matchAll(/^ {2}([^\s{}][^{}]*) \{/gm)].map(
      ([, selector = '']) => selector,
    );
    const shared = selectors.filter((selector) =>
      selector.split(/,\s*/).some((one) => !/^(#recipe-card|\.recipe-page)\b/.test(one)),
    );
    expect(shared).toEqual(['@page', 'body', 'header,\n  nav']);
    expect(paper).not.toContain(':has(');
  });

  describe('back to the menu', () => {
    beforeEach(() => {
      mockUseAuth.mockReturnValue({ user: null });
    });

    // BrowserRouter reads the location state from history.state.usr.
    function openFrom(state: unknown) {
      window.history.replaceState(
        { usr: state, key: 'cocktail', idx: 1 },
        '',
        '/menu/summer-menu/cocktail/42',
      );
    }

    it('is a real link to the menu, so it can open in a new tab', async () => {
      openFrom(null);
      render(<CocktailPublicPage />);

      const back = await screen.findByRole('link', { name: /Back to menu/ });

      expect(back).toHaveAttribute('href', '/menu/summer-menu');
    });

    it('goes back in history when the guest came from the menu', async () => {
      const user = userEvent.setup();
      openFrom({ fromMenu: true });
      render(<CocktailPublicPage />);

      await user.click(await screen.findByRole('link', { name: /Back to menu/ }));

      expect(mockNavigate).toHaveBeenCalledWith(-1);
    });

    it('follows the link when the page was opened directly', async () => {
      const user = userEvent.setup();
      openFrom(null);
      render(<CocktailPublicPage />);

      await user.click(await screen.findByRole('link', { name: /Back to menu/ }));

      expect(mockNavigate).not.toHaveBeenCalled();
      expect(window.location.pathname).toBe('/menu/summer-menu');
    });

    it('lets a modified click (new tab) through even when coming from the menu', async () => {
      const user = userEvent.setup();
      openFrom({ fromMenu: true });
      render(<CocktailPublicPage />);
      const back = await screen.findByRole('link', { name: /Back to menu/ });

      await user.keyboard('{Control>}');
      await user.click(back);
      await user.keyboard('{/Control}');

      expect(mockNavigate).not.toHaveBeenCalled();
    });
  });

  describe('loading and errors', () => {
    beforeEach(() => {
      mockUseAuth.mockReturnValue({ user: null });
    });

    it('shows a skeleton while the recipe loads', () => {
      mockApiPending('get', '/api/public/cocktails/:id');
      render(<CocktailPublicPage />);

      expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
    });

    it('tells an unknown cocktail apart and links back to the menu', async () => {
      mockApiError('get', '/api/public/cocktails/:id', 404, 'Not found');
      render(<CocktailPublicPage />);

      expect(await screen.findByRole('alert')).toHaveTextContent('Cocktail not found');
      expect(screen.getByRole('link', { name: 'Back to menu' })).toHaveAttribute(
        'href',
        '/menu/summer-menu',
      );
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    });

    it('offers a retry when the recipe cannot be loaded', async () => {
      const user = userEvent.setup();
      mockApiError('get', '/api/public/cocktails/:id', 503, 'Unavailable');
      render(<CocktailPublicPage />);

      expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load the cocktail');
      mockApiResponse('get', '/api/public/cocktails/:id', negroni);
      await user.click(screen.getByRole('button', { name: 'Retry' }));

      expect(await screen.findByText('Negroni')).toBeInTheDocument();
    });
  });

  // E-69 (U38): a guest has no use for the JSON file of a recipe
  it('keeps print for every visitor and leaves the export out for a guest', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({ user: null });
    render(<CocktailPublicPage />);

    await user.click(await screen.findByRole('button', { name: /Print/ }));

    expect(print).toHaveBeenCalled();
    expect(screen.queryByTitle('Export')).not.toBeInTheDocument();
  });

  it('offers the export to the signed-in admin, as a secondary action next to print', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' } });
    // ExportCocktailButton mounts its own AdminFeedback layer on public pages.
    render(<CocktailPublicPage />);

    const exportButton = await screen.findByTitle('Export');

    expect(exportButton.parentElement).toContainElement(
      screen.getByRole('button', { name: /Print/ }),
    );
  });

  describe('admin export directly on a public recipe page', () => {
    const missingSources = {
      cocktails: [
        {
          id: 42,
          name: 'Negroni',
          lines: [
            { line: 0, sourceType: 'CATEGORY' as const, quantity: 30, unitAbbreviation: 'ml' },
          ],
        },
      ],
    };

    afterEach(() => {
      clearToasts();
    });

    it.each([
      ['en', 'Export', 'Lines to repair before the export', 'Row 1: category not found (30 ml)'],
      [
        'fr',
        'Exporter',
        'Lignes à réparer avant l’export',
        'Ligne 1 : catégorie introuvable (30 ml)',
      ],
    ])(
      'opens the repair dialog in %s without an outer feedback provider and closes it on session expiry',
      async (language, exportTitle, dialogTitle, lineText) => {
        const user = userEvent.setup();
        await i18n.changeLanguage(language);
        mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' } });
        mockApiResponse(
          'get',
          '/api/public/cocktails/:id/export',
          { error: 'Not possible', details: missingSources },
          409,
        );

        const { rerender } = render(<CocktailPublicPage />);
        await user.click(await screen.findByTitle(exportTitle));

        const dialog = await screen.findByRole('alertdialog', { name: dialogTitle });
        expect(within(dialog).getByText(lineText)).toBeVisible();

        // Session expires while the repair dialog is open: the admin export unmounts cleanly.
        mockUseAuth.mockReturnValue({ user: null });
        rerender(<CocktailPublicPage />);
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      },
    );

    it.each([
      ['en', 'Export', 'Export failed'],
      ['fr', 'Exporter', 'Échec de l’export'],
    ])(
      'shows the error toast in %s directly on a public recipe page with the root Toaster',
      async (language, exportTitle, message) => {
        const user = userEvent.setup();
        await i18n.changeLanguage(language);
        mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' } });
        mockApiError('get', '/api/public/cocktails/:id/export', 500, message);

        render(
          <>
            <CocktailPublicPage />
            <Toaster />
          </>,
        );
        await user.click(await screen.findByTitle(exportTitle));

        expect(await screen.findByRole('alert')).toHaveTextContent(message);
      },
    );
  });

  // E-69 (U34): opened from a shared link or from the menu, the recipe says it cannot be served
  describe('unavailable cocktail', () => {
    beforeEach(() => {
      mockUseAuth.mockReturnValue({ user: null });
    });

    it('says under the title that the cocktail is unavailable for now, and keeps the recipe', async () => {
      mockApiResponse('get', '/api/public/cocktails/:id', { ...negroni, available: false });
      render(<CocktailPublicPage />);

      expect(await screen.findByText('Currently unavailable')).toBeInTheDocument();
      expect(screen.getByText('Stir with ice.')).toBeInTheDocument();
    });

    it('says it in French', async () => {
      await i18n.changeLanguage('fr');
      mockApiResponse('get', '/api/public/cocktails/:id', { ...negroni, available: false });
      render(<CocktailPublicPage />);

      expect(await screen.findByText('Indisponible pour le moment')).toBeInTheDocument();
    });

    it('says nothing for an available cocktail', async () => {
      render(<CocktailPublicPage />);

      await screen.findByRole('heading', { level: 1, name: 'Negroni' });
      expect(screen.queryByText('Currently unavailable')).not.toBeInTheDocument();
    });
  });

  // E-69 (U35): units a guest reads, translated and in the plural
  describe('quantities', () => {
    const leaf = buildUnit({
      id: 20,
      name: 'Feuille',
      nameTranslations: { fr: 'Feuille', en: 'Leaf' },
      pluralName: 'Feuilles',
      pluralNameTranslations: { fr: 'Feuilles', en: 'Leaves' },
      abbreviation: 'feuille',
      conversionFactorToMl: null,
      menuDisplay: 'NAME',
    });
    const zest = buildUnit({
      id: 21,
      name: 'Zeste',
      nameTranslations: { fr: 'Zeste', en: 'Zest' },
      abbreviation: 'zeste',
      conversionFactorToMl: null,
      menuDisplay: 'NAME',
    });
    const piece = buildUnit({
      id: 22,
      name: 'Pièce',
      abbreviation: 'pce',
      conversionFactorToMl: null,
      menuDisplay: 'NONE',
    });

    function line(id: number, quantity: number, unit: typeof leaf, name: string) {
      return buildCocktailIngredient({
        id,
        quantity,
        unit,
        unitId: unit.id,
        ingredient: buildIngredient({ id, name }),
      });
    }

    beforeEach(() => {
      mockUseAuth.mockReturnValue({ user: null });
      mockApiResponse('get', '/api/public/cocktails/:id', {
        ...negroni,
        ingredients: [
          line(1, 8, leaf, 'Mint'),
          line(2, 1, zest, 'Lime'),
          line(3, 0.5, piece, 'Lime'),
        ],
      });
    });

    it('writes the translated name of the unit, in the plural when needed, and nothing for a piece', async () => {
      render(<CocktailPublicPage />);

      expect(await screen.findByText('8 leaves')).toBeInTheDocument();
      expect(screen.getByText('1 zest')).toBeInTheDocument();
      expect(screen.getByText('½')).toBeInTheDocument();
      expect(screen.queryByText(/pce|feuille/)).not.toBeInTheDocument();
    });

    it('writes them in French', async () => {
      await i18n.changeLanguage('fr');
      render(<CocktailPublicPage />);

      expect(await screen.findByText('8 feuilles')).toBeInTheDocument();
      expect(screen.getByText('1 zeste')).toBeInTheDocument();
    });
  });

  // E-77: the lines share one request for the units
  describe('unit conversions', () => {
    const cl = buildUnit({ id: 1, abbreviation: 'cl', conversionFactorToMl: 10 });
    const ml = buildUnit({ id: 2, abbreviation: 'ml', conversionFactorToMl: 1 });
    const leaf = buildUnit({
      id: 3,
      name: 'Leaf',
      pluralName: 'Leaves',
      conversionFactorToMl: null,
      menuDisplay: 'NAME',
    });
    const SIX_QUANTITIES = [1, 2, 3, 4, 5, 6];
    const ORIGINALS = SIX_QUANTITIES.map((quantity) => `${quantity} cl`);

    function recipe(quantities: number[], unit = cl) {
      return buildPublicCocktail({
        id: 42,
        name: 'Negroni',
        ingredients: quantities.map((quantity, index) =>
          buildCocktailIngredient({ id: index + 1, position: index, quantity, unit }),
        ),
      });
    }

    const shownQuantities = () => screen.getAllByRole('term').map((term) => term.textContent);

    beforeEach(() => {
      mockUseAuth.mockReturnValue({ user: null });
      mockApiResponse('get', '/api/public/units', [cl, ml, leaf]);
      mockApiResponse('get', '/api/public/cocktails/:id', recipe(SIX_QUANTITIES));
    });

    it('requests the units once for six lines, and not again on the next visit', async () => {
      const requests = captureRequest('get', '/api/public/units');
      const queryClient = createTestQueryClient();
      const first = render(<CocktailPublicPage />, { queryClient });
      for (const name of ORIGINALS) {
        expect(await screen.findByRole('button', { name })).toBeInTheDocument();
      }
      expect(requests.count()).toBe(1);
      first.unmount();

      render(<CocktailPublicPage />, { queryClient });

      // Convertible at once, from the cache
      for (const name of ORIGINALS) {
        expect(screen.getByRole('button', { name })).toBeInTheDocument();
      }
      expect(queryClient.isFetching()).toBe(0);
      expect(requests.count()).toBe(1);
    });

    it('never requests the units for a recipe without a convertible line', async () => {
      mockApiResponse('get', '/api/public/cocktails/:id', recipe([2, 3], leaf));
      const requests = captureRequest('get', '/api/public/units');
      const queryClient = createTestQueryClient();
      render(<CocktailPublicPage />, { queryClient });

      expect(await screen.findByText('2 leaves')).toBeInTheDocument();
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      expect(requests.count()).toBe(0);
    });

    it('keeps the original quantities readable while the units load and after an error', async () => {
      const failUnits = holdApiResponse('get', '/api/public/units', { error: 'Server error' }, 500);
      const requests = captureRequest('get', '/api/public/units');
      const queryClient = createTestQueryClient();
      render(<CocktailPublicPage />, { queryClient });
      await screen.findByRole('heading', { level: 1, name: 'Negroni' });
      expect(shownQuantities()).toEqual(ORIGINALS);

      failUnits();
      await waitFor(() => expect(queryClient.getQueryState(qk.publicUnits)?.status).toBe('error'));

      expect(shownQuantities()).toEqual(ORIGINALS);
      expect(screen.queryByRole('button', { name: '1 cl' })).not.toBeInTheDocument();
      expect(requests.count()).toBe(1);
    });

    it('converts each line on its own', async () => {
      const user = userEvent.setup();
      render(<CocktailPublicPage />);

      await user.click(await screen.findByRole('button', { name: '2 cl' }));
      await user.click(screen.getByRole('button', { name: '20 ml' }));

      expect(shownQuantities()).toEqual(['1 cl', '20 ml', '3 cl', '4 cl', '5 cl', '6 cl']);
    });

    // Saving a recipe replaces its lines: the server sends them back with new ids
    describe('when a refresh brings an edited recipe', () => {
      type Line = [source: 'Gin' | 'Vermouth' | 'Rum' | 'Sherry', quantity: number];

      // Sherry is a category with the id of Gin, an ingredient: only the source type differs
      const SOURCES = {
        Gin: { ingredient: buildIngredient({ id: 1, name: 'Gin' }) },
        Vermouth: { ingredient: buildIngredient({ id: 2, name: 'Vermouth' }) },
        Rum: { ingredient: buildIngredient({ id: 3, name: 'Rum' }) },
        Sherry: {
          sourceType: 'CATEGORY' as const,
          ingredient: null,
          category: buildCategory({ id: 1, name: 'Sherry' }),
        },
      };
      let nextLineId = 1;

      function edited(lines: Line[], id = 42) {
        return buildPublicCocktail({
          id,
          name: `Recipe ${id}`,
          ingredients: lines.map(([source, quantity], position) =>
            buildCocktailIngredient({
              ...SOURCES[source],
              id: nextLineId++,
              position,
              quantity,
              unit: cl,
            }),
          ),
        });
      }

      /** The lines as the guest reads them: "20 ml Gin". */
      function shownLines() {
        const names = screen.getAllByRole('definition').map((name) => name.textContent);
        return shownQuantities().map((quantity, index) => `${quantity} ${names[index]}`);
      }

      async function openRecipe(lines: Line[]) {
        const queryClient = createTestQueryClient();
        mockApiResponse('get', '/api/public/cocktails/:id', edited(lines));
        const { rerender } = render(<CocktailPublicPage />, { queryClient });
        await waitFor(() => expect(screen.getAllByRole('button', { name: / cl$/ })).toBeTruthy());
        const refresh = async (newLines: Line[]) => {
          mockApiResponse('get', '/api/public/cocktails/:id', edited(newLines));
          await act(() =>
            queryClient.invalidateQueries({ queryKey: qk.publicCocktail(42, 'guest') }),
          );
        };
        return { queryClient, rerender, refresh };
      }

      async function chooseMilliliters(lineIndex: number, converted: string) {
        const user = userEvent.setup();
        const line = within(screen.getAllByRole('term')[lineIndex]!);
        await user.click(line.getByRole('button'));
        await user.click(line.getByRole('button', { name: converted }));
      }

      afterEach(() => {
        mockParams.id = '42';
      });

      it.each<{ edit: string; lines: Line[]; expected: string[] }>([
        {
          edit: 'a new quantity',
          lines: [
            ['Gin', 2.5],
            ['Vermouth', 3],
          ],
          expected: ['25 ml Gin', '3 cl Vermouth'],
        },
        {
          edit: 'another order',
          lines: [
            ['Vermouth', 3],
            ['Gin', 2],
          ],
          expected: ['3 cl Vermouth', '20 ml Gin'],
        },
        {
          edit: 'a line added before it',
          lines: [
            ['Rum', 1],
            ['Gin', 2],
            ['Vermouth', 3],
          ],
          expected: ['1 cl Rum', '20 ml Gin', '3 cl Vermouth'],
        },
        {
          edit: 'another source in its place',
          lines: [
            ['Rum', 1],
            ['Vermouth', 3],
          ],
          expected: ['1 cl Rum', '3 cl Vermouth'],
        },
        {
          edit: 'a source of another type with the same id in its place',
          lines: [
            ['Sherry', 1],
            ['Vermouth', 3],
          ],
          expected: ['1 cl Sherry', '3 cl Vermouth'],
        },
        {
          edit: 'its line removed',
          lines: [['Vermouth', 3]],
          expected: ['3 cl Vermouth'],
        },
      ])('keeps the unit chosen for Gin on Gin alone after $edit', async ({ lines, expected }) => {
        const { refresh } = await openRecipe([
          ['Gin', 2],
          ['Vermouth', 3],
        ]);
        await chooseMilliliters(0, '20 ml');
        expect(shownLines()).toEqual(['20 ml Gin', '3 cl Vermouth']);

        await refresh(lines);

        await waitFor(() => expect(shownLines()).toEqual(expected));
      });

      it('tells apart two lines of the same source by their order', async () => {
        const { refresh } = await openRecipe([
          ['Gin', 2],
          ['Gin', 3],
        ]);
        await chooseMilliliters(1, '30 ml');

        await refresh([
          ['Rum', 1],
          ['Gin', 2],
          ['Gin', 3.5],
        ]);

        await waitFor(() => expect(shownLines()).toEqual(['1 cl Rum', '2 cl Gin', '35 ml Gin']));
      });

      it('keeps the open panel and the focus on their line when the order changes', async () => {
        const { refresh } = await openRecipe([
          ['Gin', 2],
          ['Vermouth', 3],
        ]);
        await userEvent.setup().click(screen.getByRole('button', { name: '2 cl' }));

        await refresh([
          ['Vermouth', 3],
          ['Gin', 2],
        ]);

        await waitFor(() =>
          expect(screen.getAllByRole('definition')[0]).toHaveTextContent('Vermouth'),
        );
        const gin = screen.getByRole('button', { name: '2 cl', expanded: true });
        expect(gin).toHaveFocus();
        expect(screen.getByRole('button', { name: '3 cl', expanded: false })).toBeInTheDocument();
      });

      it('does not carry the chosen unit over to another recipe', async () => {
        const { queryClient, rerender } = await openRecipe([['Gin', 2]]);
        await chooseMilliliters(0, '20 ml');
        queryClient.setQueryData(qk.publicCocktail(43, 'guest'), edited([['Gin', 2]], 43));

        mockParams.id = '43';
        rerender(<CocktailPublicPage />);

        expect(screen.getByRole('heading', { level: 1, name: 'Recipe 43' })).toBeInTheDocument();
        expect(shownLines()).toEqual(['2 cl Gin']);
      });
    });
  });
});

// F-23: the quantities of a round, computed on the page alone
describe('CocktailPublicPage for several glasses', () => {
  const cl = buildUnit({ id: 1, abbreviation: 'cl', conversionFactorToMl: 10 });
  const ml = buildUnit({ id: 2, abbreviation: 'ml', conversionFactorToMl: 1 });
  const piece = buildUnit({
    id: 3,
    name: 'Pièce',
    abbreviation: 'pce',
    conversionFactorToMl: null,
    menuDisplay: 'NONE',
  });
  const STEP = 'Shake 2 cl of gin with ½ lemon.';
  const REMINDER = 'The steps are written for one glass. Multiply any quantity they mention.';
  const sour = buildPublicCocktail({
    id: 42,
    name: 'Gin Sour',
    ingredients: [
      buildCocktailIngredient({
        id: 1,
        position: 0,
        quantity: 2,
        unit: cl,
        ingredient: buildIngredient({ id: 1, name: 'Gin' }),
      }),
      buildCocktailIngredient({
        id: 2,
        position: 1,
        quantity: 0.5,
        unit: piece,
        ingredient: buildIngredient({ id: 2, name: 'Lemon' }),
      }),
      buildCocktailIngredient({
        id: 3,
        position: 2,
        quantity: 1.25,
        unit: cl,
        ingredient: buildIngredient({ id: 3, name: 'Syrup' }),
      }),
    ],
    instructions: [{ id: 1, stepNumber: 1, text: STEP }],
  });

  const shownQuantities = () => screen.getAllByRole('term').map((term) => term.textContent);

  /** The number of glasses in the recipe card, shown on paper only. */
  const printedCount = () => document.querySelector('#recipe-card .print\\:inline');

  async function setGlasses(count: string) {
    const user = userEvent.setup();
    await user.clear(screen.getByRole('spinbutton'));
    await user.type(screen.getByRole('spinbutton'), count);
  }

  async function chooseUnit(current: string, converted: string) {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: current }));
    await user.click(screen.getByRole('button', { name: converted }));
  }

  beforeEach(() => {
    mockUseAuth.mockReturnValue({ user: null });
    mockApiResponse('get', '/api/public/units', [cl, ml, piece]);
    mockApiResponse('get', '/api/public/cocktails/:id', sour);
  });

  it('multiplies every quantity, and gives the initial ones back for one glass', async () => {
    render(<CocktailPublicPage />);
    await screen.findByRole('button', { name: '2 cl' });
    expect(screen.getByRole('spinbutton', { name: 'Number of glasses' })).toHaveValue(1);
    expect(shownQuantities()).toEqual(['2 cl', '½', '1.25 cl']);

    await setGlasses('4');
    expect(shownQuantities()).toEqual(['8 cl', '2', '5 cl']);

    await setGlasses('1');
    expect(shownQuantities()).toEqual(['2 cl', '½', '1.25 cl']);
  });

  it('converts before and after the number changes', async () => {
    render(<CocktailPublicPage />);
    await chooseUnit('2 cl', '20 ml');

    await setGlasses('4');
    expect(shownQuantities()).toEqual(['80 ml', '2', '5 cl']);

    await chooseUnit('5 cl', '50 ml');
    expect(shownQuantities()).toEqual(['80 ml', '2', '50 ml']);

    await setGlasses('1');
    expect(shownQuantities()).toEqual(['20 ml', '½', '12.5 ml']);
  });

  it('writes the multiplied quantities with French decimals', async () => {
    await i18n.changeLanguage('fr');
    render(<CocktailPublicPage />);
    await screen.findByRole('button', { name: '1,25 cl' });

    await setGlasses('3');

    expect(shownQuantities()).toEqual(['6 cl', '1½', '3,75 cl']);
    expect(screen.getByRole('spinbutton', { name: 'Nombre de verres' })).toHaveValue(3);
  });

  // A third stored as 0.33 or 0.34 reads "⅓" for one glass: only the stored value is multiplied
  describe('with fractions', () => {
    const cup = buildUnit({
      id: 4,
      name: 'Tasse',
      nameTranslations: { fr: 'Tasse', en: 'Cup' },
      pluralName: 'Tasses',
      pluralNameTranslations: { fr: 'Tasses', en: 'Cups' },
      abbreviation: 'tasse',
      conversionFactorToMl: 250,
      menuDisplay: 'NAME',
    });
    const leaf = buildUnit({
      id: 5,
      name: 'Feuille',
      nameTranslations: { fr: 'Feuille', en: 'Leaf' },
      pluralName: 'Feuilles',
      pluralNameTranslations: { fr: 'Feuilles', en: 'Leaves' },
      abbreviation: 'feuille',
      conversionFactorToMl: null,
      menuDisplay: 'NAME',
    });
    const gram = buildUnit({
      id: 7,
      name: 'Gramme',
      nameTranslations: { fr: 'Gramme', en: 'Gram' },
      pluralName: 'Grammes',
      pluralNameTranslations: { fr: 'Grammes', en: 'Grams' },
      abbreviation: 'g',
      conversionFactorToMl: null,
      menuDisplay: 'NAME',
    });
    const bunch = buildUnit({
      id: 8,
      name: 'Botte',
      abbreviation: 'bt',
      conversionFactorToMl: null,
      menuDisplay: 'NAME',
    });
    const oz = buildUnit({ id: 6, abbreviation: 'oz', conversionFactorToMl: 29.5735 });

    function mockRecipe(...lines: [quantity: number, unit: typeof cup][]) {
      mockApiResponse('get', '/api/public/units', [cl, ml, cup, oz]);
      mockApiResponse('get', '/api/public/cocktails/:id', {
        ...sour,
        ingredients: lines.map(([quantity, unit], position) =>
          buildCocktailIngredient({
            id: position + 1,
            position,
            quantity,
            unit,
            ingredient: buildIngredient({ id: position + 1, name: `Source ${position}` }),
          }),
        ),
      });
    }

    it.each([
      {
        language: 'en',
        one: ['⅓ cup', '⅓', '⅓', '½ leaf'],
        three: ['0.99 cup', '1.02', '1', '1½ leaves'],
        hundred: ['33 cups', '34', '33⅓', '50 leaves'],
        milliliters: ['82.5 ml', '247.5 ml'],
      },
      {
        language: 'fr',
        one: ['⅓ tasse', '⅓', '⅓', '½ feuille'],
        three: ['0,99 tasse', '1,02', '1', '1½ feuille'],
        hundred: ['33 tasses', '34', '33⅓', '50 feuilles'],
        milliliters: ['82,5 ml', '247,5 ml'],
      },
    ])(
      'multiplies the stored values in $language, with a unit chosen before or after',
      async ({ language, one, three, hundred, milliliters }) => {
        await i18n.changeLanguage(language);
        mockRecipe([0.33, cup], [0.34, piece], [1 / 3, piece], [0.5, leaf]);
        const recipeRequests = captureRequest('get', '/api/public/cocktails/:id');
        const unitsRequests = captureRequest('get', '/api/public/units');
        render(<CocktailPublicPage />);
        await screen.findByRole('button', { name: one[0] });
        expect(shownQuantities()).toEqual(one);

        await setGlasses('100');
        expect(shownQuantities()).toEqual(hundred);
        await setGlasses('3');
        expect(shownQuantities()).toEqual(three);

        // Chosen after the number, then kept when it changes
        await chooseUnit(three[0]!, milliliters[1]!);
        expect(shownQuantities()).toEqual([milliliters[1], ...three.slice(1)]);
        await setGlasses('1');
        expect(shownQuantities()).toEqual([milliliters[0], ...one.slice(1)]);
        await setGlasses('3');
        expect(shownQuantities()).toEqual([milliliters[1], ...three.slice(1)]);

        expect(recipeRequests.count()).toBe(1);
        expect(unitsRequests.count()).toBe(1);
      },
    );

    // The error of a quantity rounded to its glyph grows with the glasses: 25 for 25.5, 225 for 226
    it.each([
      ['en', ['¼', '2¼ grams', '⅓ botte'], ['1.02', '9.04 grams', '1.32 bt']],
      ['fr', ['¼', '2¼ grammes', '⅓ botte'], ['1,02', '9,04 grammes', '1,32 botte']],
    ])(
      'keeps the stored decimals of a large round, with or without a plural, in %s',
      async (language, one, four) => {
        await i18n.changeLanguage(language);
        mockRecipe([0.255, piece], [2.26, gram], [0.33, bunch]);
        render(<CocktailPublicPage />);
        await screen.findByRole('heading', { level: 1 });
        expect(shownQuantities()).toEqual(one);

        await setGlasses('4');
        // Without the plural it needs, a unit falls back on its abbreviation. French keeps the
        // singular below two.
        expect(shownQuantities()).toEqual(four);
        await setGlasses('100');
        const grams = language === 'fr' ? '226 grammes' : '226 grams';
        expect(shownQuantities()).toEqual(['25½', grams, '33 bt']);
        await setGlasses('1');
        expect(shownQuantities()).toEqual(one);
      },
    );

    // 1 cl is 0.338 oz: rounded first, four glasses would read 1.36
    it.each([
      ['en', '1.35 oz'],
      ['fr', '1,35 oz'],
    ])('rounds a conversion after the multiplication, in %s', async (language, ounces) => {
      await i18n.changeLanguage(language);
      mockRecipe([1, cl]);
      render(<CocktailPublicPage />);
      await screen.findByRole('button', { name: '1 cl' });
      await setGlasses('4');

      await userEvent.setup().click(screen.getByRole('button', { name: '4 cl' }));

      expect(screen.getByRole('button', { name: ounces })).toBeInTheDocument();
    });
  });

  it('keeps the quantities of the last number while the field is invalid', async () => {
    render(<CocktailPublicPage />);
    await screen.findByRole('button', { name: '2 cl' });
    await setGlasses('4');

    await userEvent.setup().clear(screen.getByRole('spinbutton'));

    expect(shownQuantities()).toEqual(['8 cl', '2', '5 cl']);
    expect(printedCount()).toHaveTextContent(/^4$/);
  });

  it('leaves the steps as written, with a reminder from two glasses', async () => {
    render(<CocktailPublicPage />);
    expect(await screen.findByText(STEP)).toBeInTheDocument();
    expect(screen.queryByText(REMINDER)).not.toBeInTheDocument();

    await setGlasses('4');
    expect(screen.getByText(STEP)).toBeInTheDocument();
    expect(screen.getByText(REMINDER)).toBeInTheDocument();

    await setGlasses('1');
    expect(screen.queryByText(REMINDER)).not.toBeInTheDocument();
  });

  // jsdom applies no print stylesheet: the browser journey checks what paper shows
  it('prints the number of glasses instead of the field', async () => {
    render(<CocktailPublicPage />);
    await screen.findByRole('button', { name: '2 cl' });
    expect(printedCount()).toHaveClass('hidden');
    expect(printedCount()).toHaveTextContent(/^1$/);

    await setGlasses('4');

    expect(printedCount()).toHaveTextContent(/^4$/);
    expect(screen.getByRole('spinbutton').closest('.print\\:hidden')).not.toBeNull();
    expect(screen.getByText('Number of glasses').closest('.print\\:hidden')).toBeNull();
  });

  it('sends nothing, and leaves the recipe and its export untouched', async () => {
    const exported: CocktailExportFormat = {
      version: 1,
      exportedAt: '2026-12-22',
      cocktail: {
        name: 'Gin Sour',
        description: null,
        notes: null,
        tags: [],
        ingredients: [],
        instructions: [],
      },
    };
    mockApiResponse('get', '/api/public/cocktails/:id/export', exported);
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' } });
    const downloads = mockDownload();
    const queryClient = createTestQueryClient();
    const sent: string[] = [];
    const record = ({ request }: { request: Request }) =>
      sent.push(`${request.method} ${new URL(request.url).pathname}${new URL(request.url).search}`);
    renderWithFeedback(<CocktailPublicPage />, { queryClient });
    const exportButton = await screen.findByTitle('Export');
    await screen.findByRole('button', { name: '2 cl' });
    const recipeInCache = () => queryClient.getQueriesData({ queryKey: ['public'] });
    const before = structuredClone(recipeInCache());
    server.events.on('request:start', record);
    onTestFinished(() => server.events.removeListener('request:start', record));

    await setGlasses('4');
    expect(shownQuantities()).toEqual(['8 cl', '2', '5 cl']);
    expect(sent).toEqual([]);
    expect(recipeInCache()).toEqual(before);

    await userEvent.setup().click(exportButton);
    await waitFor(() => expect(downloads).toHaveLength(1));
    // The file comes from the server, which never hears of the number of glasses
    expect(sent).toEqual(['GET /api/public/cocktails/42/export']);
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0]![0] as Blob;
    expect(JSON.parse(await blob.text())).toEqual(exported);
  });

  it('starts another recipe at one glass', async () => {
    const queryClient = createTestQueryClient();
    const { rerender } = render(<CocktailPublicPage />, { queryClient });
    await screen.findByRole('button', { name: '2 cl' });
    await setGlasses('4');
    queryClient.setQueryData(qk.publicCocktail(43, 'guest'), { ...sour, id: 43, name: 'Fizz' });

    mockParams.id = '43';
    onTestFinished(() => {
      mockParams.id = '42';
    });
    rerender(<CocktailPublicPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Fizz' })).toBeInTheDocument();
    expect(screen.getByRole('spinbutton')).toHaveValue(1);
    expect(shownQuantities()).toEqual(['2 cl', '½', '1.25 cl']);
  });

  it('has no serious accessibility violation with a number of glasses', async () => {
    const { container } = render(<CocktailPublicPage />);
    await screen.findByRole('button', { name: '2 cl' });
    await setGlasses('4');

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('CocktailPublicPage accessibility', () => {
  it('has no serious accessibility violation', async () => {
    mockApiResponse('get', '/api/public/cocktails/:id', negroni);
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@test.local' } });
    const { container } = renderWithFeedback(<CocktailPublicPage />);
    await screen.findByRole('button', { name: '30 ml' });

    expect(await axe(container)).toHaveNoViolations();
  });
});
