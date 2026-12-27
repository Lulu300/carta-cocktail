import { afterEach, expect, it, vi } from 'vitest';
import { act, createTestQueryClient, fireEvent, screen, waitFor } from '../../test/test-utils';
import {
  button,
  escapeDialog as escape,
  uploadImport,
  link,
  openPage,
  openWithDelayedPage,
  warned,
  change,
} from '../../test/unsavedChanges';
import { getFileInput } from '../../test/fileInput';
import {
  captureRequest,
  holdApiResponse,
  mockApiResponse,
  mockNetworkError,
} from '../../test/msw/utils';
import { buildBottle, buildCategory } from '../../test/factories';
import BottlesPage from '../../pages/admin/BottlesPage';

const stockPreview = '/api/bottles/import/preview';
const stockConfirm = '/api/bottles/import/confirm';
const file = new File(['mock'], 'stock.csv');
const rows = {
  payload: { version: 1, bottles: [], categories: [] },
  categories: [],
  bottles: [],
  errors: [],
  warnings: [],
};
const completed = { created: { bottles: 1 }, skippedNoCategory: 0, duplicatesCreated: 0 };

afterEach(() => {
  vi.restoreAllMocks();
});

function start(path = 'bottles') {
  return uploadImport(openPage(path, { bottles: <BottlesPage /> }), file);
}

it.each(['newInCategory=2', 'edit=42'])(
  'gives a manual import priority over a delayed link %s',
  async (query) => {
    history.pushState({ idx: 0 }, '', '/admin/units?source=initial');
    const queryClient = createTestQueryClient();
    const release = holdApiResponse('get', '/api/bottles', [buildBottle({ id: 42 })]);
    const previewRequest = captureRequest('post', stockPreview);
    const writes = captureRequest('post', stockConfirm);
    const creates = captureRequest('post', '/api/bottles');
    const user = openPage('bottles?' + query + '&keep=1', {
      bottles: <BottlesPage />,
      queryClient,
    });
    await waitFor(() => expect(button('Add Bottle')).toBeEnabled());
    const opener = button('Import');
    await uploadImport(user, file);
    const wizard = screen.getByRole('dialog');
    const back = query === 'edit=42';
    const go = vi.spyOn(history, 'go');
    if (back) {
      go.mockImplementationOnce(() => {});
      history.back();
      await waitFor(() => expect(go).toHaveBeenCalledWith(1));
      expect(location.search).toBe('?source=initial');
    } else escape();
    const stay = button('Stay');
    expect(stay).toHaveFocus();
    release();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.getAllByRole('dialog')).toEqual([wizard]);
    expect(stay).toHaveFocus();
    if (back) {
      await user.click(stay);
      history.go(1);
      await waitFor(() => expect(history.state.idx).toBe(1));
    } else await user.click(stay);
    expect(location.pathname + location.search).toBe('/admin/bottles?keep=1');
    expect(screen.getByText('stock.csv')).toBeVisible();
    escape();
    await user.click(button('Discard'));
    expect(opener).toHaveFocus();
    expect(warned()).toBe(false);
    history.back();
    await screen.findByText('Unit list');
    expect(history.state.idx).toBe(0);
    expect(location.search).toBe('?source=initial');
    history.forward();
    await screen.findByRole('button', { name: 'Import' });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(location.search).toBe('?keep=1');
    expect(history.state.idx).toBe(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect([previewRequest.count(), writes.count(), creates.count()]).toEqual([0, 0, 0]);
  },
);

it('guards only destructive Back steps and keeps the chosen category on refusal', async () => {
  const ref = buildCategory({ name: 'Rhum' });
  mockApiResponse('post', stockPreview, {
    ...rows,
    payload: { ...rows.payload, categories: [ref] },
    categories: [{ ref, status: 'missing', existingMatch: null }],
  });
  const user = await start();
  await user.click(button('Next'));
  const name = await screen.findByLabelText('Name');
  await user.type(name, ' Gold');
  await user.click(button('Next'));
  await user.click(button('Back'));
  await user.click(button('Back'));
  await user.click(button('Stay'));
  expect(screen.getByLabelText('Name')).toHaveValue('Rhum Gold');
  await user.click(button('Back'));
  await user.click(button('Discard'));
  expect(screen.getByText('stock.csv')).toBeVisible();
  expect(warned()).toBe(true);
});

it('cancels a slow departure on a later manual stock choice and allows leaving again', async () => {
  const ref = buildCategory({ name: 'Rhum' });
  mockApiResponse('post', stockPreview, {
    ...rows,
    payload: { ...rows.payload, categories: [ref] },
    categories: [{ ref, status: 'missing', existingMatch: null }],
  });
  const { user, finish } = openWithDelayedPage('', 'units', <BottlesPage />);
  await uploadImport(user, file);
  await user.click(button('Next'));
  const name = await screen.findByLabelText('Name');
  await user.click(link('Units'));
  await user.click(button('Leave'));
  expect(location.pathname).toBe('/admin/units');
  await act(async () => {
    change(name, 'Rum Gold');
  });
  await waitFor(() => expect(location.pathname).toBe('/admin'));
  await finish();
  expect(name).toHaveValue('Rum Gold');
  await user.click(link('Units'));
  await user.click(button('Leave'));
  await screen.findByText('Unit list');
});

const rum = buildCategory({ id: 1, name: 'Rhum' });
const gold = buildCategory({ id: 2, name: 'Gold' });
const product = {
  name: 'Reserva',
  categoryName: rum.name,
  capacityMl: 700,
  remainingPercent: 100,
  quantity: 1,
  alcoholPercentage: null,
  purchasePrice: null,
  location: null,
  openedAt: null,
  isApero: false,
  isDigestif: false,
};
const stockRows = {
  ...rows,
  payload: { version: 1, categories: [rum], bottles: [product] },
  categories: [{ ref: rum, status: 'matched', existingMatch: rum }],
  bottles: [{ ref: product, needsCategory: false, potentialDuplicates: [] }],
};
const destination = () => screen.getByRole('combobox', { name: 'Category' });

async function openStockRows(recover = false, missing = false, path = 'bottles') {
  mockApiResponse('get', '/api/categories', missing ? [gold] : [rum, gold]);
  mockApiResponse(
    'post',
    stockPreview,
    missing
      ? { ...stockRows, categories: [{ ref: rum, status: 'missing', existingMatch: null }] }
      : stockRows,
  );
  mockNetworkError('post', stockConfirm);
  const writes = captureRequest('post', stockConfirm);
  const user = await start(path);
  await user.click(button('Next'));
  await screen.findByRole('region', { name: 'Check the rows' });
  if (recover) {
    await user.click(button('Next'));
    await user.click(button('Confirm import'));
    await user.click(await screen.findByRole('button', { name: 'Preview again' }));
    await screen.findByRole('region', { name: 'Check the rows' });
  }
  return { user, writes };
}

it.each([
  [false, false],
  [true, false],
  [false, true],
  [true, true],
])(
  'treats the restored file category as unchanged during recovery=%s, missing=%s',
  async (recover, missing) => {
    const { user, writes } = await openStockRows(recover, missing);
    await user.selectOptions(destination(), 'Gold');
    const initial = missing ? 'Rhum (will be created)' : 'Rhum';
    await user.selectOptions(destination(), missing ? initial : '');
    expect(destination()).toHaveDisplayValue(initial);
    if (recover) escape();
    else await user.click(button('Back'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    if (!recover) expect(screen.getByText('stock.csv')).toBeVisible();
    expect(warned()).toBe(true);
    await user.click(link('Units'));
    await user.click(button('Stay'));
    if (recover) {
      await user.click(button('Import'));
      expect(button('Preview again')).toBeEnabled();
    }
    expect(writes.count()).toBe(Number(recover));
  },
);

it.each(['Clear', 'Bottles'])(
  'keeps recovery on category filter changes through %s and guards the next actual exit',
  async (clear) => {
    history.pushState({ idx: 0 }, '', '/admin/units?source=initial');
    const { user, writes } = await openStockRows(true);
    escape();
    const idx = window.history.state.idx;
    await user.type(screen.getByRole('combobox', { name: 'Filter by category' }), 'gol');
    await user.click(screen.getByRole('option', { name: 'Gold' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(window.location.search).toBe('?categoryId=2');
    await user.click(clear === 'Clear' ? button('Clear') : link('Bottles'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(window.location.search).toBe('');
    expect(window.history.state.idx).toBe(idx);
    await user.click(button('Import'));
    expect(button('Preview again')).toBeEnabled();
    escape();
    await user.click(link('Units'));
    await user.click(button('Stay'));
    await user.click(button('Import'));
    expect(button('Preview again')).toBeEnabled();
    escape();
    await user.click(link('Units'));
    await user.click(button('Leave'));
    await screen.findByText('Unit list');
    expect(writes.count()).toBe(1);
    expect(history.state.idx).toBe(idx + 1);
    history.back();
    await screen.findByRole('button', { name: 'Import' });
    expect(location.pathname + location.search).toBe('/admin/bottles');
    expect(history.state.idx).toBe(idx);
    history.back();
    await screen.findByText('Unit list');
    expect(location.search).toBe('?source=initial');
    expect(history.state.idx).toBe(0);
  },
);

it('clears even when the sidebar is activated before the filter render commits', async () => {
  const { user, writes } = await openStockRows(true);
  escape();
  const field = screen.getByRole('combobox', { name: 'Filter by category' });
  await user.type(field, 'gol');
  const option = screen.getByRole('option', { name: 'Gold' });
  const bottles = link('Bottles');
  act(() => {
    fireEvent.click(option);
    expect(location.search).toBe('?categoryId=2');
    fireEvent.click(bottles);
  });
  expect(location.search).toBe('');
  expect(field).toHaveValue('');
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await user.click(button('Import'));
  expect(button('Preview again')).toBeEnabled();
  expect(writes.count()).toBe(1);
});

it('keeps the normal navigation guard when the link would drop another parameter', async () => {
  const { user, writes } = await openStockRows(true, false, 'bottles?categoryId=2&keep=1');
  escape();
  await user.click(link('Bottles'));
  await user.click(button('Stay'));
  expect(location.search).toBe('?categoryId=2&keep=1');
  await user.click(button('Clear'));
  expect(location.search).toBe('?keep=1');
  await user.click(button('Import'));
  expect(button('Preview again')).toBeEnabled();
  expect(writes.count()).toBe(1);
});

it('distinguishes two dynamic file keys and keeps the selected key in the submitted row', async () => {
  const dark = buildCategory({ id: 3, name: 'Dark' });
  const categories = [rum, dark];
  mockApiResponse('get', '/api/categories', []);
  mockApiResponse('post', stockPreview, {
    ...stockRows,
    payload: { ...stockRows.payload, categories },
    categories: categories.map((ref) => ({ ref, status: 'missing', existingMatch: null })),
  });
  mockApiResponse('post', stockConfirm, completed, 201);
  const writes = captureRequest('post', stockConfirm);
  const user = await start();
  await user.click(button('Next'));
  await screen.findByRole('region', { name: 'Check the rows' });
  await user.selectOptions(destination(), 'Dark (will be created)');
  await user.click(button('Back'));
  await user.click(button('Stay'));
  await user.click(button('Next'));
  await user.click(button('Confirm import'));
  expect(await writes.body).toMatchObject({
    resolutions: { bottles: { 0: { action: 'import', categoryName: 'dark' } } },
  });
  await screen.findByRole('region', { name: /1 bottle imported/ });
  expect(writes.count()).toBe(1);
});

it('distinguishes an explicit stock id from the original category name until a row is restored', async () => {
  const { user } = await openStockRows();
  await user.selectOptions(destination(), 'Gold');
  await user.selectOptions(destination(), 'Rhum');
  await user.click(button('Back'));
  await user.click(button('Stay'));
  await user.click(button('Skip Reserva'));
  await user.click(button('Back'));
  await user.click(button('Stay'));
  await user.click(button('Restore Reserva'));
  await user.click(button('Back'));
  expect(screen.getByText('stock.csv')).toBeVisible();
});

it('restores the initial unassigned category for ambiguous matches', async () => {
  const ref = { ...rum, name: 'rhum' };
  const matches = [rum, { ...gold, name: 'RHUM' }];
  mockApiResponse('get', '/api/categories', matches);
  mockApiResponse('post', stockPreview, {
    ...rows,
    payload: { ...rows.payload, categories: [ref] },
    categories: [{ ref, status: 'ambiguous', existingMatch: null, ambiguousMatches: matches }],
  });
  const user = await start();
  await user.click(button('Next'));
  await user.click(await screen.findByRole('button', { name: 'Create' }));
  await user.click(button('Use existing'));
  expect(button('Next')).toBeDisabled();
  await user.click(button('Back'));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.getByText('stock.csv')).toBeVisible();
});

it('does not cancel departure on a repeated Create choice', async () => {
  mockApiResponse('post', stockPreview, {
    ...rows,
    payload: { ...rows.payload, categories: [rum] },
    categories: [{ ref: rum, status: 'missing', existingMatch: null }],
  });
  const { user, finish } = openWithDelayedPage('', 'units', <BottlesPage />);
  await uploadImport(user, file);
  await user.click(button('Next'));
  const name = await screen.findByLabelText('Name');
  change(name, 'Rum Gold');
  change(name, 'Rhum');
  await user.click(link('Units'));
  await user.click(button('Leave'));
  await user.click(button('Create'));
  await finish();
  await screen.findByText('Unit list');
});

it.each(['release', 'stay', 'discard'])(
  'does not revive an old stock check after %s',
  async (order) => {
    const { user, writes } = await openStockRows(true);
    await user.selectOptions(destination(), 'Gold');
    const release = holdApiResponse('get', '/api/bottles', []);
    const reads = captureRequest('get', '/api/bottles');
    await user.click(button('Next'));
    await screen.findByRole('region', { name: /Checking stock in/ });
    escape();
    expect(button('Stay')).toHaveFocus();
    if (order !== 'release') await user.click(button(order === 'stay' ? 'Stay' : 'Discard'));
    release();
    if (order === 'discard') {
      await user.click(button('Import'));
      await screen.findByRole('region', { name: 'Import outcome unknown' });
      expect(screen.queryByRole('button', { name: 'Confirm import' })).toBeNull();
    } else {
      await screen.findByRole('region', { name: 'Import summary' });
      expect(screen.queryByRole('alertdialog')).toBeNull();
      await user.click(button('Back'));
      expect(destination()).toHaveDisplayValue('Gold');
    }
    expect([writes.count(), reads.count()]).toEqual([1, 1]);
  },
);

it('keeps a closed bottle session protected on page exit and never resends a lost confirmation', async () => {
  mockApiResponse('post', stockPreview, rows);
  mockNetworkError('post', stockConfirm);
  const writes = captureRequest('post', stockConfirm);
  const user = await start();
  await user.click(button('Next'));
  await screen.findByRole('region', { name: 'Check the rows' });
  await user.click(button('Next'));
  await user.click(button('Confirm import'));
  await screen.findByRole('region', { name: 'Import outcome unknown' });
  escape();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(button('Import')).toHaveFocus();
  expect(warned()).toBe(true);
  await user.click(button('Import'));
  expect(button('Preview again')).toBeEnabled();
  escape();
  await user.click(link('Units'));
  await user.click(button('Stay'));
  await user.click(button('Import'));
  expect(button('Preview again')).toBeEnabled();
  await user.click(link('Units'));
  await user.click(button('Leave'));
  expect(await screen.findByText('Unit list')).toBeVisible();
  expect(writes.count()).toBe(1);
});

it('does not warn for the recovery notice alone once the selected file is gone', async () => {
  mockApiResponse('post', stockPreview, rows);
  mockNetworkError('post', stockConfirm);
  const writes = captureRequest('post', stockConfirm);
  const user = await start();
  await user.click(button('Next'));
  await screen.findByRole('region', { name: 'Check the rows' });
  await user.click(button('Next'));
  await user.click(button('Confirm import'));
  await screen.findByRole('region', { name: 'Import outcome unknown' });
  await user.click(await screen.findByRole('button', { name: 'Preview again' }));
  await screen.findByRole('region', { name: 'Check the rows' });
  await user.click(button('Back'));
  fireEvent.change(getFileInput(), { target: { files: [new File(['bad'], 'wrong.txt')] } });
  await user.click(button('Discard'));
  expect(warned()).toBe(false);
  escape();
  await user.click(link('Units'));
  await screen.findByText('Unit list');
  expect(writes.count()).toBe(1);
});

it('keeps the submitted bottle session across Escape and clears the guard on success', async () => {
  mockApiResponse('post', stockPreview, rows);
  const release = holdApiResponse('post', stockConfirm, completed, 201);
  const user = await start();
  await user.click(button('Next'));
  await screen.findByRole('region', { name: 'Check the rows' });
  await user.click(button('Next'));
  await user.click(button('Confirm import'));
  escape();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(warned()).toBe(true);
  await user.click(button('Import'));
  expect(screen.queryByRole('button', { name: 'Confirm import' })).toBeNull();
  release();
  await screen.findByRole('region', { name: /1 bottle imported/ });
  expect(warned()).toBe(false);
  escape();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});
