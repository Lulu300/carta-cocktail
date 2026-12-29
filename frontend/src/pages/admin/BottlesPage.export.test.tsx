import { notifyManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { bottlesInCategoryPath } from '../../components/admin/bottles/bottleLinks';
import i18n from '../../i18n';
import { qk } from '../../queries/keys';
import { mockDownload } from '../../test/download';
import { buildBottle, buildCategoryListItem } from '../../test/factories';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { server } from '../../test/msw/server';
import {
  captureRequest,
  errorResponse,
  holdApiResponse,
  mockApiPending,
  mockApiResponse,
} from '../../test/msw/utils';
import { act, createTestQueryClient, screen, waitFor, within } from '../../test/test-utils';
import type { Bottle } from '../../types';
import BottlesPage from './BottlesPage';

const rum = buildCategoryListItem({
  id: 1,
  name: 'Rhum',
  nameTranslations: { fr: 'Rhum', en: 'Rum' },
});
const gin = buildCategoryListItem({ id: 2, name: 'Gin' });
// "gin" is also in this name: typing the word keeps more than picking the category
const ginger = buildCategoryListItem({ id: 3, name: 'Ginger beer' });
const mint = buildCategoryListItem({
  id: 8,
  name: 'Mint',
  nameTranslations: { en: 'Mint crème', fr: 'Crème de menthe' },
});
const cocoa = buildCategoryListItem({
  id: 9,
  name: 'Cocoa',
  nameTranslations: { en: 'White cre\u0300me', fr: 'Crème de cacao' },
});

const havana = { category: rum, name: 'Havana', location: 'Bar', remainingPercent: 100 };
// Not in the order of any column, the two Havana bottles of the group apart
const STOCK = [
  buildBottle({ ...havana, id: 11 }),
  buildBottle({ id: 12, category: gin, name: 'Hendricks', location: 'Cellar' }),
  buildBottle({ id: 13, category: ginger, name: 'Fever-Tree', location: 'Fridge' }),
  buildBottle({ id: 14, category: rum, name: 'Diplomatico', location: 'Cellar' }),
  buildBottle({ ...havana, id: 15, location: 'Cellar', remainingPercent: 40 }),
  buildBottle({ id: 16, category: gin, name: 'Bombay', location: 'Bar', remainingPercent: 0 }),
  buildBottle({ id: 17, category: rum, name: 'Agricole', location: 'Bar', remainingPercent: 0 }),
];

type User = ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  mockApiResponse('get', '/api/bottles', STOCK);
  mockApiResponse('get', '/api/categories', [rum, gin, ginger]);
  mockDownload();
});

afterEach(async () => {
  clearToasts();
  await act(() => i18n.changeLanguage('en'));
});

async function renderStock(path = '/admin/bottles', queryClient = createTestQueryClient()) {
  window.history.pushState({}, '', path);
  renderWithFeedback(<BottlesPage />, { queryClient });
  await screen.findAllByRole('button', { name: 'Edit' });
}

// Not the choices of its menu, "Export (JSON)" and "Export (CSV)"
const exportButton = () => screen.getByRole('button', { name: /^Export(er)?( \d+ .+)?$/ });

/** What the export of the page sends, in both formats. */
async function exportedIds(user: User): Promise<number[]> {
  const sent: unknown[] = [];
  for (const format of ['JSON', 'CSV']) {
    const exported = captureRequest('post', '/api/bottles/export');
    await user.click(exportButton());
    await user.click(screen.getByRole('button', { name: new RegExp(`\\(${format}\\)`) }));
    const body = (await exported.body) as { ids: number[]; format: string };
    expect(body.format).toBe(format.toLowerCase());
    sent.push(body.ids);
  }
  expect(sent[1]).toEqual(sent[0]);
  return sent[0] as number[];
}

const typeCategory = (user: User, text: string) =>
  user.type(screen.getByRole('combobox', { name: 'Filter by category' }), text);

/**
 * The bottles of the page shown, one line each: the groups opened, then the history. Every bottle
 * of these tests has its own place or, in the history, its own name: two rows never look alike.
 */
async function displayedBottles(user: User): Promise<string[]> {
  for (const toggle of screen.queryAllByRole('button', { expanded: false })) {
    if (/×|history|historique/i.test(toggle.textContent)) await user.click(toggle);
  }
  return screen.getAllByRole('row').flatMap((row) => {
    // The headers and the row of a group have no such button
    if (!within(row).queryByRole('button', { name: /^(Edit|Modifier)$/ })) return [];
    const cells = within(row).getAllByRole('cell');
    const name = cells[0]!.textContent.replace('└', '').trim();
    // The history has no column for the place
    return [cells.length > 5 ? `${name} @ ${cells[2]!.textContent}` : name];
  });
}

/** What `displayedBottles` should read for these ids. */
const linesOf = (ids: number[], stock: Bottle[]) =>
  ids.map((id) => {
    const { name, location, remainingPercent } = stock.find((bottle) => bottle.id === id)!;
    return remainingPercent > 0 ? `${name} @ ${location}` : name;
  });

describe('export of the bottles shown', () => {
  it.each([
    ['searchbox', 'Search bottles'],
    ['combobox', 'Filter by category'],
    ['combobox', 'Filter by location'],
  ])('keeps literal signs in the %s named %s until explicitly cleared', async (role, label) => {
    const user = userEvent.setup();
    const categories = ['A^B', 'AB'].map((name) => buildCategoryListItem({ name }));
    const stock = categories.map((category, index) =>
      buildBottle({ id: 41 + index, category, name: category.name, location: category.name }),
    );
    const { versions } = mockStock(stock);
    mockApiResponse('get', '/api/categories', categories);
    await renderStock();
    const field = screen.getByRole(role, { name: label });
    await user.type(field, '^');
    if (role === 'combobox') {
      expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1);
      expect(screen.getByRole('option', { name: 'A^B' })).toBeVisible();
    }
    expect.soft(exportButton()).toHaveAccessibleName('Export 1 bottle');
    expect.soft(await displayedBottles(user)).toEqual(['A^B @ A^B']);
    expect(await exportedIds(user)).toEqual([41]);

    await user.clear(field);
    await user.type(field, 'AB');
    expect(await displayedBottles(user)).toEqual(['AB @ AB']);
    expect(await exportedIds(user)).toEqual([42]);
    await user.clear(field);
    expect(exportButton()).toHaveAccessibleName('Export 2 bottles');
    expect(await exportedIds(user)).toEqual([41, 42]);
    await waitFor(() => expect(versions).toEqual(Array(6).fill('v1')));
  });

  it('does not export all bottles for a lone combining accent', async () => {
    const user = userEvent.setup();
    const { versions } = mockStock(STOCK);
    await renderStock();
    const field = screen.getByRole('searchbox');
    await user.type(field, '\u0301');
    expect(screen.getByText('No results')).toBeVisible();
    expect(exportButton()).toHaveAttribute('aria-disabled', 'true');
    await user.click(exportButton());
    expect(versions).toEqual([]);
    await user.clear(field);
    expect(exportButton()).toHaveAccessibleName('Export 7 bottles');
  });

  it('drops the highlight when translated suggestions swap places but keeps a confirmed category', async () => {
    const user = userEvent.setup();
    const { versions } = mockStock([
      buildBottle({ id: 31, category: cocoa }),
      buildBottle({ id: 32, category: mint }),
    ]);
    mockApiResponse('get', '/api/categories', [cocoa, mint]);
    await renderStock();
    const field = screen.getByRole('combobox', { name: 'Filter by category' });
    await user.type(field, 'cr{ArrowDown}');
    expect(screen.getByRole('option', { name: 'Mint crème' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const search = screen.getByRole('searchbox');
    await user.click(search);
    await act(() => i18n.changeLanguage('fr'));
    expect(search).toHaveFocus();
    await user.click(field);
    expect(within(screen.getByRole('listbox')).getAllByRole('option')[0]).toHaveTextContent(
      'Crème de cacao',
    );
    expect.soft(field).not.toHaveAttribute('aria-activedescendant');
    await user.keyboard('{Enter}');
    expect(field).toHaveFocus();
    expect.soft(field).toHaveValue('cr');
    expect(window.location.search).toBe('');
    expect(exportButton()).toHaveAccessibleName('Exporter 2 bouteilles');

    await user.keyboard('{ArrowDown}{Enter}');
    expect(field).toHaveValue('Crème de cacao');
    await act(() => i18n.changeLanguage('en'));
    expect(field).toHaveFocus();
    expect(field).toHaveValue('White cre\u0300me');
    expect(window.location.search).toBe('?categoryId=9');
    expect(await exportedIds(user)).toEqual([31]);
    await waitFor(() => expect(versions).toEqual(['v1', 'v1']));
  });

  it('exports the displayed order after accent-insensitive filters and a language switch', async () => {
    const user = userEvent.setup();
    const bottle = { name: 'Café', location: 'Étage', category: mint };
    const stock = [
      buildBottle({ ...bottle, id: 31, category: cocoa }),
      buildBottle({ ...bottle, id: 32, name: 'Cafe\u0301 noir' }),
      buildBottle({ ...bottle, id: 33, name: 'Café vide', remainingPercent: 0 }),
      buildBottle({ ...bottle, id: 34, location: null }),
      buildBottle({ ...bottle, id: 35, category: gin }),
      buildBottle({ ...bottle, id: 36, name: 'Thé' }),
    ];
    const { versions } = mockStock(stock);
    mockApiResponse('get', '/api/categories', [cocoa, mint, gin]);
    await renderStock();
    await user.type(screen.getByRole('searchbox'), 'CAFE');
    await typeCategory(user, 'cReM');
    await user.type(screen.getByRole('combobox', { name: 'Filter by location' }), 'E\u0301TA');
    await user.click(screen.getByRole('button', { name: 'Category' }));
    expect(exportButton()).toHaveAccessibleName('Export 3 bottles');
    expect(await displayedBottles(user)).toEqual(linesOf([32, 31, 33], stock));
    expect(await exportedIds(user)).toEqual([32, 31, 33]);

    await act(() => i18n.changeLanguage('fr'));
    expect(exportButton()).toHaveTextContent('3');
    expect(await displayedBottles(user)).toEqual(linesOf([31, 32, 33], stock));
    expect(await exportedIds(user)).toEqual([31, 32, 33]);
    await user.click(screen.getByRole('button', { name: 'Catégorie' }));
    expect(await displayedBottles(user)).toEqual(linesOf([32, 31, 33], stock));
    expect(await exportedIds(user)).toEqual([32, 31, 33]);
    await waitFor(() => expect(versions).toEqual(Array(6).fill('v1')));
  });

  it('orders locations by label while retaining distinct spellings and the original stock order', async () => {
    const user = userEvent.setup();
    const stock = ['Zinc', 'Étage', 'etage', 'Bar'].map((location, index) =>
      buildBottle({ id: 10 + index, name: location, location, category: rum }),
    );
    const { versions } = mockStock(stock);
    await renderStock();
    const location = screen.getByRole('combobox', { name: 'Filter by location' });
    await user.click(location);
    const suggestions = within(screen.getByRole('listbox'));
    expect(suggestions.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Bar',
      'Étage',
      'etage',
      'Zinc',
    ]);
    await user.click(suggestions.getByRole('option', { name: 'Étage' }));
    expect(location).toHaveValue('Étage');
    expect(await exportedIds(user)).toEqual([11, 12]);
    await waitFor(() => expect(versions).toEqual(['v1', 'v1']));
  });

  it('exports the whole stock in the order of the page: groups together, then the history', async () => {
    const user = userEvent.setup();
    await renderStock();
    expect(exportButton()).toHaveAccessibleName('Export 7 bottles');

    const ids = await exportedIds(user);

    expect(ids).toEqual([11, 15, 12, 13, 14, 16, 17]);
    expect(await displayedBottles(user)).toEqual(linesOf(ids, STOCK));
  });

  it('follows the column the table is sorted on, in both directions', async () => {
    const user = userEvent.setup();
    await renderStock();

    await user.click(screen.getByRole('button', { name: /^Name/ }));
    expect(await exportedIds(user)).toEqual([14, 13, 11, 15, 12, 16, 17]);

    await user.click(screen.getByRole('button', { name: /^Name/ }));
    expect(await exportedIds(user)).toEqual([12, 11, 15, 13, 14, 16, 17]);
  });

  it.each([
    ['in English', 'en', 'rum'],
    ['in French', 'fr', 'rhum'],
  ])('exports only a category typed %s, never the stock', async (_case, language, text) => {
    const user = userEvent.setup();
    await renderStock();
    await act(() => i18n.changeLanguage(language));

    await user.type(screen.getAllByRole('combobox')[0]!, text);

    expect(exportButton()).toHaveTextContent('4');
    expect(await exportedIds(user)).toEqual([11, 15, 14, 17]);
  });

  it('keeps what the text shows when a category is typed, and one category when it is picked', async () => {
    const user = userEvent.setup();
    await renderStock();

    await typeCategory(user, 'gin');
    expect(exportButton()).toHaveAccessibleName('Export 3 bottles');
    expect(await exportedIds(user)).toEqual([12, 13, 16]);

    await user.click(screen.getByRole('combobox', { name: 'Filter by category' }));
    await user.click(await screen.findByRole('option', { name: 'Gin' }));
    expect(exportButton()).toHaveAccessibleName('Export 2 bottles');
    expect(await exportedIds(user)).toEqual([12, 16]);
  });

  it('exports the category a link names', async () => {
    const user = userEvent.setup();
    await renderStock(bottlesInCategoryPath(2));

    await waitFor(() => expect(exportButton()).toHaveAccessibleName('Export 2 bottles'));
    expect(await exportedIds(user)).toEqual([12, 16]);
  });

  it('combines the name, the category and the location', async () => {
    const user = userEvent.setup();
    await renderStock();

    await user.type(screen.getByRole('combobox', { name: 'Filter by location' }), 'cellar');
    expect(await exportedIds(user)).toEqual([12, 14, 15]);
    await typeCategory(user, 'RUM');
    expect(await exportedIds(user)).toEqual([14, 15]);
    await user.type(screen.getByRole('searchbox'), 'hav');

    expect(exportButton()).toHaveAccessibleName('Export 1 bottle');
    expect(await exportedIds(user)).toEqual([15]);
  });

  it('counts and exports the bottles of every page', async () => {
    const user = userEvent.setup();
    const many: Bottle[] = Array.from({ length: 60 }, (_, index) =>
      buildBottle({ id: 100 + index, category: gin, name: `Bottle ${index}` }),
    );
    mockApiResponse('get', '/api/bottles', many);
    await renderStock();
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(25);

    expect(exportButton()).toHaveAccessibleName('Export 60 bottles');
    expect(await exportedIds(user)).toEqual(many.map((bottle) => bottle.id));
  });

  it('follows the sorted groups through every page, then the history', async () => {
    const user = userEvent.setup();
    // 30 products of 1 to 3 bottles, the bottles of a group far apart, and 5 empty ones
    const many: Bottle[] = Array.from({ length: 65 }, (_, index) => {
      const id = 200 + index;
      const product = String((index * 7) % 30).padStart(2, '0');
      return index % 13 === 0
        ? buildBottle({ id, category: rum, name: `Empty ${id}`, remainingPercent: 0 })
        : buildBottle({ id, category: gin, name: `Gin ${product}`, location: `Shelf ${id}` });
    });
    mockApiResponse('get', '/api/bottles', many);
    await renderStock();
    // Name, from Z to A
    await user.click(screen.getByRole('button', { name: /^Name/ }));
    await user.click(screen.getByRole('button', { name: /^Name/ }));

    const ids = await exportedIds(user);
    const firstPage = await displayedBottles(user);
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    const secondPage = await displayedBottles(user);

    expect(exportButton()).toHaveAccessibleName('Export 65 bottles');
    // The history shows below the table on both pages
    const history = many.filter((bottle) => bottle.remainingPercent === 0).map(({ name }) => name);
    expect(history).toHaveLength(5);
    expect(firstPage.slice(-5)).toEqual(history);
    const displayed = [...firstPage.slice(0, -5), ...secondPage];
    expect(displayed).toHaveLength(65);
    expect(linesOf(ids, many)).toEqual(displayed);
    expect(new Set(ids).size).toBe(65);
  });

  it('exports the history alone when only empty bottles match', async () => {
    const user = userEvent.setup();
    await renderStock();

    await user.type(screen.getByRole('searchbox'), 'bombay');

    expect(exportButton()).toHaveAccessibleName('Export 1 bottle');
    expect(await exportedIds(user)).toEqual([16]);
  });
});

describe('nothing to export', () => {
  it('disables the export without a result', async () => {
    const user = userEvent.setup();
    await renderStock();
    const exported = captureRequest('post', '/api/bottles/export');

    await user.type(screen.getByRole('searchbox'), 'zzz');

    expect(exportButton()).toHaveAttribute('aria-disabled', 'true');
    expect(exportButton()).toHaveAccessibleName('Export');
    await user.click(exportButton());
    expect(exportButton()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Export (JSON)' })).not.toBeInTheDocument();
    expect(exported.count()).toBe(0);
  });

  it('disables the export while the bottles are loading', () => {
    mockApiPending('get', '/api/bottles');
    renderWithFeedback(<BottlesPage />);

    expect(exportButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('closes its open menu for good once the search leaves nothing, without taking the focus', async () => {
    const user = userEvent.setup();
    await renderStock();
    exportButton().focus();
    await user.keyboard('{Enter}');
    expect(exportButton()).toHaveAttribute('aria-expanded', 'true');
    // By keyboard: a click on the search would close the menu
    const search = screen.getByRole('searchbox');
    while (document.activeElement !== search) await user.tab();

    await user.keyboard('zzz');

    expect(exportButton()).toHaveAttribute('aria-expanded', 'false');
    expect(search).toHaveFocus();

    await user.keyboard('{Backspace}{Backspace}{Backspace}');

    expect(exportButton()).toHaveAccessibleName('Export 7 bottles');
    expect(exportButton()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Export (JSON)' })).not.toBeInTheDocument();
    expect(search).toHaveFocus();
  });
});

/**
 * A backend with a stock that another tab can change: like the real one, it exports only for the
 * version of its current stock. `files` holds the ids and the format of each file it made.
 */
function mockStock(initial: Bottle[]) {
  const stock = { bottles: initial, version: 1, isDown: false, reads: 0 };
  const files: { ids: number[]; format: string }[] = [];
  const versions: string[] = [];
  server.use(
    http.get('/api/bottles', () => {
      stock.reads += 1;
      // A 4xx: the client of the tests or of the app does not retry it
      if (stock.isDown) return errorResponse(429, 'Too many requests');
      return HttpResponse.json(stock.bottles, {
        headers: { 'X-Stock-Version': `v${stock.version}` },
      });
    }),
    http.post('/api/bottles/export', async ({ request }) => {
      const body = (await request.json()) as {
        ids: number[];
        format: string;
        stockVersion?: string;
      };
      versions.push(String(body.stockVersion));
      if (body.stockVersion !== `v${stock.version}`) {
        return errorResponse(409, 'The stock changed');
      }
      files.push({ ids: body.ids, format: body.format });
      return HttpResponse.text('file');
    }),
  );
  return {
    stock,
    files,
    versions,
    changeElsewhere: (bottles: Bottle[]) => {
      stock.bottles = bottles;
      stock.version += 1;
    },
  };
}

async function exportAs(user: User, format: 'JSON' | 'CSV') {
  await user.click(exportButton());
  await user.click(screen.getByRole('button', { name: `Export (${format})` }));
}

describe('a stock changed since the list was read', () => {
  const bar = Array.from({ length: 12 }, (_, index) =>
    buildBottle({ id: 301 + index, category: gin, name: `Gin ${index}`, location: 'Bar' }),
  );
  const reserve = buildBottle({ id: 320, category: gin, name: 'Reserve', location: 'Cellar' });
  const withOneMoved = [
    ...bar.map((bottle) => (bottle.id === 304 ? { ...bottle, location: 'Cellar' } : bottle)),
    reserve,
  ];
  const idsLeft = bar.map(({ id }) => id).filter((id) => id !== 304);

  async function renderBar(user: User) {
    const backend = mockStock([...bar, reserve]);
    const downloads = mockDownload();
    await renderStock();
    await user.type(screen.getByRole('combobox', { name: 'Filter by location' }), 'Bar');
    expect(exportButton()).toHaveAccessibleName('Export 12 bottles');
    return { ...backend, downloads };
  }

  it.each(['JSON', 'CSV'] as const)(
    'exports no %s, updates the filtered list, then exports only when asked again',
    async (format) => {
      const user = userEvent.setup();
      const { changeElsewhere, files, versions, downloads } = await renderBar(user);
      changeElsewhere(withOneMoved);

      await exportAs(user, format);

      expect(await screen.findByRole('alert')).toHaveTextContent('The stock changed');
      await waitFor(() => expect(exportButton()).toHaveAccessibleName('Export 11 bottles'));
      expect(screen.getByRole('combobox', { name: 'Filter by location' })).toHaveValue('Bar');
      expect(await displayedBottles(user)).toEqual(linesOf(idsLeft, withOneMoved));
      expect(exportButton()).toHaveAttribute('aria-expanded', 'false');
      expect(exportButton()).not.toHaveAttribute('aria-disabled');
      // One request, refused: the page did not try again by itself
      expect(versions).toEqual(['v1']);
      expect(files).toEqual([]);
      expect(downloads).toEqual([]);

      await exportAs(user, format);

      await waitFor(() => expect(downloads).toHaveLength(1));
      expect(files).toEqual([{ ids: idsLeft, format: format.toLowerCase() }]);
      expect(versions).toEqual(['v1', 'v2']);
    },
  );

  it('waits for the updated list: no export can start from the old one', async () => {
    const user = userEvent.setup();
    const { changeElsewhere, versions } = await renderBar(user);
    changeElsewhere(withOneMoved);
    const release = holdApiResponse('get', '/api/bottles', withOneMoved);

    await exportAs(user, 'JSON');
    await screen.findByRole('alert');

    await waitFor(() => expect(exportButton()).toHaveAttribute('aria-disabled', 'true'));
    expect(exportButton()).toHaveFocus();
    await user.click(exportButton());
    expect(screen.queryByRole('button', { name: 'Export (JSON)' })).not.toBeInTheDocument();

    release();

    await waitFor(() => expect(exportButton()).toHaveAccessibleName('Export 11 bottles'));
    expect(exportButton()).not.toHaveAttribute('aria-disabled');
    expect(exportButton()).toHaveAttribute('aria-expanded', 'false');
    expect(versions).toHaveLength(1);
  });

  it.each([
    ['en', /The list could not be updated/],
    ['fr', /La liste n’a pas pu être actualisée/],
  ])(
    'exports nothing when the list cannot be updated either, and says so in %s',
    async (language, message) => {
      const user = userEvent.setup();
      const { stock, changeElsewhere, files, downloads } = await renderBar(user);
      changeElsewhere(withOneMoved);
      stock.isDown = true;
      await act(() => i18n.changeLanguage(language));

      await user.click(exportButton());
      await user.click(screen.getByRole('button', { name: /\(CSV\)/ }));

      expect(await screen.findByText(message)).toBeInTheDocument();
      // The old list stays, and exporting it is still refused
      expect(exportButton()).toHaveTextContent('12');
      await user.click(exportButton());
      await user.click(screen.getByRole('button', { name: /\(CSV\)/ }));
      await waitFor(() => expect(screen.getAllByText(message)).toHaveLength(2));
      expect(files).toEqual([]);
      expect(downloads).toEqual([]);

      stock.isDown = false;
      await user.click(screen.getByRole('button', { name: /^(Retry|Réessayer)$/ }));
      await waitFor(() => expect(exportButton()).toHaveTextContent('11'));
      expect(files).toEqual([]);

      await user.click(exportButton());
      await user.click(screen.getByRole('button', { name: /\(CSV\)/ }));
      await waitFor(() => expect(files).toEqual([{ ids: idsLeft, format: 'csv' }]));
    },
  );

  it('asks again even when the change is outside the filter: the list looks the same', async () => {
    const user = userEvent.setup();
    const { stock, changeElsewhere, files, versions } = await renderBar(user);
    const before = await displayedBottles(user);
    changeElsewhere([...bar, { ...reserve, remainingPercent: 40 }]);

    await exportAs(user, 'CSV');

    expect(await screen.findByRole('alert')).toHaveTextContent('The stock changed');
    await waitFor(() => expect(stock.reads).toBe(2));
    await waitFor(() => expect(exportButton()).not.toHaveAttribute('aria-disabled'));
    expect(exportButton()).toHaveAccessibleName('Export 12 bottles');
    expect(await displayedBottles(user)).toEqual(before);
    expect(files).toEqual([]);

    await exportAs(user, 'CSV');

    await waitFor(() =>
      expect(files).toEqual([{ ids: bar.map((bottle) => bottle.id), format: 'csv' }]),
    );
    expect(versions).toEqual(['v1', 'v2']);
  });

  it('keeps the focus on the button when the last bottle is gone', async () => {
    const user = userEvent.setup();
    const { changeElsewhere } = mockStock(STOCK.slice(0, 1));
    await renderStock();
    changeElsewhere([]);

    exportButton().focus();
    await user.keyboard('{Enter}');
    await user.tab();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(exportButton()).toHaveAccessibleName('Export'));
    expect(await screen.findByRole('alert')).toHaveTextContent('The stock changed');
    expect(exportButton()).toHaveAttribute('aria-disabled', 'true');
    expect(exportButton()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(exportButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it('exports after a change made on this page, without a refusal', async () => {
    const user = userEvent.setup();
    const { changeElsewhere, files, versions } = await renderBar(user);
    server.use(
      http.delete('/api/bottles/:id', () => {
        changeElsewhere([...bar.slice(1), reserve]);
        return HttpResponse.json({
          message: 'Deleted',
          deleted: true,
          impact: { cocktails: [], bottles: [], menus: [] },
        });
      }),
    );

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );
    await waitFor(() => expect(exportButton()).toHaveAccessibleName('Export 11 bottles'));
    await exportAs(user, 'JSON');

    await waitFor(() => expect(files).toHaveLength(1));
    expect(versions).toEqual(['v2']);
  });

  it('does not read the list again for another failure', async () => {
    const user = userEvent.setup();
    const { stock } = await renderBar(user);
    server.use(http.post('/api/bottles/export', () => errorResponse(500, 'Export failed')));

    await exportAs(user, 'JSON');

    expect(await screen.findByRole('alert')).toHaveTextContent('Export failed');
    expect(stock.reads).toBe(1);
    expect(exportButton()).not.toHaveAttribute('aria-disabled');
  });
});

/** Waits for the page to show what TanStack Query has just read: it tells the components later. */
const showLatestQueries = () =>
  act(() => new Promise<void>((resolve) => notifyManager.schedule(resolve)));

/** The requests sent from now on, whatever they ask for. */
function recordRequests(): string[] {
  const requests: string[] = [];
  const record = ({ request }: { request: Request }) => {
    requests.push(`${request.method} ${new URL(request.url).pathname}`);
  };
  server.events.on('request:start', record);
  onTestFinished(() => server.events.removeListener('request:start', record));
  return requests;
}

describe('a category changed since the list was read', () => {
  const genever = {
    ...gin,
    name: 'Genièvre',
    nameTranslations: { fr: 'Genièvre', en: 'Genever' },
  };
  const renamed = STOCK.map((bottle) =>
    bottle.categoryId === gin.id ? { ...bottle, category: genever } : bottle,
  );
  const withoutGin = STOCK.filter((bottle) => bottle.categoryId !== gin.id);
  const categoryFilter = () => screen.getAllByRole('combobox')[0]!;
  const categoryCells = () =>
    screen
      .getAllByRole('row')
      .filter((row) => within(row).queryByRole('button', { name: /^(Edit|Modifier)$/ }))
      .map((row) => within(row).getAllByRole('cell')[1]!.textContent);

  it.each([
    ['en', 'Genever'],
    ['fr', 'Genièvre'],
  ])(
    'shows the new name of a picked category in the filter as in the rows, in %s',
    async (language, name) => {
      const user = userEvent.setup();
      const { stock, files, versions, changeElsewhere } = mockStock(STOCK);
      const categoryReads = captureRequest('get', '/api/categories');
      await renderStock(bottlesInCategoryPath(gin.id));
      await act(() => i18n.changeLanguage(language));
      await waitFor(() => expect(categoryFilter()).toHaveValue('Gin'));
      expect(exportButton()).toHaveTextContent('2');
      const readsBefore = categoryReads.count();
      changeElsewhere(renamed);

      await user.click(exportButton());
      await user.click(screen.getByRole('button', { name: /\(JSON\)/ }));

      expect(await screen.findByRole('alert')).toHaveTextContent('The stock changed');
      await waitFor(() => expect(categoryFilter()).toHaveValue(name));
      expect(categoryCells()).toEqual([name]);
      expect(exportButton()).toHaveTextContent('2');
      expect(window.location.search).toBe('?categoryId=2');
      expect(files).toEqual([]);
      // The name comes with the bottles: nothing else was read
      expect(stock.reads).toBe(2);
      expect(categoryReads.count()).toBe(readsBefore);

      await user.click(exportButton());
      await user.click(screen.getByRole('button', { name: /\(JSON\)/ }));
      await waitFor(() => expect(files).toHaveLength(1));
      expect(files).toEqual([{ ids: [12, 16], format: 'json' }]);
      expect(versions).toEqual(['v1', 'v2']);

      // The suggestions know the new name, and not the old one any more
      await user.clear(categoryFilter());
      await user.type(categoryFilter(), 'g');
      const suggestions = within(screen.getByRole('listbox')).getAllByRole('option');
      expect(suggestions.map((option) => option.textContent)).toEqual([name, 'Ginger beer']);
      await user.click(screen.getByRole('option', { name }));
      expect(exportButton()).toHaveTextContent('2');
    },
  );

  it('keeps the text of a typed category, and what it matches now', async () => {
    const user = userEvent.setup();
    const { files, changeElsewhere } = mockStock(STOCK);
    await renderStock();
    await typeCategory(user, 'gin');
    expect(exportButton()).toHaveAccessibleName('Export 3 bottles');
    changeElsewhere(renamed);

    await exportAs(user, 'CSV');

    expect(await screen.findByRole('alert')).toHaveTextContent('The stock changed');
    await waitFor(() => expect(exportButton()).toHaveAccessibleName('Export 1 bottle'));
    expect(categoryFilter()).toHaveValue('gin');
    expect(categoryCells()).toEqual(['Ginger beer']);
    expect(files).toEqual([]);

    await exportAs(user, 'CSV');

    await waitFor(() => expect(files).toEqual([{ ids: [13], format: 'csv' }]));
  });

  it('exports nothing from a picked category deleted elsewhere, never the whole stock', async () => {
    const user = userEvent.setup();
    const queryClient = createTestQueryClient();
    const { files, versions, changeElsewhere } = mockStock(STOCK);
    await renderStock(bottlesInCategoryPath(gin.id), queryClient);
    await waitFor(() => expect(categoryFilter()).toHaveValue('Gin'));
    expect(exportButton()).toHaveAccessibleName('Export 2 bottles');
    changeElsewhere(withoutGin);
    mockApiResponse('get', '/api/categories', [rum, ginger]);

    await exportAs(user, 'JSON');

    expect(await screen.findByRole('alert')).toHaveTextContent('The stock changed');
    const expectNothingListed = () => {
      expect(exportButton()).toHaveAccessibleName('Export');
      expect(exportButton()).toHaveAttribute('aria-disabled', 'true');
      expect(categoryFilter()).toHaveValue('Gin');
      expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    };
    await waitFor(expectNothingListed);

    // Later, anything may read the categories again: this one is unknown from then on
    await act(() => queryClient.invalidateQueries({ queryKey: qk.categories }));
    expect(queryClient.getQueryData(qk.categories)).toHaveLength(2);
    await showLatestQueries();
    expectNothingListed();

    const requests = recordRequests();
    await user.click(exportButton());
    await showLatestQueries();
    expectNothingListed();
    expect(exportButton()).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByRole('button', { name: /^Export \((JSON|CSV)\)$/ }),
    ).not.toBeInTheDocument();
    expect(requests).toEqual([]);
    expect(files).toEqual([]);

    // The whole stock only shows once the admin clears the filter
    await user.clear(categoryFilter());
    expect(exportButton()).toHaveAccessibleName('Export 5 bottles');
    expect(files).toEqual([]);
    await exportAs(user, 'JSON');
    await waitFor(() => expect(files).toHaveLength(1));
    expect(versions).toEqual(['v1', 'v2']);
    expect(requests).toEqual(['POST /api/bottles/export']);
  });
});
