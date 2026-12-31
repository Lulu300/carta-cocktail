import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import i18n from '../../i18n';
import { AppProviders } from '../../test/appProviders';
import { readBraceBlock, readIndexStylesheet } from '../../test/cssBlock';
import { createTestQueryClient } from '../../test/test-utils';
import { installIntersectionObserverMock } from '../../test/intersectionObserverMock';
import {
  buildAvailability,
  buildCocktailIngredient,
  buildIngredient,
  buildPublicMenu,
  buildPublicMenuBottle,
  buildPublicMenuCocktail,
  buildMenuSection,
  buildSiteSettings,
} from '../../test/factories';
import { ADMIN_USER } from '../../test/msw/handlers';
import {
  captureRequest,
  holdApiResponse,
  mockApiError,
  mockApiPending,
  mockApiResponse,
  mockNetworkError,
} from '../../test/msw/utils';
import type { PublicMenu, PublicMenuBottle, PublicMenuCocktail } from '../../types';
import { axe } from '../../test/axe';
import { VIEW_MODE_STORAGE_KEY } from '../../utils/menuViewMode';
import MenuPublicPage from './MenuPublicPage';

beforeEach(async () => {
  sessionStorage.clear();
  await i18n.changeLanguage('fr');
});

const lime = buildCocktailIngredient({
  id: 1,
  ingredient: buildIngredient({ id: 1, name: 'Lime', nameTranslations: { fr: 'Citron vert' } }),
});

/** Entry `id` of the apéritifs menu, holding bottle `id`, a Suze unless told otherwise. */
function menuBottle(
  id: number,
  bottle: Partial<PublicMenuBottle['bottle']> = {},
): PublicMenuBottle {
  return buildPublicMenuBottle({
    id,
    bottle: { id, name: 'Suze', alcoholPercentage: 20, ...bottle },
  });
}

function bottleMenu(bottles: PublicMenuBottle[]): PublicMenu {
  return buildPublicMenu({ id: 1, name: 'Apéritifs', slug: 'aperitifs', type: 'APEROS', bottles });
}

function cocktailMenu(
  cocktails: PublicMenuCocktail[],
  overrides: Partial<PublicMenu> = {},
): PublicMenu {
  return buildPublicMenu({ id: 2, name: 'Cocktails', slug: 'cocktails', cocktails, ...overrides });
}

function mockMenu(menu: PublicMenu) {
  mockApiResponse('get', '/api/public/menus/:slug', menu);
}

const suzeMenu = bottleMenu([1, 2].map((id) => menuBottle(id, { location: 'B57' })));

const mojitoMenu = cocktailMenu([
  buildPublicMenuCocktail({
    id: 1,
    cocktail: {
      description: 'Frais et pétillant',
      tags: 'rhum,tiki',
      ingredients: [lime],
      instructions: [{ id: 1, stepNumber: 1, text: 'Shaker avec de la glace' }],
    },
  }),
  buildPublicMenuCocktail({
    id: 2,
    cocktail: { name: 'Negroni', description: 'Amer', tags: 'gin' },
  }),
]);

function signIn() {
  localStorage.setItem('token', 'test-token');
}

/** The next width check answers "narrower than sm", as on a phone. */
function onPhone() {
  vi.mocked(window.matchMedia).mockReturnValueOnce({ matches: true } as MediaQueryList);
}

function renderMenu(slug: string, queryClient = createTestQueryClient()) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/menu/${slug}`]}>
        <AppProviders>
          <Routes>
            <Route path="/menu/:slug" element={<MenuPublicPage />} />
            <Route path="/" element={<p>home page</p>} />
          </Routes>
        </AppProviders>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('MenuPublicPage', () => {
  beforeEach(() => {
    installIntersectionObserverMock();
    mockApiResponse('get', '/api/availability/cocktails', {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('loading and errors', () => {
    it('shows a skeleton, not a loading text, while the menu loads', () => {
      mockApiPending('get', '/api/public/menus/:slug');
      renderMenu('aperitifs');

      expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByText('Chargement...')).toHaveClass('sr-only');
    });

    it('tells an unknown menu apart and links to the home page', async () => {
      const user = userEvent.setup();
      mockApiError('get', '/api/public/menus/:slug', 404, 'Not found');
      renderMenu('unknown');

      expect(await screen.findByRole('alert')).toHaveTextContent('Carte introuvable');
      expect(screen.queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument();

      await user.click(screen.getByRole('link', { name: "Retour à l'accueil" }));
      expect(screen.getByText('home page')).toBeInTheDocument();
    });

    it('offers a retry when the menu cannot be loaded', async () => {
      const user = userEvent.setup();
      mockNetworkError('get', '/api/public/menus/:slug');
      renderMenu('cocktails');

      expect(await screen.findByRole('alert')).toHaveTextContent('Impossible de charger la carte');
      expect(screen.queryByText('Carte introuvable')).not.toBeInTheDocument();

      mockMenu(mojitoMenu);
      const retried = captureRequest('get', '/api/public/menus/:slug');
      await user.click(screen.getByRole('button', { name: 'Réessayer' }));

      expect(await screen.findByText('Mojito')).toBeInTheDocument();
      expect((await retried.url).pathname).toBe('/api/public/menus/cocktails');
    });
  });

  it('keeps the menu and tab title offline and replaces both after a 404', async () => {
    const queryClient = createTestQueryClient();
    mockMenu(mojitoMenu);
    mockApiResponse('get', '/api/public/settings', buildSiteSettings({ siteName: 'Chez Lulu' }));

    renderMenu('cocktails', queryClient);

    await waitFor(() => expect(document.title).toBe(`${mojitoMenu.name} · Chez Lulu`));

    mockNetworkError('get', '/api/public/menus/:slug');
    await act(() => queryClient.refetchQueries());
    expect(screen.getByText('Mojito')).toBeInTheDocument();
    expect(document.title).toBe(`${mojitoMenu.name} · Chez Lulu`);

    mockApiError('get', '/api/public/menus/:slug', 404, 'Not found');
    await act(() => queryClient.refetchQueries());
    expect(await screen.findByRole('alert')).toHaveTextContent('Carte introuvable');
    expect(screen.queryByText('Mojito')).not.toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Carte introuvable · Chez Lulu'));

    mockNetworkError('get', '/api/public/menus/:slug');
    await act(() => queryClient.refetchQueries());
    expect(screen.queryByText('Mojito')).not.toBeInTheDocument();
    expect(document.title).toBe('Carte introuvable · Chez Lulu');

    mockApiResponse('get', '/api/public/menus/:slug', { ...mojitoMenu, name: 'Nouvelle carte' });
    await act(() => queryClient.refetchQueries());
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Nouvelle carte' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Nouvelle carte · Chez Lulu'));
  });

  describe('bottle menus', () => {
    it('shows the location badge and alcohol percentage when logged out', async () => {
      mockMenu(suzeMenu);
      renderMenu('aperitifs');

      expect(await screen.findByText('B57 (2)')).toBeInTheDocument();
      expect(screen.getByText('20 % vol.')).toBeInTheDocument();
      expect(screen.queryByText('700 ml')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Vue liste' })).not.toBeInTheDocument();
    });

    it('adds the inventory details for a signed-in admin', async () => {
      signIn();
      mockMenu(suzeMenu);
      renderMenu('aperitifs');

      expect(await screen.findByText('B57 (2)')).toBeInTheDocument();
      expect(await screen.findByText('700 ml')).toBeInTheDocument();
      expect(screen.getByText('×2')).toBeInTheDocument();
    });

    it('shows a personal digestifs menu as a bottle menu, like the system ones', async () => {
      mockMenu(
        buildPublicMenu({
          id: 3,
          name: 'After dinner',
          slug: 'after-dinner',
          type: 'DIGESTIFS',
          bottles: [menuBottle(1, { name: 'Chartreuse' })],
        }),
      );
      renderMenu('after-dinner');

      expect(
        await screen.findByRole('heading', { level: 3, name: 'Chartreuse' }),
      ).toBeInTheDocument();
      expect(screen.getByPlaceholderText('Rechercher une bouteille...')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Vue liste' })).not.toBeInTheDocument();
    });

    it('keeps the order of the bottles set in the admin', async () => {
      mockMenu(
        bottleMenu([
          menuBottle(1, { name: 'Zubrowka' }),
          menuBottle(2, { name: 'Aperol' }),
          menuBottle(3, { name: 'Lillet' }),
        ]),
      );
      renderMenu('aperitifs');

      await screen.findByText('Zubrowka');
      const rows = screen
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent);
      expect(rows).toEqual(['Zubrowka', 'Aperol', 'Lillet']);
    });

    // The card of a category clips what sticks out: a word too long for the phone must break
    it('lets the title of a category break inside a word', async () => {
      mockMenu(suzeMenu);
      renderMenu('aperitifs');

      expect(await screen.findByRole('heading', { level: 2 })).toHaveClass('wrap-anywhere');
    });

    it('lets an unbroken bottle name wrap alongside the count and locations', async () => {
      signIn();
      const name = 'Campari'.padEnd(63, 'a');
      mockMenu(
        bottleMenu(['Cave', 'Bar'].map((location, i) => menuBottle(i + 1, { name, location }))),
      );
      renderMenu('aperitifs');

      const title = await screen.findByRole('heading', { level: 3, name });
      expect(title.closest('.bottle-row')).toBeInTheDocument();
      const row = readBraceBlock(readIndexStylesheet(), '@utility bottle-row {');
      const heading = readBraceBlock(row, '& h3 {');
      expect(heading).toContain('min-w-0');
      expect(heading).toContain('wrap-break-word');
      expect(readBraceBlock(row, '&.compact {')).toContain('min-width: min-content');
      expect(await screen.findByText('×2')).toBeInTheDocument();
      expect(screen.getByText('Cave (1)')).toBeInTheDocument();
      expect(screen.getByText('Bar (1)')).toBeInTheDocument();
    });

    it('tries natural word breaks and moves locations below overlapping labels on resize', async () => {
      const observe = vi.fn();
      const disconnect = vi.fn();
      let resize: () => void;
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe = observe;
          disconnect = disconnect;
          constructor(callback: () => void) {
            resize = callback;
          }
        },
      );
      signIn();
      const name = 'Vieille Réserve spéciale';
      mockMenu(
        bottleMenu(
          ['Cave', 'Bar', 'Salon'].map((location, i) => menuBottle(i + 1, { name, location })),
        ),
      );
      const { unmount } = renderMenu('aperitifs');
      const count = await screen.findByText('×3');
      const title = screen.getByRole('heading', { name });
      const row = title.closest('.bottle-row')!;
      const capacity = screen.getByText('700 ml');
      const cave = screen.getByText('Cave (1)');
      const locations = cave.parentElement!;
      // Initial layout is synchronous, before any resize notification.
      expect(row).toHaveClass('compact');
      for (const box of [row, title, count, capacity, locations]) {
        expect(observe).toHaveBeenCalledWith(box);
      }
      const request = vi.fn<typeof requestAnimationFrame>().mockReturnValue(1);
      const nextFrame = () => {
        expect(request).toHaveBeenCalledOnce();
        request.mock.calls[0]![0](0);
        request.mockClear();
      };
      const cancel = vi.fn();
      vi.stubGlobal('requestAnimationFrame', request);
      vi.stubGlobal('cancelAnimationFrame', cancel);
      disconnect.mockClear();
      observe.mockClear();

      // At 375px the name wraps to three lines beside the count and the inventory takes two.
      const place = (node: Element, ...rect: [number, number, number, number]) =>
        vi.spyOn(node, 'getBoundingClientRect').mockReturnValue(new DOMRect(...rect));
      place(locations, 138, 70, 187, 20);
      place(cave, 138, 70, 62, 20);
      place(title, 16, 16, 72, 84);
      place(count, 96, 48, 32, 20);
      place(capacity, 93, 104, 33, 40);
      resize!();
      expect(row).toHaveClass('compact');

      // One title line, two inventory lines. The count clears one line of locations by 2px.
      place(title, 16, 16, 102, 28);
      place(count, 126, 20, 32, 20);
      place(capacity, 93, 48, 33, 40);
      place(locations, 138, 42, 187, 20);
      place(cave, 138, 42, 62, 20);
      resize!();
      expect(row).toHaveClass('compact');
      expect(disconnect).not.toHaveBeenCalled();
      expect(request).not.toHaveBeenCalled();

      // A two-line badge intersects the count by 6px, even though it is shorter than the details.
      place(locations, 138, 34, 320, 36);
      place(cave, 138, 34, 320, 36);
      resize!();
      expect(row).not.toHaveClass('compact');
      // Switching layout changes the row height. Don't observe it again in the same frame.
      expect(disconnect).toHaveBeenCalledOnce();
      expect(observe).not.toHaveBeenCalled();
      nextFrame();
      expect(observe).toHaveBeenCalledWith(row);
      place(locations, 180, 34, 320, 36);
      place(cave, 180, 34, 320, 36);
      resize!();
      expect(row).toHaveClass('compact');
      nextFrame();

      // Even above all badges, a long word must not escape the card.
      place(locations, 138, 48, 187, 20);
      place(cave, 138, 48, 62, 20);
      place(title, 16, 16, 650, 28);
      resize!();
      expect(row).not.toHaveClass('compact');
      nextFrame();
      place(title, 16, 16, 102, 28);
      resize!();
      expect(row).toHaveClass('compact');
      disconnect.mockClear();
      unmount();
      expect(cancel).toHaveBeenCalledWith(1);
      expect(disconnect).toHaveBeenCalled();
      expect(row).not.toHaveClass('compact');
    });

    it('finds "Apéro" when typing "apero"', async () => {
      const user = userEvent.setup();
      mockMenu(
        bottleMenu([menuBottle(1, { name: 'Apéro maison' }), menuBottle(2, { name: 'Lillet' })]),
      );
      renderMenu('aperitifs');

      await user.type(await screen.findByPlaceholderText('Rechercher une bouteille...'), 'apero');

      await waitFor(() => expect(screen.queryByText('Lillet')).not.toBeInTheDocument());
      expect(screen.getByText('Apéro maison')).toBeInTheDocument();
    });

    describe.each([
      ['guest', 'fr'],
      ['guest', 'en'],
      ['preview', 'fr'],
      ['preview', 'en'],
    ])('locations for %s in %s', (viewer, language) => {
      const preview = viewer === 'preview';

      async function renderLocations(locations: (string | null)[]) {
        await i18n.changeLanguage(language);
        if (preview) signIn();
        const menu = bottleMenu(locations.map((location, i) => menuBottle(i + 1, { location })));
        mockMenu({ ...menu, isPublic: !preview });
        renderMenu('aperitifs');
        await screen.findByRole('heading', { name: 'Suze' });
        if (preview) await screen.findByText(/^(Aperçu|Preview)/);
      }

      it.each([
        { locations: [null], badges: [] },
        { locations: ['Cave'], badges: ['Cave'] },
        { locations: ['Cave', 'Bar'], badges: ['Cave (1)', 'Bar (1)'] },
        { locations: ['Cave', 'Bar', 'Salon'], badges: ['Cave (1)', 'Bar (1)', 'Salon (1)'] },
      ])('shows $badges without a detail button', async ({ locations, badges }) => {
        await renderLocations(locations);
        expect(screen.queryAllByText(/^(Cave|Bar|Salon)/).map((el) => el.textContent)).toEqual(
          badges,
        );
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
      });

      it.each([
        { label: '+1', total: 4, extra: [] },
        { label: '+2', total: 5, extra: ['Bureau'] },
      ])('opens all $total locations from $label', async ({ label, total, extra }) => {
        const user = userEvent.setup();
        const locations = ['Bar', 'Cave', 'Salon', 'Garage', 'Cave', ...extra];
        await renderLocations(locations);

        const badges = screen.getAllByText(/^(Cave|Bar|Salon|Garage|Bureau)/);
        expect(badges.map((el) => el.textContent)).toEqual(['Cave (2)', 'Bar (1)', 'Salon (1)']);
        if (preview) {
          expect(screen.getByText('700 ml')).toBeVisible();
          expect(screen.getByText(`×${locations.length}`)).toBeVisible();
        } else {
          expect(screen.queryByText(/700 ml|×\d+/)).not.toBeInTheDocument();
        }

        const name =
          language === 'fr'
            ? `${label} – Voir les ${total} emplacements`
            : `${label} – Show all ${total} locations`;
        const button = screen.getByRole('button', { name });
        expect(button.textContent).toBe(label);
        if (label === '+1') {
          screen.getByRole('searchbox').focus();
          await user.tab();
          expect(button).toHaveFocus();
          await user.keyboard('{Enter}');
        } else {
          await user.click(button);
        }

        const dialog = within(screen.getByRole('dialog', { name: 'Suze' }));
        const details = dialog.getAllByRole('listitem');
        expect(details).toHaveLength(total);
        ['Cave', 'Bar', 'Salon', 'Garage', ...extra].forEach((location, index) => {
          const item = within(details[index]!);
          expect(item.getByText(location)).toBeVisible();
          expect(item.getByText(index === 0 ? '2' : '1')).toBeVisible();
        });
        expect(dialog.queryByText(/700 ml|×\d+/)).not.toBeInTheDocument();
        const close = language === 'fr' ? 'Fermer' : 'Close';
        await user.click(dialog.getByRole('button', { name: close }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
    });
  });

  describe('cocktail menus', () => {
    describe('grid and list views', () => {
      it('shows photo cards by default on a screen from sm on', async () => {
        mockMenu(mojitoMenu);
        renderMenu('cocktails');

        expect(await screen.findByTestId('public-cocktails-grid-view')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Vue grille' })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
      });

      it('shows compact rows by default on a phone', async () => {
        onPhone();
        mockMenu(mojitoMenu);
        renderMenu('cocktails');

        expect(await screen.findByTestId('public-cocktails-list-view')).toBeInTheDocument();
        expect(screen.queryByTestId('public-cocktails-grid-view')).not.toBeInTheDocument();
        expect(window.matchMedia).toHaveBeenCalledWith('not all and (min-width: 40rem)');
      });

      it('keeps the view the guest picked before, whatever the width', async () => {
        // A wide screen, which would show cards
        localStorage.setItem(VIEW_MODE_STORAGE_KEY, 'list');
        mockMenu(mojitoMenu);
        renderMenu('cocktails');

        expect(await screen.findByTestId('public-cocktails-list-view')).toBeInTheDocument();
      });

      it('switches between grid and list views and remembers the choice', async () => {
        const user = userEvent.setup();
        mockMenu(mojitoMenu);
        renderMenu('cocktails');

        expect(await screen.findByTestId('public-cocktails-grid-view')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Vue liste' }));

        expect(screen.getByTestId('public-cocktails-list-view')).toBeInTheDocument();
        expect(screen.queryByTestId('public-cocktails-grid-view')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Vue liste' })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        expect(localStorage.getItem(VIEW_MODE_STORAGE_KEY)).toBe('list');
      });

      it('puts the view toggle next to the search, in the sticky toolbar', async () => {
        mockMenu(mojitoMenu);
        renderMenu('cocktails');

        const search = await screen.findByRole('searchbox', {
          name: 'Rechercher dans les recettes...',
        });
        const toolbar = search.closest('.menu-toolbar');
        const toggle = screen.getByRole('group', { name: 'Affichage' });
        expect(toolbar).toContainElement(toggle);
        expect(
          within(toggle)
            .getAllByRole('button')
            .map((button) => button.title),
        ).toEqual(['Vue grille', 'Vue liste']);
      });
    });

    it('shows the button of the other view only on a phone, the active one in the text colors', async () => {
      mockMenu(mojitoMenu);
      renderMenu('cocktails');

      const grid = await screen.findByRole('button', { name: 'Vue grille' });
      expect(grid).toHaveAttribute('aria-pressed', 'true');
      expect(grid.closest('.menu-toolbar')).toBeInTheDocument();
      const stylesheet = readIndexStylesheet();
      const block = readBraceBlock(stylesheet, '@utility menu-toolbar {');
      const printBlock = readBraceBlock(block, '@media print {');
      const pressedBlock = readBraceBlock(block, "&[aria-pressed='true'] {");
      const mobilePressedBlock = readBraceBlock(
        pressedBlock,
        '@media not all and (min-width: 40rem) {',
      );
      // Sticky bar hidden on paper; pressed view button hidden under sm so one tap switches.
      expect(block).toContain('position: sticky;');
      expect(printBlock).toContain('display: none;');
      expect(pressedBlock).toContain('background-color: var(--color-surface);');
      expect(pressedBlock).toContain('color: var(--color-fg);');
      expect(mobilePressedBlock).toContain('display: none;');
      expect(block).not.toContain('var(--color-accent)');
    });

    it('titles the menu in Cormorant under a small eyebrow, and each section between brass rules', async () => {
      mockMenu(
        cocktailMenu([buildPublicMenuCocktail({ id: 1, menuSectionId: 10 })], {
          sections: [buildMenuSection({ id: 10, name: 'Classics' })],
        }),
      );
      renderMenu('cocktails');

      const title = await screen.findByRole('heading', { level: 1, name: 'Cocktails' });
      expect(title).toHaveClass('font-serif', 'text-display', 'font-semibold');
      expect(title).not.toHaveClass('text-accent');
      expect(screen.getByText('La carte')).toHaveClass('eyebrow');
      expect(screen.getByRole('heading', { level: 2, name: 'Classics' })).toHaveClass(
        'rules-around',
        'font-serif',
        'text-section',
      );
    });

    it('shows the result count at the end of the search field', async () => {
      const user = userEvent.setup();
      mockMenu(mojitoMenu);
      renderMenu('cocktails');

      const search = await screen.findByRole('searchbox', {
        name: 'Rechercher dans les recettes...',
      });
      await user.type(search, 'negroni');

      const count = await screen.findByText('1 résultat');
      // Beside the box of the field, so that large text can move it below (E-98)
      expect(search.parentElement!.nextElementSibling).toBe(count);
      expect(count).not.toHaveClass('sr-only');
      expect(count).toHaveClass('text-fg-muted', 'tabular-nums');
    });

    it('matches all terms across tags, ingredients, and instructions, and announces the count', async () => {
      const user = userEvent.setup();
      mockMenu(mojitoMenu);
      renderMenu('cocktails');

      await user.type(
        await screen.findByPlaceholderText('Rechercher dans les recettes...'),
        'rhum citron shaker',
      );

      await waitFor(() => expect(screen.queryByText('Negroni')).not.toBeInTheDocument());
      expect(screen.getByText('Mojito')).toBeInTheDocument();
      expect(await screen.findByText('1 résultat')).toHaveAttribute('aria-live', 'polite');
    });

    it('says when nothing matches and clears the search on request', async () => {
      const user = userEvent.setup();
      mockMenu(mojitoMenu);
      renderMenu('cocktails');

      await user.type(
        await screen.findByPlaceholderText('Rechercher dans les recettes...'),
        'whisky',
      );

      expect(await screen.findByText('Aucun résultat pour « whisky »')).toBeInTheDocument();
      expect(await screen.findByText('0 résultat')).toBeInTheDocument();

      await user.click(screen.getByText('Effacer la recherche', { selector: 'button' }));

      expect(await screen.findByText('Negroni')).toBeInTheDocument();
      expect(screen.getByPlaceholderText('Rechercher dans les recettes...')).toHaveValue('');
    });

    it('clears the search with the icon inside the search bar, and gives the focus back to the field', async () => {
      const user = userEvent.setup();
      mockMenu(mojitoMenu);
      renderMenu('cocktails');
      const search = await screen.findByPlaceholderText('Rechercher dans les recettes...');
      await user.type(search, 'negroni');

      await user.click(screen.getByRole('button', { name: 'Effacer la recherche' }));

      expect(search).toHaveValue('');
      expect(search).toHaveFocus();
      expect(await screen.findByText('Mojito')).toBeInTheDocument();
    });

    it('says when the menu itself is empty', async () => {
      mockMenu(cocktailMenu([]));
      renderMenu('cocktails');

      expect(await screen.findByText('Cette carte est vide pour le moment')).toBeInTheDocument();
    });

    describe('available cocktails only', () => {
      const entry = (id: number, name: string, menuSectionId: number, available = true) =>
        buildPublicMenuCocktail({ id, menuSectionId, cocktail: { name, available } });

      const sixCocktails = cocktailMenu(
        [
          entry(6, 'Spritz', 10),
          entry(2, 'Negroni', 10, false),
          entry(5, 'Americano', 10),
          entry(1, 'Gin Sour', 20, false),
          entry(4, 'Pisco Sour', 30),
          entry(3, 'Daiquiri', 30),
        ],
        {
          sections: [
            buildMenuSection({ id: 10, name: 'Classics' }),
            buildMenuSection({ id: 20, name: 'Signatures' }),
            buildMenuSection({ id: 30, name: 'Sours' }),
          ],
        },
      );

      const recipeNames = () =>
        screen.getAllByRole('link').map((link) => within(link).getByRole('heading').textContent);

      it.each(['grid', 'list'])('filters the %s view without its empty section', async (view) => {
        localStorage.setItem(VIEW_MODE_STORAGE_KEY, view);
        const user = userEvent.setup();
        mockMenu(sixCocktails);
        renderMenu('cocktails');

        const filter = await screen.findByRole('switch', { name: 'Disponibles' });
        expect(filter).not.toBeChecked();
        expect(recipeNames()).toHaveLength(6);
        expect(screen.queryByText(/résultat/)).not.toBeInTheDocument();

        await user.click(filter);

        expect(filter).toBeChecked();
        expect(recipeNames()).toEqual(['Spritz', 'Americano', 'Pisco Sour', 'Daiquiri']);
        expect(screen.getAllByTestId(`public-cocktails-${view}-view`)).toHaveLength(2);
        expect(screen.getByText('4 résultats')).toHaveAttribute('aria-live', 'polite');
        const nav = screen.getByRole('navigation', { name: 'Sections de la carte' });
        expect(
          within(nav)
            .getAllByRole('button')
            .map((link) => link.textContent),
        ).toEqual(['Classics', 'Sours']);
      });

      it('combines with the search, then shows the whole menu again with the keyboard alone', async () => {
        const user = userEvent.setup();
        mockMenu(sixCocktails);
        const { container } = renderMenu('cocktails');
        const filter = await screen.findByRole('switch', { name: 'Disponibles' });
        const search = screen.getByRole('searchbox');

        filter.focus();
        await user.keyboard(' ');
        await user.type(search, 'sour');
        await waitFor(() => expect(recipeNames()).toEqual(['Pisco Sour']));

        await user.clear(search);
        await user.type(search, 'negroni');
        expect(await screen.findByText('Aucun résultat pour « negroni »')).toBeInTheDocument();
        expect(screen.getByText('0 résultat')).toBeInTheDocument();
        expect(
          screen.getByText('Désactivez « Disponibles » ou modifiez votre recherche.'),
        ).toBeInTheDocument();
        expect(await axe(container)).toHaveNoViolations();

        filter.focus();
        await user.tab();
        expect(screen.getByRole('button', { name: 'Afficher toute la carte' })).toHaveFocus();
        await user.keyboard('{Enter}');

        expect(search).toHaveValue('');
        expect(filter).not.toBeChecked();
        expect(filter).toHaveFocus();
        await waitFor(() => expect(recipeNames()).toHaveLength(6));
        expect(screen.queryByText(/résultat/)).not.toBeInTheDocument();
      });

      it('keeps the filter when only the search is cleared', async () => {
        const user = userEvent.setup();
        mockMenu(sixCocktails);
        renderMenu('cocktails');
        await user.click(await screen.findByRole('switch', { name: 'Disponibles' }));
        await user.type(screen.getByRole('searchbox'), 'sour');

        await user.click(screen.getByRole('button', { name: 'Effacer la recherche' }));

        expect(await screen.findByText('4 résultats')).toBeInTheDocument();
        expect(screen.getByRole('switch', { name: 'Disponibles' })).toBeChecked();
      });

      it('says when the bar can make none of the cocktails, in the language of the guest', async () => {
        await i18n.changeLanguage('en');
        const user = userEvent.setup();
        mockMenu(cocktailMenu([entry(1, 'Negroni', 10, false)]));
        renderMenu('cocktails');

        await user.click(await screen.findByRole('switch', { name: 'Available' }));

        expect(screen.getByText('No cocktails available right now')).toBeInTheDocument();
        expect(screen.getByText('0 results')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Show the whole menu' }));
        expect(recipeNames()).toEqual(['Negroni']);
      });

      it('has nothing to filter on an empty menu or a bottle menu', async () => {
        mockMenu(cocktailMenu([]));
        const { unmount } = renderMenu('cocktails');
        await screen.findByText('Cette carte est vide pour le moment');
        expect(screen.queryByRole('switch')).not.toBeInTheDocument();
        unmount();

        mockMenu(suzeMenu);
        renderMenu('aperitifs');
        await screen.findAllByText(/B57/);
        expect(screen.queryByRole('switch')).not.toBeInTheDocument();
      });
    });

    it('shows the section navigation from two sections on', async () => {
      mockMenu(
        cocktailMenu(
          [
            buildPublicMenuCocktail({ id: 1, menuSectionId: 10 }),
            buildPublicMenuCocktail({ id: 2, cocktail: { name: 'Negroni' }, menuSectionId: 20 }),
            buildPublicMenuCocktail({ id: 3, cocktail: { name: 'Spritz' }, menuSectionId: 30 }),
          ],
          {
            sections: [
              buildMenuSection({ id: 10, name: 'Classics' }),
              buildMenuSection({ id: 20, name: 'Signatures' }),
              buildMenuSection({ id: 30, name: 'Mocktails' }),
            ],
          },
        ),
      );
      renderMenu('cocktails');

      const nav = await screen.findByRole('navigation', { name: 'Sections de la carte' });
      expect(
        within(nav)
          .getAllByRole('button')
          .map((chip) => chip.textContent),
      ).toEqual(['Classics', 'Signatures', 'Mocktails']);
      expect(document.getElementById('section-20')).toHaveTextContent('Negroni');
    });

    it('puts the cocktails out of every section last, untitled and out of the navigation', async () => {
      mockMenu(
        cocktailMenu(
          [
            buildPublicMenuCocktail({ id: 1, cocktail: { name: 'Daiquiri' } }),
            buildPublicMenuCocktail({ id: 2, cocktail: { name: 'Negroni' }, menuSectionId: 10 }),
            buildPublicMenuCocktail({ id: 3, cocktail: { name: 'Spritz' }, menuSectionId: 20 }),
          ],
          {
            sections: [
              buildMenuSection({ id: 10, name: 'Classics' }),
              buildMenuSection({ id: 20, name: 'Signatures' }),
            ],
          },
        ),
      );
      renderMenu('cocktails');

      const nav = await screen.findByRole('navigation', { name: 'Sections de la carte' });
      expect(
        within(nav)
          .getAllByRole('button')
          .map((chip) => chip.textContent),
      ).toEqual(['Classics', 'Signatures']);
      expect(
        screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
      ).toEqual(['Classics', 'Negroni', 'Signatures', 'Spritz', 'Daiquiri']);
      expect(screen.queryByText('Sans section')).not.toBeInTheDocument();
      const unsectioned = document.getElementById('section-unsectioned');
      expect(unsectioned).toHaveTextContent('Daiquiri');
      expect(unsectioned?.parentElement?.lastElementChild).toBe(unsectioned);
    });

    it('has no section navigation with a single section', async () => {
      mockMenu(
        cocktailMenu([buildPublicMenuCocktail({ id: 1, menuSectionId: 10 })], {
          sections: [
            buildMenuSection({ id: 10, name: 'Classics' }),
            buildMenuSection({ id: 20, name: 'Empty' }),
          ],
        }),
      );
      renderMenu('cocktails');

      expect(await screen.findByText('Classics')).toBeInTheDocument();
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    });

    it('shows stock without a preview banner on a published menu after sign-in', async () => {
      signIn();
      const confirmSession = holdApiResponse('get', '/api/auth/me', ADMIN_USER);
      const session = captureRequest('get', '/api/auth/me');
      mockApiResponse('get', '/api/availability/cocktails', {
        1: buildAvailability({ cocktailId: 1, maxServings: 4 }),
      });
      const stock = captureRequest('get', '/api/availability/cocktails');
      mockMenu(mojitoMenu);

      try {
        renderMenu('cocktails');
        expect(await screen.findByText('Mojito')).toBeVisible();
        await waitFor(() => expect(session.count()).toBe(1));
        expect(stock.count()).toBe(0);
      } finally {
        confirmSession();
      }

      expect(await screen.findByText('4 doses')).toBeVisible();
      expect(screen.queryByText(/^Aperçu/)).not.toBeInTheDocument();
    });

    it('tells measured servings from unmeasured stock for a signed-in admin (C-78)', async () => {
      signIn();
      mockApiResponse('get', '/api/availability/cocktails', {
        1: buildAvailability({ cocktailId: 1, maxServings: 1166 }),
        2: buildAvailability({ cocktailId: 2, maxServings: 999, unlimitedServings: true }),
      });
      mockMenu(mojitoMenu);
      renderMenu('cocktails');

      expect(await screen.findByText('1166 doses')).toBeInTheDocument();
      expect(screen.getByText('Sans limite de stock')).toBeInTheDocument();
    });

    it('tells the signed-in admin that an unpublished menu is a preview (U25)', async () => {
      signIn();
      mockMenu(cocktailMenu(mojitoMenu.cocktails, { isPublic: false }));
      renderMenu('cocktails');

      expect(
        await screen.findByText(
          'Aperçu : cette carte n’est pas publiée, les invités ne la voient pas.',
        ),
      ).toBeInTheDocument();
    });

    it('does not request the stock for a guest', async () => {
      const stockRequests = captureRequest('get', '/api/availability/cocktails');
      mockMenu(mojitoMenu);
      renderMenu('cocktails');

      await screen.findByText('Mojito');
      expect(stockRequests.count()).toBe(0);
    });
  });
});

describe('MenuPublicPage accessibility', () => {
  beforeEach(() => {
    installIntersectionObserverMock();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('has no serious accessibility violation on a cocktail menu, search in progress', async () => {
    const user = userEvent.setup();
    mockMenu(
      cocktailMenu([
        ...mojitoMenu.cocktails!,
        buildPublicMenuCocktail({
          id: 3,
          cocktail: { name: 'Daiquiri', isAvailable: true, available: false },
        }),
      ]),
    );
    const { container } = renderMenu('cocktails');
    await user.type(await screen.findByPlaceholderText('Rechercher dans les recettes...'), 'i');

    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no serious accessibility violation on a bottle menu', async () => {
    mockMenu(suzeMenu);
    const { container } = renderMenu('aperitifs');
    await screen.findAllByText(/B57/);

    expect(await axe(container)).toHaveNoViolations();
  });
});
