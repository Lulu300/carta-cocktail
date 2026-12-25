import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { createTestQueryClient, fireEvent, screen, waitFor, within } from '../../test/test-utils';
import { qk } from '../../queries/keys';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import {
  buildAvailability,
  buildCocktail,
  buildCocktailDetail,
  buildIngredientAvailability,
  buildMenu,
  buildMenuCocktail,
  buildMenuSection,
} from '../../test/factories';
import { server } from '../../test/msw/server';
import {
  errorResponse,
  mockApiError,
  mockApiResponse,
  pendingResponse,
} from '../../test/msw/utils';
import i18n from '../../i18n';
import MenuEditPage from './MenuEditPage';
import type { Cocktail, MenuCocktail, MenuDetail, MenuSection, MenuUpdateInput } from '../../types';

const classics = buildMenuSection({ id: 7, menuId: 3, name: 'Classics', position: 0 });

function makeEntry(
  cocktail: Cocktail,
  position: number,
  menuSectionId: number | null = null,
): MenuCocktail {
  return buildMenuCocktail({ id: 100 + cocktail.id, menuId: 3, cocktail, menuSectionId, position });
}

const mojito = buildCocktail({ id: 1, name: 'Mojito' });
const negroni = buildCocktail({ id: 2, name: 'Negroni' });
const spritz = buildCocktail({ id: 3, name: 'Spritz' });

function makeMenu(cocktails: MenuCocktail[], sections: MenuSection[] = [classics]): MenuDetail {
  return buildMenu({ id: 3, name: 'Summer', slug: 'summer', isPublic: false, sections, cocktails });
}

const ALL_COCKTAILS = [mojito, negroni, spritz];

// --- Fake backend of the editor: it stores the menu and records each request ---

/** What the server stores: a refetch after a save returns the saved composition. */
let storedMenu: MenuDetail;

/** Requests received, in order: the id of each menu read and the body of each update. */
let received: { menuReads: number[]; updates: MenuUpdateInput[] };

/** How the server answers an update; the default stores it. A test replaces it to refuse or hold one. */
let answerUpdate: (data: MenuUpdateInput) => Promise<Response>;

/** How the server answers a read of the menu. */
let answerRead: () => Promise<Response>;

function storeCocktails(items: NonNullable<MenuUpdateInput['cocktails']>) {
  storedMenu = {
    ...storedMenu,
    cocktails: items.flatMap((item, index) =>
      ALL_COCKTAILS.filter((cocktail) => cocktail.id === item.cocktailId).map((cocktail) => ({
        ...makeEntry(cocktail, index, item.menuSectionId ?? null),
        isHidden: item.isHidden ?? false,
      })),
    ),
  };
}

function storeUpdate(data: MenuUpdateInput): Response {
  if (data.cocktails) storeCocktails(data.cocktails);
  return HttpResponse.json(storedMenu);
}

/** The menu fields the editor sends. */
function isMenuUpdate(body: unknown): body is MenuUpdateInput {
  return typeof body === 'object' && body !== null && !Array.isArray(body);
}

function installFakeBackend() {
  received = { menuReads: [], updates: [] };
  answerRead = async () => HttpResponse.json(storedMenu);
  answerUpdate = async (data) => storeUpdate(data);
  server.use(
    http.get('/api/menus/:id', ({ params }) => {
      received.menuReads.push(Number(params.id));
      return answerRead();
    }),
    http.put('/api/menus/:id', async ({ request }) => {
      const body: unknown = await request.json();
      if (!isMenuUpdate(body)) return errorResponse(400, 'Invalid body');
      received.updates.push(body);
      return answerUpdate(body);
    }),
  );
}

/** The first load answers; every refetch then waits forever, so only the editor itself can fix the screen. */
function serveOnlyFirstLoad() {
  answerRead = async () =>
    received.menuReads.length === 1 ? HttpResponse.json(storedMenu) : pendingResponse();
}

function renderPage() {
  window.history.pushState({}, '', '/admin/menus/3');
  return renderWithFeedback(
    <Routes>
      <Route path="/admin/menus/:id" element={<MenuEditPage />} />
    </Routes>,
  );
}

function rowOf(name: string): HTMLElement {
  const row = screen.getByText(name).closest('li');
  if (!row) throw new Error(`No row for ${name}`);
  return row;
}

function sentCocktails(call = 0) {
  return received.updates[call]!.cocktails ?? [];
}

function sentCocktailIds(call = 0) {
  return sentCocktails(call).map((item) => item.cocktailId);
}

beforeEach(() => {
  storedMenu = makeMenu([makeEntry(mojito, 0), makeEntry(negroni, 1)]);
  installFakeBackend();
  mockApiResponse('get', '/api/cocktails', ALL_COCKTAILS);
});

afterEach(clearToasts);

describe('MenuEditPage', () => {
  it('shows the menu info and its cocktails', async () => {
    renderPage();

    expect(await screen.findByText('Mojito')).toBeInTheDocument();
    expect(received.menuReads).toEqual([3]);
    expect(screen.getByDisplayValue('Summer')).toBeInTheDocument();
    expect(screen.getByDisplayValue('summer')).not.toHaveAttribute('readonly');
    expect(screen.getByRole('link', { name: /Back to the list/ })).toHaveAttribute(
      'href',
      '/admin/menus',
    );
  });

  it('saves the section of a cocktail at once, with every cocktail of the menu', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Mojito');

    await user.selectOptions(
      within(rowOf('Negroni')).getByRole('combobox', { name: /^Section of .+$/ }),
      '7',
    );

    await waitFor(() => expect(received.updates).toHaveLength(1));
    expect(sentCocktails()).toEqual([
      { cocktailId: 1, position: 0, isHidden: false, menuSectionId: null },
      { cocktailId: 2, position: 1, isHidden: false, menuSectionId: 7 },
    ]);
    const classicsSection = screen.getByText('Classics', { selector: 'h3' }).closest('section');
    if (!classicsSection) throw new Error('No Classics section');
    expect(within(classicsSection).getByText('Negroni')).toBeInTheDocument();
  });

  it('adds a cocktail at the end of the menu', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Mojito');

    await user.click(screen.getByRole('button', { name: 'Add Cocktail' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('Mojito')).not.toBeInTheDocument();
    await user.click(await within(dialog).findByRole('button', { name: /^Spritz/ }));

    await waitFor(() => expect(received.updates).toHaveLength(1));
    expect(sentCocktailIds()).toEqual([1, 2, 3]);
    expect(screen.getByText('Spritz')).toBeInTheDocument();
  });

  it('marks the cached cocktails stale, as their editor lists their menus (E-66)', async () => {
    const user = userEvent.setup();
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(qk.cocktail(3), buildCocktailDetail({ id: 3 }));
    window.history.pushState({}, '', '/admin/menus/3');
    renderWithFeedback(
      <Routes>
        <Route path="/admin/menus/:id" element={<MenuEditPage />} />
      </Routes>,
      { queryClient },
    );
    await screen.findByText('Mojito');

    await user.click(screen.getByRole('button', { name: 'Add Cocktail' }));
    await user.click(
      await within(await screen.findByRole('dialog')).findByRole('button', { name: /^Spritz/ }),
    );

    await waitFor(() =>
      expect(queryClient.getQueryState(qk.cocktail(3))?.isInvalidated).toBe(true),
    );
  });

  it('removes a cocktail and hides another', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Mojito');

    await user.click(
      within(rowOf('Mojito')).getByRole('button', { name: /^Remove .+ from the menu$/ }),
    );
    await waitFor(() => expect(screen.queryByText('Mojito')).not.toBeInTheDocument());
    await user.click(within(rowOf('Negroni')).getByRole('button', { name: /^Visible, Hide .+$/ }));

    await waitFor(() => expect(received.updates).toHaveLength(2));
    expect(sentCocktails(0)).toEqual([
      { cocktailId: 2, position: 0, isHidden: false, menuSectionId: null },
    ]);
    expect(sentCocktails(1)).toEqual([
      { cocktailId: 2, position: 0, isHidden: true, menuSectionId: null },
    ]);
  });

  it('moves a cocktail down inside its section', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Mojito');

    await user.click(within(rowOf('Mojito')).getByRole('button', { name: /^Move .+ down$/ }));

    await waitFor(() => expect(received.updates).toHaveLength(1));
    expect(sentCocktailIds()).toEqual([2, 1]);
    expect(within(rowOf('Negroni')).getByRole('button', { name: /^Move .+ up$/ })).toBeDisabled();
  });

  it('puts the cocktail back and shows the server error when the save fails', async () => {
    const user = userEvent.setup();
    answerUpdate = async () => errorResponse(400, 'Unknown section');
    serveOnlyFirstLoad();
    renderPage();
    await screen.findByText('Mojito');

    await user.click(
      within(rowOf('Mojito')).getByRole('button', { name: /^Remove .+ from the menu$/ }),
    );

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Unknown section'));
    // The refetch never answers: the editor put the cocktail back by itself.
    expect(screen.getByText('Mojito')).toBeInTheDocument();
  });

  it('sends each change on top of the saved list: never a refused change, never a later one', async () => {
    const user = userEvent.setup();
    storedMenu = makeMenu([makeEntry(mojito, 0), makeEntry(negroni, 1), makeEntry(spritz, 2)]);
    const answers: { resolve: () => void; reject: (message: string) => void }[] = [];
    answerUpdate = (data) =>
      new Promise((resolve) => {
        answers.push({
          resolve: () => resolve(storeUpdate(data)),
          reject: (message) => resolve(errorResponse(500, message)),
        });
      });
    const hiddenFlags = (call: number) => sentCocktails(call).map((item) => item.isHidden);
    renderPage();
    await screen.findByText('Mojito');

    await user.click(within(rowOf('Mojito')).getByRole('button', { name: /^Visible, Hide .+$/ }));
    await user.click(within(rowOf('Negroni')).getByRole('button', { name: /^Visible, Hide .+$/ }));
    await user.click(within(rowOf('Spritz')).getByRole('button', { name: /^Visible, Hide .+$/ }));
    expect(
      within(rowOf('Mojito')).getByRole('button', { name: /^Hidden, Show .+$/ }),
    ).toBeInTheDocument();
    await waitFor(() => expect(received.updates).toHaveLength(1));

    answers[0]!.reject('Boom');
    await waitFor(() => expect(received.updates).toHaveLength(2));
    // Without the refused Mojito change, and without the Spritz change still waiting.
    expect(hiddenFlags(1)).toEqual([false, true, false]);
    // The screen drops the refused change and keeps the ones still waiting.
    expect(
      within(rowOf('Mojito')).getByRole('button', { name: /^Visible, Hide .+$/ }),
    ).toBeInTheDocument();
    expect(
      within(rowOf('Negroni')).getByRole('button', { name: /^Hidden, Show .+$/ }),
    ).toBeInTheDocument();
    expect(
      within(rowOf('Spritz')).getByRole('button', { name: /^Hidden, Show .+$/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Boom');

    answers[1]!.resolve();
    await waitFor(() => expect(received.updates).toHaveLength(3));
    expect(hiddenFlags(2)).toEqual([false, true, true]);
    answers[2]!.resolve();

    await waitFor(() => expect(received.menuReads).toHaveLength(2));
    expect(storedMenu.cocktails?.map((item) => item.isHidden)).toEqual([false, true, true]);
    expect(
      within(rowOf('Mojito')).getByRole('button', { name: /^Visible, Hide .+$/ }),
    ).toBeInTheDocument();
    expect(
      within(rowOf('Negroni')).getByRole('button', { name: /^Hidden, Show .+$/ }),
    ).toBeInTheDocument();
    expect(
      within(rowOf('Spritz')).getByRole('button', { name: /^Hidden, Show .+$/ }),
    ).toBeInTheDocument();
  });

  it('saves the menu info with its button only', async () => {
    const user = userEvent.setup();
    renderPage();
    const name = await screen.findByDisplayValue('Summer');

    await user.clear(name);
    await user.type(name, 'Winter');
    const slug = screen.getByDisplayValue('summer');
    await user.clear(slug);
    await user.type(slug, 'Winter Menu');
    await user.type(screen.getByRole('textbox', { name: 'Description' }), 'Hot drinks');
    await user.click(screen.getByRole('switch', { name: 'Public' }));
    expect(received.updates).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(received.updates).toEqual([
        {
          name: 'Winter',
          slug: 'winter-menu',
          description: 'Hot drinks',
          isPublic: true,
        },
      ]),
    );
  });

  it('saves the menu info once on a double click', async () => {
    renderPage();
    await screen.findByDisplayValue('Summer');
    const save = screen.getByRole('button', { name: 'Save' });

    // Two clicks before React re-renders: the button is not disabled yet.
    fireEvent.click(save);
    fireEvent.click(save);

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Menu updated'));
    expect(received.updates).toHaveLength(1);
  });

  it('links to the preview of an unpublished menu (U25)', async () => {
    renderPage();

    const preview = await screen.findByRole('link', { name: 'Preview' });
    expect(preview).toHaveAttribute('href', '/menu/summer');
    expect(preview).toHaveAttribute(
      'title',
      'Preview: guests cannot see this menu until it is published',
    );
  });

  it('links to the public page of a published menu', async () => {
    storedMenu = { ...storedMenu, isPublic: true };
    renderPage();

    expect(await screen.findByRole('link', { name: '/menu/summer' })).toHaveAttribute(
      'href',
      '/menu/summer',
    );
  });

  it('shows an error with a way back when the menu does not exist', async () => {
    answerRead = async () => errorResponse(404, 'Resource not found');
    renderPage();

    expect(await screen.findByText('This menu does not exist.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(received.menuReads).toEqual([3]);
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Back to the list/ })).toBeInTheDocument();
  });

  it('keeps the section refusal in the dialog when the menu refresh also fails in French', async () => {
    await i18n.changeLanguage('fr');
    const user = userEvent.setup();
    mockApiError('post', '/api/menu-sections/menu/3/sections', 409, 'Nom déjà utilisé');
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Ajouter une section' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByRole('textbox'), 'Tiki');
    answerRead = async () => errorResponse(429, 'Busy');
    await user.click(dialog.getByRole('button', { name: 'Créer' }));
    await dialog.findByText('Nom déjà utilisé');
    expect(screen.getAllByText('Nom déjà utilisé')).toHaveLength(1);
    expect(dialog.getByRole('textbox')).toHaveValue('Tiki');
    expect(dialog.getByRole('button', { name: 'Masquer l’erreur' })).toHaveFocus();
    await user.click(dialog.getByRole('button', { name: 'Annuler' }));
    expect(
      screen.getByText("Impossible d'actualiser cette carte. Votre saisie est conservée."),
    ).toBeInTheDocument();
    answerRead = async () => HttpResponse.json(storedMenu);
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() =>
      expect(screen.queryByText(/Impossible d'actualiser/)).not.toBeInTheDocument(),
    );
    expect(received.menuReads).toEqual([3, 3, 3]);
    expect(received.updates).toEqual([]);
  });

  describe('availability to guests (U24)', () => {
    beforeEach(() => {
      storedMenu = makeMenu([
        makeEntry(mojito, 0),
        makeEntry(negroni, 1),
        { ...makeEntry(spritz, 2), isHidden: true },
      ]);
      mockApiResponse('get', '/api/availability/cocktails', {
        1: buildAvailability({
          cocktailId: 1,
          isAvailable: false,
          maxServings: 0,
          availableToGuests: false,
          ingredients: [buildIngredientAvailability({ name: 'Mint' })],
        }),
        2: buildAvailability({ cocktailId: 2, maxServings: 12 }),
        3: buildAvailability({ cocktailId: 3, offered: false, availableToGuests: false }),
      });
    });

    it('shows on each cocktail what guests get of it, and why, with a link to its recipe', async () => {
      renderPage();
      await screen.findByText('Mojito');

      expect(await within(rowOf('Mojito')).findByText('Unavailable')).toBeInTheDocument();
      expect(within(rowOf('Mojito')).getByRole('link', { name: 'Mint' })).toBeInTheDocument();
      expect(within(rowOf('Negroni')).getByText('12 servings')).toBeInTheDocument();
      expect(within(rowOf('Spritz')).getByText('Withdrawn by you')).toBeInTheDocument();
      expect(within(rowOf('Mojito')).getByRole('link', { name: 'Mojito' })).toHaveAttribute(
        'href',
        '/admin/cocktails/1',
      );
    });

    it('counts at the top the shown cocktails guests cannot order, not the hidden ones', async () => {
      renderPage();

      expect(
        await screen.findByText(
          '1 cocktail of this menu is unavailable to guests: the menu shows it as “Currently unavailable”.',
        ),
      ).toBeInTheDocument();
    });

    it('quotes the label guests read on the public menu, in French too', async () => {
      await i18n.changeLanguage('fr');
      renderPage();

      const summary = await screen.findByText(/^1 cocktail de cette carte est indisponible/);
      expect(summary).toHaveTextContent(
        '1 cocktail de cette carte est indisponible pour les invités : la carte l’affiche « Indisponible pour le moment ».',
      );
      expect(summary).toHaveTextContent(`« ${i18n.t('public.unavailable')} »`);
    });

    it('says nothing when guests can order every shown cocktail', async () => {
      mockApiResponse('get', '/api/availability/cocktails', {
        1: buildAvailability({ cocktailId: 1 }),
        2: buildAvailability({ cocktailId: 2 }),
      });
      renderPage();
      await screen.findByText('Mojito');

      await within(rowOf('Mojito')).findByText('4 servings');
      expect(screen.queryByText(/unavailable to guests/)).not.toBeInTheDocument();
    });

    it('shows what guests would get of each cocktail to add', async () => {
      const user = userEvent.setup();
      storedMenu = makeMenu([makeEntry(negroni, 0)]);
      renderPage();
      await screen.findByText('Negroni');

      await user.click(screen.getByRole('button', { name: 'Add Cocktail' }));
      const dialog = await screen.findByRole('dialog');

      expect(
        await within(dialog).findByRole('button', { name: /^Mojito\s*Unavailable$/ }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole('button', { name: /^Spritz\s*Withdrawn by you$/ }),
      ).toBeInTheDocument();
    });
  });

  it('shows an empty menu', async () => {
    storedMenu = makeMenu([], []);
    renderPage();

    expect(await screen.findByText('No cocktails in this menu yet')).toBeInTheDocument();
    expect(
      screen.getByText('No custom section. Cocktails are shown without grouping.'),
    ).toBeInTheDocument();
  });
});
