import { afterEach, describe, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import i18n from '../../i18n';
import {
  buildCategoryListItem,
  buildCategoryType,
  buildIngredientListItem,
  buildUnitListItem,
} from '../../test/factories';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { mockApiResponse } from '../../test/msw/utils';
import { act, screen } from '../../test/test-utils';
import CategoriesPage from './CategoriesPage';
import IngredientsPage from './IngredientsPage';
import UnitsPage from './UnitsPage';

afterEach(clearToasts);

const cream = { name: 'Crème', nameTranslations: { fr: 'Crème', en: 'Whipped cream' } };
const zest = { name: 'Zeste', nameTranslations: { fr: 'Zeste', en: 'Peel' } };

describe.each([
  {
    resource: 'categories',
    Page: CategoriesPage,
    rows: [buildCategoryListItem(cream), buildCategoryListItem(zest)],
  },
  {
    resource: 'ingredients',
    Page: IngredientsPage,
    rows: [buildIngredientListItem(cream), buildIngredientListItem(zest)],
  },
  {
    resource: 'units',
    Page: UnitsPage,
    rows: [
      buildUnitListItem({ ...cream, abbreviation: 'c.à.s.' }),
      buildUnitListItem({ ...zest, abbreviation: 'z' }),
    ],
  },
])('localized $resource', ({ resource, Page, rows }) => {
  async function openList() {
    mockApiResponse('get', '/api/' + resource, rows);
    renderWithFeedback(<Page />);
    await screen.findByText('Whipped cream');
    return userEvent.setup();
  }

  it('sorts the displayed names again on a language change', async () => {
    const user = await openList();
    if (resource !== 'ingredients') await user.click(screen.getByRole('button', { name: 'Name' }));
    const names = () =>
      screen.getAllByText(/^(Peel|Whipped cream|Crème|Zeste)$/).map((node) => node.textContent);
    expect(names()).toEqual(['Peel', 'Whipped cream']);
    await act(() => i18n.changeLanguage('fr'));
    expect(names()).toEqual(['Crème', 'Zeste']);
    if (resource !== 'ingredients') {
      await user.click(screen.getByRole('button', { name: 'Nom' }));
      expect(names()).toEqual(['Zeste', 'Crème']);
      await act(() => i18n.changeLanguage('en'));
      expect(names()).toEqual(['Whipped cream', 'Peel']);
    }
  });

  it('matches only the displayed spelling and updates a partial query in place', async () => {
    const user = await openList();
    const search = screen.getByRole('searchbox');
    await user.type(search, ' CrEm ');
    expect(screen.queryByText('Whipped cream')).not.toBeInTheDocument();
    await act(() => i18n.changeLanguage('fr'));
    expect(screen.getByText('Crème')).toBeInTheDocument();
    expect(screen.queryByText('Zeste')).not.toBeInTheDocument();
    await user.clear(search);
    expect(screen.getByText('Zeste')).toBeInTheDocument();
    await user.type(search, 'CRE\u0300M');
    expect(screen.getByText('Crème')).toBeInTheDocument();
  });
});

it('matches a unit abbreviation while keeping its punctuation', async () => {
  mockApiResponse('get', '/api/units', [
    buildUnitListItem({ abbreviation: 'c.à.s.' }),
    buildUnitListItem({ abbreviation: 'cas' }),
  ]);
  const user = userEvent.setup();
  renderWithFeedback(<UnitsPage />);
  await screen.findByText('c.à.s.');
  await user.type(screen.getByRole('searchbox'), 'C.A.');
  expect(screen.getByText('c.à.s.')).toBeInTheDocument();
  expect(screen.queryByText('cas')).not.toBeInTheDocument();
});

it('sorts category types by their translated badges', async () => {
  const syrup = buildCategoryType({ name: 'Sirop', nameTranslations: { en: 'Syrup' } });
  const fruit = buildCategoryType({ name: 'Agrume', nameTranslations: { en: 'Zest' } });
  mockApiResponse('get', '/api/categories', [
    buildCategoryListItem({ type: fruit.name, categoryType: fruit }),
    buildCategoryListItem({ type: syrup.name, categoryType: syrup }),
  ]);
  const user = userEvent.setup();
  renderWithFeedback(<CategoriesPage />);
  await screen.findByText('Syrup');
  await user.click(screen.getByRole('button', { name: 'Type' }));
  expect(screen.getAllByText(/^(Syrup|Zest)$/).map((node) => node.textContent)).toEqual([
    'Syrup',
    'Zest',
  ]);
});
