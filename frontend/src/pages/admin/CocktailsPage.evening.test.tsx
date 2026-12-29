import { afterEach, describe, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import i18n from '../../i18n';
import { axe } from '../../test/axe';
import { buildCocktail } from '../../test/factories';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import {
  captureRequest,
  holdApiResponse,
  mockApiError,
  mockApiResponse,
  mockNetworkError,
} from '../../test/msw/utils';
import { screen, within } from '../../test/test-utils';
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
  glasses: 'Verres de',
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
  await i18n.changeLanguage(text.language);
  const user = userEvent.setup();
  mockApiResponse('get', '/api/cocktails', [
    buildCocktail({ id: 1, name: 'Daiquiri' }),
    buildCocktail({ id: 2, name: 'Mojito' }),
    buildCocktail({ id: 3, name: 'Negroni' }),
  ]);
  mockApiResponse('get', '/api/availability/cocktails', {});
  renderWithFeedback(<CocktailsPage />);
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
  return { user, dialog, form, first, second, submit };
}

describe('Evening simulation', () => {
  afterEach(clearToasts);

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
    expect(sent.count()).toBe(0);
    await user.clear(first);
    await user.type(first, '999');
    await user.click(submit);
    expect(await form.findByText('A selected cocktail no longer exists.')).toBeVisible();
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

  it('discards an in-flight response when the counts change and clears results on close', async () => {
    const { user, form, first, submit } = await openPlanner();
    const release = holdApiResponse('post', endpoint, covered);
    await user.click(submit);
    expect(submit).toBeDisabled();
    await user.clear(first);
    await user.type(first, '4');
    release();
    mockApiResponse('post', endpoint, shortage);
    await user.click(submit);
    expect(await form.findByText(english.gap)).toBeVisible();
    expect(form.queryByText(english.covered)).toBeNull();
    await user.click(form.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Set glass counts (2)' }));
    expect(screen.queryByText(english.gap)).toBeNull();
    expect(screen.getByRole('spinbutton', { name: 'Glasses of Daiquiri' })).toHaveValue(4);
  });
});
