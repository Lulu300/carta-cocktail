import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import i18n from '../../i18n';
import { qk } from '../../queries/keys';
import { axe } from '../../test/axe';
import { buildShortage, buildShortageBottle } from '../../test/factories';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { server } from '../../test/msw/server';
import { mockApiError, mockApiResponse } from '../../test/msw/utils';
import { act, createTestQueryClient, screen, waitFor, within } from '../../test/test-utils';
import type { Shortage } from '../../types';
import ShortagesPage from './ShortagesPage';

// Different sizes, a private place, and two cocktails on the same category
const vodka = buildShortage({
  category: { id: 1, name: 'Vodka', desiredStock: 3 },
  totalPercent: 70,
  requiredPercent: 230,
  bottles: [
    buildShortageBottle({
      id: 11,
      name: 'Absolut',
      capacityMl: 1000,
      remainingPercent: 50,
      location: 'Locked cellar',
    }),
    buildShortageBottle({ id: 12, name: 'Zubrowka', capacityMl: 200, remainingPercent: 20 }),
  ],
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
    desiredStock: 1,
  },
  totalPercent: 20,
  requiredPercent: 30,
});
const rum = buildShortage({
  category: { id: 3, name: 'Rum', desiredStock: 2 },
  totalPercent: 0,
  requiredPercent: 130,
  bottles: [],
});

const queryClients = { current: createTestQueryClient() };

/** Opens the page with these shortages, then its shopping list. */
async function openList(shortages: Shortage[] = [vodka, gin], button = 'Shopping list') {
  // Attaches user-event's clipboard to navigator: jsdom has none
  const user = userEvent.setup();
  mockApiResponse('get', '/api/shortages', shortages);
  queryClients.current = createTestQueryClient();
  const view = renderWithFeedback(<ShortagesPage />, { queryClient: queryClients.current });
  await user.click(await screen.findByRole('button', { name: button }));
  return { user, ...view };
}

async function refreshWith(shortages: Shortage[]) {
  mockApiResponse('get', '/api/shortages', shortages);
  await act(() => queryClients.current.invalidateQueries({ queryKey: qk.shortages }));
}

const panel = () => screen.getByRole('region', { name: 'Shopping list (bottles)' });
const checkbox = (name: string) => within(panel()).getByRole('checkbox', { name });
const quantity = (name: string) =>
  within(panel()).getByRole('spinbutton', { name: `Bottles to buy: ${name}` });
const copyButton = () => screen.getByRole('button', { name: 'Copy the list' });
const printButton = () => screen.getByRole('button', { name: 'Print the list' });

/** What replaces the page on paper, null when the browser prints the page itself. */
const printout = () => document.getElementById('shopping-list-print');
const printedTexts = () =>
  [...(printout()?.querySelectorAll('h1, li, p') ?? [])].map((element) => element.textContent);

const NOT_READY =
  'The shopping list is not ready to print. Check it on screen, or close it to print the page.';

/** The page stays off the paper, and the notice alone takes its place: no list, nothing private. */
function expectOnlyNoticePrinted(notice = NOT_READY) {
  expect(printedTexts()).toEqual([notice]);
  expect(printout()?.querySelector('style')).toHaveTextContent(
    'body > :not(#shopping-list-print) { display: none !important; }',
  );
}

const print = vi.fn();

beforeEach(() => {
  // jsdom only logs "not implemented"
  vi.stubGlobal('print', print);
});

afterEach(() => {
  clearToasts();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  print.mockReset();
});

describe('shopping list of the shortages page', () => {
  it('opens and closes from its button, at the keyboard', async () => {
    const { user } = await openList();
    const button = screen.getByRole('button', { name: 'Shopping list' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-controls', panel().id);

    // The panel follows its button: each line, then the actions
    for (const control of [
      checkbox('Vodka'),
      quantity('Vodka'),
      checkbox('Dry gin'),
      quantity('Dry gin'),
      copyButton(),
      printButton(),
    ]) {
      await user.tab();
      expect(control).toHaveFocus();
    }

    button.focus();
    await user.keyboard('{Enter}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: 'Shopping list (bottles)' })).toBeNull();
    // Closed, the browser prints the page itself
    expect(printout()).toBeNull();
  });

  it('has one selected line per category, rounded up to whole bottles', async () => {
    await openList();

    // Two cocktails use vodka: still one line
    expect(within(panel()).getAllByRole('checkbox')).toHaveLength(2);
    expect(checkbox('Vodka')).toBeChecked();
    // 3 - 0.5 - 0.2 whatever the 1000 ml and 200 ml of the bottles
    expect(quantity('Vodka')).toHaveValue(3);
    expect(quantity('Vodka')).toHaveAccessibleDescription('Missing: 2.3 bottles. Suggested: 3.');
    expect(quantity('Dry gin')).toHaveValue(1);
    expect(quantity('Dry gin')).toHaveAccessibleDescription('Missing: 0.8 bottles. Suggested: 1.');
    expect(within(panel()).getByText(/^Quantities are bottle equivalents/)).toBeInTheDocument();
    expect(within(panel()).getByText(/^This list does not change your stock/)).toBeInTheDocument();
  });

  it('copies the adjusted quantities of the selected categories, and nothing private', async () => {
    const { user } = await openList([vodka, gin, rum]);
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();

    await user.clear(quantity('Vodka'));
    await user.type(quantity('Vodka'), '5');
    await user.click(checkbox('Rum'));
    expect(quantity('Rum')).toBeDisabled();
    await user.click(copyButton());

    // The whole text: no bottle, place, level or cocktail
    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      'Shopping list (bottles)\n5 × Vodka\n1 × Dry gin',
    );
    expect(await screen.findByText('List copied')).toBeInTheDocument();
  });

  it('prints the same lines alone', async () => {
    const { user } = await openList([vodka, gin, rum]);
    await user.click(checkbox('Dry gin'));
    await user.click(printButton());

    expect(print).toHaveBeenCalledOnce();
    expect(printedTexts()).toEqual(['Shopping list (bottles)', '3 × Vodka', '2 × Rum']);
    // The list stands outside the page, which its styles hide on paper
    expect(printout()?.parentElement).toBe(document.body);
    // White paper up to its edges, even with the backgrounds printed
    expect(printout()?.querySelector('style')).toHaveTextContent(':root { color-scheme: light; }');
    expect(printout()?.querySelector('style')).toHaveTextContent(
      'body > :not(#shopping-list-print) { display: none !important; }',
    );
  });

  it('only reads the stock', async () => {
    const methods: string[] = [];
    const record = ({ request }: { request: Request }) => methods.push(request.method);
    server.events.on('request:start', record);
    try {
      const { user } = await openList();
      vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
      await user.type(quantity('Vodka'), '0');
      await user.click(copyButton());
      await user.click(printButton());
    } finally {
      server.events.removeListener('request:start', record);
    }

    expect(methods).toEqual(['GET']);
  });

  it('still prints when the browser refuses the copy', async () => {
    const { user } = await openList();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('NotAllowedError'));

    await user.click(copyButton());
    expect(
      await screen.findByText('The list could not be copied. You can print it instead.'),
    ).toBeInTheDocument();

    await user.click(printButton());
    expect(print).toHaveBeenCalledOnce();
    expect(printedTexts()).toEqual(['Shopping list (bottles)', '3 × Vodka', '1 × Dry gin']);
  });

  it('still prints without a clipboard, and says why nothing copies', async () => {
    const { user } = await openList();
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    try {
      // Closed and opened again, now without the clipboard
      const button = screen.getByRole('button', { name: 'Shopping list' });
      await user.click(button);
      await user.click(button);

      expect(screen.queryByRole('button', { name: 'Copy the list' })).toBeNull();
      expect(
        screen.getByText(
          'Your browser only allows copying over HTTPS. You can still print the list.',
        ),
      ).toBeInTheDocument();
      await user.click(printButton());
      expect(print).toHaveBeenCalledOnce();
      expect(printedTexts()).toHaveLength(3);
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('has nothing to copy or print once every category is unchecked', async () => {
    const { user } = await openList([rum]);
    expect(within(panel()).getByRole('status')).toBeEmptyDOMElement();

    await user.click(checkbox('Rum'));

    expect(within(panel()).getByRole('status')).toHaveTextContent(
      'Select at least one category to copy or print the list.',
    );
    expect(copyButton()).toBeDisabled();
    expect(printButton()).toBeDisabled();
    expectOnlyNoticePrinted();

    await user.click(checkbox('Rum'));
    expect(within(panel()).getByRole('status')).toBeEmptyDOMElement();
    expect(printedTexts()).toEqual(['Shopping list (bottles)', '2 × Rum']);
  });

  it.each(['', '0', '1.5', '-2'])('refuses the quantity "%s"', async (typed) => {
    const { user } = await openList();
    await user.clear(quantity('Vodka'));
    if (typed) await user.type(quantity('Vodka'), typed);

    expect(quantity('Vodka')).toBeInvalid();
    expect(quantity('Vodka')).toHaveAccessibleDescription(
      /Enter a whole number of 1 or more, or uncheck the category\.$/,
    );
    expect(copyButton()).toBeDisabled();
    expect(printButton()).toBeDisabled();
    expect(within(panel()).getByRole('status')).toHaveTextContent(
      'Quantity to correct: Vodka. Until then, the list cannot be copied or printed.',
    );
    expectOnlyNoticePrinted();

    // Unchecked, the line no longer blocks the others
    await user.click(checkbox('Vodka'));
    expect(quantity('Vodka')).toBeValid();
    expect(within(panel()).getByRole('status')).toBeEmptyDOMElement();
    expect(printedTexts()).toEqual(['Shopping list (bottles)', '1 × Dry gin']);
  });

  it('prints the list again once the quantity is corrected', async () => {
    const { user } = await openList();
    await user.clear(quantity('Vodka'));
    await user.clear(quantity('Dry gin'));
    expect(within(panel()).getByRole('status')).toHaveTextContent(
      'Quantity to correct: Vodka, Dry gin.',
    );
    await user.type(quantity('Vodka'), '4');
    expectOnlyNoticePrinted();

    await user.type(quantity('Dry gin'), '2');
    expect(within(panel()).getByRole('status')).toBeEmptyDOMElement();
    expect(printButton()).toBeEnabled();
    expect(printedTexts()).toEqual(['Shopping list (bottles)', '4 × Vodka', '2 × Dry gin']);
  });

  it('leaves the usual print of the page once closed, even with an invalid quantity', async () => {
    const { user } = await openList();
    await user.clear(quantity('Vodka'));
    expectOnlyNoticePrinted();
    const button = screen.getByRole('button', { name: 'Shopping list' });

    await user.click(button);
    expect(printout()).toBeNull();

    // Still invalid when opened again: protected at once
    await user.click(button);
    expect(quantity('Vodka')).toBeInvalid();
    expectOnlyNoticePrinted();
  });

  describe('after a refresh of the stock', () => {
    it('keeps each choice on its category, and updates the other suggestions', async () => {
      const { user } = await openList([vodka, gin]);
      await user.clear(quantity('Vodka'));
      await user.type(quantity('Vodka'), '6');

      // Rum takes the first place of the list, and more gin is missing
      await refreshWith([
        rum,
        { ...gin, category: { ...gin.category, desiredStock: 4 } },
        { ...vodka, totalPercent: 170 },
      ]);

      await waitFor(() => expect(checkbox('Rum')).toBeChecked());
      expect(quantity('Rum')).toHaveValue(2);
      expect(quantity('Dry gin')).toHaveValue(4);
      expect(quantity('Vodka')).toHaveValue(6);
      expect(quantity('Vodka')).toHaveAccessibleDescription('Missing: 1.3 bottles. Suggested: 2.');
    });

    it('drops a category whose alert is over or turned off, with its choice', async () => {
      const { user } = await openList([vodka, gin]);
      await user.clear(quantity('Vodka'));
      await user.type(quantity('Vodka'), '6');
      await user.click(checkbox('Dry gin'));

      // The server no longer lists them
      await refreshWith([rum]);
      await waitFor(() => expect(printedTexts()).toEqual(['Shopping list (bottles)', '2 × Rum']));

      await refreshWith([rum, vodka, gin]);
      await waitFor(() => expect(quantity('Vodka')).toHaveValue(3));
      expect(checkbox('Dry gin')).toBeChecked();
    });

    it('still replaces the page on paper when the selected category is gone', async () => {
      const { user } = await openList([vodka, gin]);
      await user.click(checkbox('Dry gin'));

      await refreshWith([gin]);

      await waitFor(expectOnlyNoticePrinted);
      expect(within(panel()).getByRole('status')).toHaveTextContent('Select at least one category');
    });

    it('prints the list again when the invalid category is gone', async () => {
      const { user } = await openList([vodka, gin]);
      await user.clear(quantity('Vodka'));
      expectOnlyNoticePrinted();

      await refreshWith([gin]);

      await waitFor(() =>
        expect(printedTexts()).toEqual(['Shopping list (bottles)', '1 × Dry gin']),
      );
    });

    it('goes back to the usual print when nothing is short any more', async () => {
      const { user } = await openList([vodka]);
      await user.clear(quantity('Vodka'));

      await refreshWith([]);

      expect(await screen.findByText('All stock levels are sufficient!')).toBeInTheDocument();
      expect(printout()).toBeNull();
      expect(screen.queryByText(/Locked cellar/)).toBeNull();
    });

    it('keeps an invalid quantity off the paper when the refresh fails', async () => {
      const { user } = await openList();
      await user.clear(quantity('Vodka'));

      mockApiError('get', '/api/shortages', 500, 'Database unavailable');
      await act(() => queryClients.current.invalidateQueries({ queryKey: qk.shortages }));

      expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
      expectOnlyNoticePrinted();
    });

    it('keeps the list in progress when the refresh fails', async () => {
      const { user } = await openList();
      await user.clear(quantity('Vodka'));
      await user.type(quantity('Vodka'), '6');

      mockApiError('get', '/api/shortages', 500, 'Database unavailable');
      await act(() => queryClients.current.invalidateQueries({ queryKey: qk.shortages }));

      expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
      expect(quantity('Vodka')).toHaveValue(6);
      expect(printedTexts()).toEqual(['Shopping list (bottles)', '6 × Vodka', '1 × Dry gin']);
    });
  });

  it('is not offered when nothing is short', async () => {
    mockApiResponse('get', '/api/shortages', []);
    renderWithFeedback(<ShortagesPage />);

    expect(await screen.findByText('All stock levels are sufficient!')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Shopping list' })).toBeNull();
  });

  it('has no accessibility violation, with an invalid line and an unchecked one', async () => {
    const { user, container } = await openList();
    await user.clear(quantity('Vodka'));
    await user.click(checkbox('Dry gin'));

    expect(await axe(container)).toHaveNoViolations();
  });

  it('is written in French, with the French names', async () => {
    await i18n.changeLanguage('fr');
    const { user } = await openList([vodka, gin], 'Liste des courses');
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const region = screen.getByRole('region', { name: 'Liste des courses (bouteilles)' });

    expect(
      within(region).getByRole('spinbutton', { name: 'Bouteilles à acheter : Gin sec' }),
    ).toHaveAccessibleDescription('Il manque 0,8 bouteille. Suggestion : 1.');
    expect(
      within(region).getByRole('spinbutton', { name: 'Bouteilles à acheter : Vodka' }),
    ).toHaveAccessibleDescription('Il manque 2,3 bouteilles. Suggestion : 3.');

    await user.click(within(region).getByRole('button', { name: 'Copier la liste' }));
    const lines = ['Liste des courses (bouteilles)', '3 × Vodka', '1 × Gin sec'];
    expect(writeText).toHaveBeenCalledExactlyOnceWith(lines.join('\n'));
    expect(await screen.findByText('Liste copiée')).toBeInTheDocument();

    await user.click(within(region).getByRole('button', { name: 'Imprimer la liste' }));
    expect(print).toHaveBeenCalledOnce();
    expect(printedTexts()).toEqual(lines);
  });

  it('explains an invalid quantity in French, on screen and on paper', async () => {
    await i18n.changeLanguage('fr');
    const { user } = await openList([vodka, gin], 'Liste des courses');
    const region = screen.getByRole('region', { name: 'Liste des courses (bouteilles)' });

    await user.clear(
      within(region).getByRole('spinbutton', { name: 'Bouteilles à acheter : Gin sec' }),
    );

    expect(within(region).getByRole('status')).toHaveTextContent(
      'Quantité à corriger : Gin sec. En attendant, la liste ne peut être ni copiée ni imprimée.',
    );
    expectOnlyNoticePrinted(
      "La liste des courses n'est pas prête à être imprimée. Vérifiez-la à l'écran ou fermez-la pour imprimer la page.",
    );
  });
});
