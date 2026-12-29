import { afterEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import i18n from '../../i18n';
import { axe } from '../../test/axe';
import { buildCocktail } from '../../test/factories';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { server } from '../../test/msw/server';
import {
  captureRequest,
  errorResponse,
  holdApiResponse,
  mockApiError,
  mockApiResponse,
  mockNetworkError,
  readJsonObject,
} from '../../test/msw/utils';
import {
  act,
  createTestQueryClient,
  fireEvent,
  screen,
  waitFor,
  within,
} from '../../test/test-utils';
import type { EveningSimulation } from '../../types';
import CocktailsPage from './CocktailsPage';

const endpoint = '/api/availability/evening';
const bottle = {
  name: 'Reserva',
  nameTranslations: null,
  sourceType: 'BOTTLE',
  sourceId: 7,
  requiredMl: 320,
  availableMl: 300,
  missingMl: 20,
} as const;
const shortage: EveningSimulation = { feasible: false, volumes: [bottle], checks: [] };
const covered: EveningSimulation = {
  feasible: true,
  volumes: [{ ...bottle, requiredMl: 270, missingMl: 0 }],
  checks: [],
};
const uncertain: EveningSimulation = {
  feasible: false,
  volumes: [
    { ...bottle, requiredMl: 30, availableMl: 30, missingMl: 0 },
    {
      ...bottle,
      sourceType: 'CATEGORY',
      name: 'Rum',
      nameTranslations: { en: 'Rum', fr: 'Rhum' },
      requiredMl: 60,
      availableMl: 60,
      missingMl: 0,
    },
  ],
  checks: [
    {
      cocktailId: 2,
      cocktailIngredientId: 8,
      name: 'Lime',
      nameTranslations: { en: 'Lime', fr: 'Citron vert' },
      quantity: 1.5,
      unit: 'pc',
      reason: 'ingredient',
    },
    {
      cocktailId: 1,
      cocktailIngredientId: 9,
      bottleId: 7,
      name: 'Reserva',
      nameTranslations: null,
      quantity: 3,
      unit: 'g',
      reason: 'unmeasured',
    },
    {
      cocktailId: 1,
      cocktailIngredientId: 10,
      name: '',
      nameTranslations: null,
      quantity: 4,
      unit: 'cl',
      reason: 'unknownSource',
    },
  ],
};

const english = {
  language: 'en',
  title: 'Plan an evening',
  choose: 'Set glass counts',
  glasses: 'Glasses of',
  submit: 'Check stock',
  invalid: 'Whole number from 1 to 999',
  total: '320 ml needed · 300 ml in stock',
  gap: '20 ml short',
  covered: 'You have enough stock for the evening.',
  warning: 'Check these ingredients before confirming the evening.',
  category: 'Category · Rum',
  ingredient: 'Mojito · Lime 1.5 pc · Stock quantity is not tracked',
  unit: 'Daiquiri · Reserva 3 g · Cannot calculate the volume in ml',
  orphan: 'Daiquiri · 4 cl · Ingredient could not be identified',
};
const french = {
  language: 'fr',
  title: 'Simuler une soirée',
  choose: 'Choisir les quantités',
  glasses: 'Verres pour',
  submit: 'Vérifier le stock',
  invalid: 'Nombre entier de 1 à 999',
  total: '320 ml nécessaires · 300 ml en stock',
  gap: 'Il manque 20 ml',
  covered: 'Le stock suffit pour la soirée.',
  warning: 'Vérifiez ces ingrédients avant de confirmer la soirée.',
  category: 'Catégorie · Rhum',
  ingredient: 'Mojito · Citron vert 1,5 pc · Quantité en stock non suivie',
  unit: 'Daiquiri · Reserva 3 g · Volume en ml impossible à calculer',
  orphan: 'Daiquiri · 4 cl · Ingrédient non identifié',
};

async function openPlanner(text = english) {
  const queryClient = createTestQueryClient();
  await i18n.changeLanguage(text.language);
  const user = userEvent.setup();
  mockApiResponse('get', '/api/cocktails', [
    buildCocktail({ id: 1, name: 'Daiquiri' }),
    buildCocktail({ id: 2, name: 'Mojito' }),
    buildCocktail({ id: 3, name: 'Negroni' }),
  ]);
  mockApiResponse('get', '/api/availability/cocktails', {});
  renderWithFeedback(<CocktailsPage />, { queryClient });
  await user.click(screen.getByRole('button', { name: text.title }));
  expect(screen.getByRole('button', { name: `${text.choose} (0)` })).toBeDisabled();
  await user.click(await screen.findByRole('checkbox', { name: 'Mojito' }));
  await user.click(screen.getByRole('checkbox', { name: 'Daiquiri' }));
  await user.click(screen.getByRole('button', { name: `${text.choose} (2)` }));
  const dialog = screen.getByRole('dialog', { name: text.title });
  const form = within(dialog);
  expect(form.getAllByRole('spinbutton')).toHaveLength(2);
  const first = form.getByRole('spinbutton', { name: `${text.glasses} Daiquiri` });
  const second = form.getByRole('spinbutton', { name: `${text.glasses} Mojito` });
  const submit = form.getByRole('button', { name: text.submit });
  return { user, dialog, form, first, second, submit, queryClient };
}

describe('Evening simulation', () => {
  afterEach(clearToasts);

  it('moves keyboard focus to the selection and then to the glass count trigger', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/cocktails', [buildCocktail({ id: 1, name: 'Aurora' })]);
    mockApiResponse('get', '/api/availability/cocktails', {});
    renderWithFeedback(<CocktailsPage />);
    await screen.findByText('Aurora');
    screen.getByRole('button', { name: english.title }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('checkbox', { name: 'Select all' })).toHaveFocus();
    await user.keyboard(' ');
    await user.tab();
    expect(screen.getByRole('button', { name: 'Set glass counts (1)' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('spinbutton', { name: 'Glasses of Aurora' })).toHaveValue(1);
  });

  it('keeps focus and submits once while waiting, including a direct form submit', async () => {
    const { user, second, submit, form } = await openPlanner();
    const release = holdApiResponse('post', endpoint, covered);
    const requests = captureRequest('post', endpoint);
    await user.click(second);
    await user.tab();
    expect(submit).toHaveFocus();
    await user.keyboard('{Enter}');
    await requests.body;
    expect(submit).toBeEnabled();
    expect(submit).toHaveAttribute('aria-busy', 'true');
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    expect(submit).toHaveFocus();
    await user.keyboard('{Enter} ');
    const element = submit.closest('form');
    if (!element) throw new Error('Missing evening form');
    fireEvent.submit(element);
    release();
    expect(await form.findByText(english.covered)).toBeVisible();
    expect(requests.count()).toBe(1);
    expect(submit).toHaveFocus();
    expect(submit).not.toHaveAttribute('aria-busy');
    expect(submit).not.toHaveAttribute('aria-disabled');
    mockApiResponse('post', endpoint, shortage);
    await user.keyboard('{Enter}');
    expect(await form.findByText(english.gap)).toBeVisible();
  });

  it('ignores a second submit before the pending state has rendered', async () => {
    const { submit, form } = await openPlanner();
    const release = holdApiResponse('post', endpoint, covered);
    const requests = captureRequest('post', endpoint);
    const element = submit.closest('form');
    if (!element) throw new Error('Missing evening form');
    fireEvent.submit(element);
    fireEvent.submit(element);
    await requests.body;
    release();
    expect(await form.findByText(english.covered)).toBeVisible();
    expect(requests.count()).toBe(1);
  });

  it.each([200, 404])(
    'preserves a field focused during a pending request on HTTP %i',
    async (status) => {
      const { user, form, second, submit } = await openPlanner();
      const failure = 'A selected cocktail no longer exists.';
      const release = holdApiResponse(
        'post',
        endpoint,
        status === 200 ? covered : { error: failure },
        status,
      );
      await user.click(submit);
      await user.tab({ shift: true });
      expect(second).toHaveFocus();
      release();
      expect(await form.findByText(status === 200 ? english.covered : failure)).toBeVisible();
      expect(second).toHaveFocus();
    },
  );

  it.each([english, french])(
    'updates counts, shortages and unresolved lines in $language',
    async (text) => {
      const { user, dialog, form, first, second, submit } = await openPlanner(text);
      expect(first).toHaveValue(1);
      expect(second).toHaveValue(1);
      mockApiResponse('post', endpoint, shortage);
      const sent = captureRequest('post', endpoint);
      await user.clear(first);
      await user.type(first, '4');
      await user.clear(second);
      await user.type(second, '3');
      expect(sent.count()).toBe(0);
      await user.click(submit);
      expect(await form.findByText(text.gap)).toBeVisible();
      expect(form.getByText(text.total)).toBeVisible();
      expect(await sent.body).toEqual({
        recipes: [
          { cocktailId: 1, glasses: 4 },
          { cocktailId: 2, glasses: 3 },
        ],
      });

      await user.clear(first);
      expect(form.queryByText(text.gap)).toBeNull();
      expect(first).toHaveAccessibleDescription(text.invalid);
      expect(submit).toBeDisabled();
      await user.type(first, '3');
      mockApiResponse('post', endpoint, covered);
      const updated = captureRequest('post', endpoint);
      await user.click(submit);
      expect(await form.findByText(text.covered)).toBeVisible();
      expect(await updated.body).toEqual({
        recipes: [
          { cocktailId: 1, glasses: 3 },
          { cocktailId: 2, glasses: 3 },
        ],
      });

      mockApiResponse('post', endpoint, uncertain);
      await user.click(submit);
      expect(await form.findByText(text.warning)).toBeVisible();
      expect(form.queryByText(text.covered)).toBeNull();
      expect(form.getByText(text.category)).toBeVisible();
      const status = form.getByRole('status');
      expect(status).toHaveTextContent(text.ingredient);
      expect(status).toHaveTextContent(text.unit);
      expect(status).toHaveTextContent(text.orphan);
      expect(await axe(dialog)).toHaveNoViolations();
    },
  );

  it('blocks invalid counts, allows 999 and keeps the inputs after a refusal', async () => {
    const { user, form, first, submit } = await openPlanner();
    mockApiError('post', endpoint, 404, 'A selected cocktail no longer exists.');
    const sent = captureRequest('post', endpoint);
    for (const invalid of ['0', '-1', '1.5', '1000']) {
      await user.clear(first);
      await user.type(first, invalid);
      expect(submit).toBeDisabled();
      expect(first).toBeInvalid();
      await user.keyboard('{Enter}');
    }
    const element = submit.closest('form');
    if (!element) throw new Error('Missing evening form');
    fireEvent.submit(element);
    expect(sent.count()).toBe(0);
    await user.clear(first);
    await user.type(first, '999');
    await user.click(submit);
    expect(await form.findByText('A selected cocktail no longer exists.')).toBeVisible();
    expect(sent.count()).toBe(1);
    expect(form.getByRole('button', { name: 'Dismiss error' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(submit).toHaveFocus();
    expect(first).toHaveValue(999);
    expect(submit).toBeEnabled();
  });

  it('shows a translated network error and can retry with the same selection', async () => {
    const { user, form, submit } = await openPlanner(french);
    mockNetworkError('post', endpoint);
    await user.click(submit);
    expect(
      await form.findByText('Le serveur ne répond pas, réessayez dans un instant.'),
    ).toBeVisible();
    const empty: EveningSimulation = {
      ...shortage,
      checks: [{ cocktailId: 2, reason: 'emptyRecipe' }],
    };
    mockApiResponse('post', endpoint, empty);
    await user.click(submit);
    expect(await form.findByText(french.warning)).toBeVisible();
    expect(form.getByRole('status')).toHaveTextContent('Mojito · Recette sans ingrédients');
    expect(form.getByText(french.gap)).toBeVisible();
  });

  it.each([
    [200, false],
    [200, true],
    [404, false],
    [404, true],
  ] as const)(
    'keeps a retry returning %i with a same-turn stale dismissal: %s',
    async (status, dismiss) => {
      const { user, form, first, second, submit, queryClient } = await openPlanner();
      const element = submit.closest('form');
      if (!element) throw new Error('Missing evening form');
      const posts: Record<string, unknown>[] = [];
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        http.post(endpoint, async ({ request }) => {
          posts.push(await readJsonObject(request));
          if (posts.length === 1) return errorResponse(404, 'First refusal');
          if (posts.length === 2) {
            await held;
            if (status === 404) return errorResponse(404, 'Second refusal');
            return HttpResponse.json(shortage);
          }
          return HttpResponse.json(covered);
        }),
      );
      const mutations = () =>
        queryClient
          .getMutationCache()
          .getAll()
          .map(({ state }) => state.status);
      const drain = () => waitFor(() => expect(queryClient.isMutating()).toBe(0));
      const plan = {
        recipes: [
          { cocktailId: 1, glasses: 4 },
          { cocktailId: 2, glasses: 3 },
        ],
      };
      await user.clear(first);
      await user.type(first, '4');
      await user.clear(second);
      await user.type(second, '3');
      await user.click(submit);
      await form.findByText('First refusal');
      const oldDismiss = form.getByRole('button', { name: 'Dismiss error' });
      first.focus();
      // Both events reach the current form before React replaces its first error.
      act(() => {
        expect(fireEvent.submit(element)).toBe(false);
        expect(oldDismiss).toBeInTheDocument();
        if (dismiss) fireEvent.click(oldDismiss);
        expect(dismiss ? submit : first).toHaveFocus();
      });
      await waitFor(() => expect(posts).toHaveLength(2));
      fireEvent.submit(element);
      expect(mutations()).toEqual(['error', 'pending']);
      expect.soft(submit).toHaveAttribute('aria-busy', 'true');
      release();
      await drain();
      const result = status === 200 ? 'success' : 'error';
      expect(mutations()).toEqual(['error', result]);
      expect(posts).toEqual([plan, plan]);
      expect(first).toHaveValue(4);
      expect(second).toHaveValue(3);
      expect
        .soft(form.getByRole(status === 200 ? 'status' : 'alert'))
        .toHaveTextContent(status === 200 ? english.gap : 'Second refusal');
      expect(form.queryByText('First refusal')).toBeNull();
      await user.click(submit);
      await drain();
      expect.soft(mutations()).toEqual(['error', result, 'success']);
      expect.soft(posts).toHaveLength(3);
      expect(await form.findByText(english.covered)).toBeVisible();
      expect(posts[2]).toEqual(plan);
    },
  );

  it('ignores a response that arrives after the new counts were checked', async () => {
    const { user, form, first, submit, queryClient } = await openPlanner();
    const release = holdApiResponse('post', endpoint, covered);
    await user.click(submit);
    expect(submit).toHaveAttribute('aria-busy', 'true');
    await user.clear(first);
    await user.type(first, '4');
    mockApiResponse('post', endpoint, shortage);
    await user.click(submit);
    expect(await form.findByText(english.gap)).toBeVisible();
    expect(queryClient.isMutating()).toBe(1);
    release();
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    expect(form.getByText(english.gap)).toBeVisible();
    expect(form.queryByText(english.covered)).toBeNull();
    await user.click(form.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Set glass counts (2)' }));
    expect(screen.queryByText(english.gap)).toBeNull();
    expect(screen.getByRole('spinbutton', { name: 'Glasses of Daiquiri' })).toHaveValue(4);
  });

  it.each([200, 404])(
    'keeps the reopened calculation locked when an earlier HTTP %i response arrives',
    async (status) => {
      const { user, form, submit, queryClient } = await openPlanner();
      const releaseFirst = holdApiResponse(
        'post',
        endpoint,
        status === 200 ? covered : { error: 'First refusal' },
        status,
      );
      const firstPost = captureRequest('post', endpoint);
      await user.click(submit);
      await firstPost.body;
      await user.click(form.getByRole('button', { name: 'Close' }));
      await user.click(screen.getByRole('button', { name: 'Set glass counts (2)' }));
      const retry = form.getByRole('button', { name: english.submit });
      const releaseSecond = holdApiResponse('post', endpoint, shortage);
      const secondPost = captureRequest('post', endpoint);
      await user.click(retry);
      await secondPost.body;
      expect(queryClient.isMutating()).toBe(2);
      releaseFirst();
      await waitFor(() => expect(queryClient.isMutating()).toBe(1));
      expect(retry).toHaveFocus();
      expect(retry).toHaveAttribute('aria-busy', 'true');
      expect(form.getByRole('alert')).toBeEmptyDOMElement();
      const element = retry.closest('form');
      if (!element) throw new Error('Missing evening form');
      fireEvent.submit(element);
      releaseSecond();
      expect(await form.findByText(english.gap)).toBeVisible();
      await waitFor(() => expect(queryClient.isMutating()).toBe(0));
      expect(queryClient.getMutationCache().getAll()).toHaveLength(2);
      expect(firstPost.count()).toBe(1);
      expect(secondPost.count()).toBe(1);
    },
  );

  it.each([200, 404])(
    'detaches a pending HTTP %i response when reopening with a different selection',
    async (status) => {
      const { user, form, submit, queryClient } = await openPlanner();
      const release = holdApiResponse(
        'post',
        endpoint,
        status === 200 ? covered : { error: 'No longer available' },
        status,
      );
      await user.click(submit);
      expect(submit).toHaveAttribute('aria-busy', 'true');
      await user.click(form.getByRole('button', { name: 'Close' }));
      await user.click(screen.getByRole('checkbox', { name: 'Mojito' }));
      await user.click(screen.getByRole('checkbox', { name: 'Negroni' }));
      await user.click(screen.getByRole('button', { name: 'Set glass counts (2)' }));
      const negroni = form.getByRole('spinbutton', { name: 'Glasses of Negroni' });
      expect(negroni).toHaveValue(1);
      await user.click(negroni);
      release();
      await waitFor(() => expect(queryClient.isMutating()).toBe(0));
      expect(form.getByRole('status')).toBeEmptyDOMElement();
      expect(form.getByRole('alert')).toBeEmptyDOMElement();
      expect(negroni).toHaveFocus();
    },
  );

  it('uses the same ids for namesakes in the grid, list, counts and checks', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/cocktails', [
      buildCocktail({ id: 42, name: 'Sour', description: 'Original' }),
      buildCocktail({ id: 16, name: 'Sour', description: 'Twist' }),
    ]);
    mockApiResponse('get', '/api/availability/cocktails', {});
    renderWithFeedback(<CocktailsPage />);
    await screen.findByText('Original');
    const click = (name: string) => user.click(screen.getByRole('button', { name }));
    await click('Plan an evening');
    expect(screen.getByRole('heading', { name: 'Sour #42' })).toBeVisible();
    await user.click(screen.getByRole('checkbox', { name: 'Sour #42' }));
    await click('List view');
    const search = screen.getByPlaceholderText('Search...');
    await user.type(search, 'Twist');
    expect(screen.getByRole('heading', { name: 'Sour #16' })).toBeVisible();
    await user.click(screen.getByRole('checkbox', { name: 'Sour #16' }));
    await click('Set glass counts (2)');
    for (const [id, count] of [
      [42, 4],
      [16, 3],
    ]) {
      const field = screen.getByRole('spinbutton', { name: 'Glasses of Sour #' + id });
      await user.clear(field);
      await user.type(field, String(count));
    }
    const result: EveningSimulation = {
      feasible: false,
      volumes: [],
      checks: [
        {
          cocktailId: 16,
          cocktailIngredientId: 5,
          quantity: 3,
          unit: 'cl',
          name: '',
          nameTranslations: null,
          reason: 'unknownSource',
        },
      ],
    };
    mockApiResponse('post', endpoint, result);
    const sent = captureRequest('post', endpoint);
    await click(english.submit);
    expect(await sent.body).toEqual({
      recipes: [
        { cocktailId: 42, glasses: 4 },
        { cocktailId: 16, glasses: 3 },
      ],
    });
    await screen.findByText(english.warning);
    const status = within(screen.getByRole('dialog')).getByRole('status');
    expect(status).toHaveTextContent('Sour #16 · 3 cl');
    expect(status).not.toHaveTextContent('Sour #42');
  });

  it('keeps literal recipe and bottle names distinct from generated markers', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/cocktails', [
      buildCocktail({ id: 1, name: 'Sour' }),
      buildCocktail({ id: 2, name: 'Sour' }),
      buildCocktail({ id: 3, name: 'Sour #1' }),
    ]);
    mockApiResponse('get', '/api/availability/cocktails', {});
    renderWithFeedback(<CocktailsPage />);
    await screen.findByText('Sour #1');
    const click = (name: string) => user.click(screen.getByRole('button', { name }));
    await click(english.title);
    const labels = ['Sour #1', 'Sour #2', 'Sour #1 #3'];
    for (const name of labels) {
      expect(screen.getByRole('heading', { name })).toBeVisible();
      await user.click(screen.getByRole('checkbox', { name }));
    }
    await click('Set glass counts (3)');
    for (const name of labels)
      expect(screen.getByRole('spinbutton', { name: 'Glasses of ' + name })).toHaveValue(1);
    const result: EveningSimulation = {
      feasible: false,
      volumes: [
        bottle,
        { ...bottle, sourceId: 17 },
        { ...bottle, sourceId: 29, name: 'Reserva #7' },
      ],
      checks: [
        {
          cocktailId: 3,
          cocktailIngredientId: 15,
          reason: 'unmeasured',
          bottleId: 29,
          name: 'Reserva #7',
          nameTranslations: null,
          quantity: 1,
          unit: 'g',
        },
      ],
    };
    mockApiResponse('post', endpoint, result);
    await click(english.submit);
    await screen.findByText(english.warning);
    const status = within(screen.getByRole('dialog')).getByRole('status');
    expect(status).toHaveTextContent('Sour #1 #3 · Reserva #7 #29 1 g');
    for (const name of ['Reserva #7', 'Reserva #17', 'Reserva #7 #29'])
      expect(within(status).getByText('Bottle · ' + name)).toBeVisible();
  });

  it('distinguishes namesake bottles by id in both volumes and checks', async () => {
    const { user, form, submit } = await openPlanner();
    const result: EveningSimulation = {
      feasible: false,
      volumes: [bottle, { ...bottle, sourceId: 17, availableMl: 310, missingMl: 10 }],
      checks: [
        {
          cocktailId: 2,
          cocktailIngredientId: 15,
          name: 'Reserva',
          nameTranslations: null,
          quantity: 1,
          unit: 'g',
          reason: 'unmeasured',
          bottleId: 17,
        },
      ],
    };
    mockApiResponse('post', endpoint, result);
    await user.click(submit);
    await form.findByText(english.gap);
    const status = form.getByRole('status');
    expect(status).toHaveTextContent('Bottle · Reserva #7');
    expect(status).toHaveTextContent('Bottle · Reserva #17');
    expect(status).toHaveTextContent('Mojito · Reserva #17 1 g');
  });

  it.each([
    [english, 'Mint 1 leaf'],
    [french, 'Menthe 1 feuille'],
  ] as const)('localizes a leaf in $language', async (text, expected) => {
    const { user, form, submit } = await openPlanner(text);
    const result: EveningSimulation = {
      feasible: false,
      volumes: [],
      checks: [
        {
          cocktailId: 1,
          cocktailIngredientId: 11,
          quantity: 1,
          unit: 'feuille',
          abbreviationTranslations: { en: 'leaf', fr: 'feuille' },
          name: 'Menthe',
          nameTranslations: { en: 'Mint', fr: 'Menthe' },
          reason: 'ingredient',
        },
      ],
    };
    mockApiResponse('post', endpoint, result);
    await user.click(submit);
    await form.findByText(text.warning);
    expect(form.getByRole('status')).toHaveTextContent(expected);
  });

  it('distinguishes required and available quantities for a tiny shortfall', async () => {
    const { user, form, submit } = await openPlanner(french);
    mockApiResponse('post', endpoint, {
      ...shortage,
      volumes: [{ ...bottle, requiredMl: 30.0004, availableMl: 30, missingMl: 0.0004 }],
    });
    await user.click(submit);
    await form.findByText('Il manque 0,0004 ml');
    expect(form.getByRole('status')).toHaveTextContent('30,0004 ml nécessaires · 30 ml en stock');
  });
});
