import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bottlesInCategoryPath } from '../../components/admin/bottles/bottleLinks';
import i18n from '../../i18n';
import { mockDownload } from '../../test/download';
import { buildBottle, buildCategoryListItem } from '../../test/factories';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { server } from '../../test/msw/server';
import {
  captureRequest,
  errorResponse,
  mockApiPending,
  mockApiResponse,
} from '../../test/msw/utils';
import { act, screen, waitFor, within } from '../../test/test-utils';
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

async function renderStock(path = '/admin/bottles') {
  window.history.pushState({}, '', path);
  renderWithFeedback(<BottlesPage />);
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
    if (/×|history/i.test(toggle.textContent)) await user.click(toggle);
  }
  return screen.getAllByRole('row').flatMap((row) => {
    // The headers and the row of a group have no such button
    if (!within(row).queryByRole('button', { name: 'Edit' })) return [];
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

describe('a bottle deleted since the list was read', () => {
  it('shows the refusal of the server and reads the list again', async () => {
    const user = userEvent.setup();
    await renderStock();
    server.use(
      http.post('/api/bottles/export', () => errorResponse(409, 'These bottles no longer exist')),
      http.get('/api/bottles', () => HttpResponse.json(STOCK.slice(0, 3))),
    );

    await user.click(exportButton());
    await user.click(screen.getByRole('button', { name: 'Export (CSV)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('These bottles no longer exist');
    await waitFor(() => expect(exportButton()).toHaveAccessibleName('Export 3 bottles'));
    expect(await exportedIds(user)).toEqual([11, 12, 13]);
  });

  it('keeps the focus on the button when the last bottle is gone', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', '/api/bottles', STOCK.slice(0, 1));
    await renderStock();
    server.use(
      http.post('/api/bottles/export', () => errorResponse(409, 'These bottles no longer exist')),
      http.get('/api/bottles', () => HttpResponse.json([])),
    );

    exportButton().focus();
    await user.keyboard('{Enter}');
    await user.tab();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(exportButton()).toHaveAccessibleName('Export'));
    expect(await screen.findByRole('alert')).toHaveTextContent('These bottles no longer exist');
    expect(exportButton()).toHaveAttribute('aria-disabled', 'true');
    expect(exportButton()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(exportButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it('does not read the list again for another failure', async () => {
    const user = userEvent.setup();
    await renderStock();
    const reloaded = captureRequest('get', '/api/bottles');
    server.use(http.post('/api/bottles/export', () => errorResponse(500, 'Export failed')));

    await user.click(exportButton());
    await user.click(screen.getByRole('button', { name: 'Export (JSON)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Export failed');
    expect(reloaded.count()).toBe(0);
  });
});
