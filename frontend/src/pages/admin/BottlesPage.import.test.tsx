import { afterEach, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { createQueryClient } from '../../queries/queryClient';
import { qk } from '../../queries/keys';
import { buildBottle, buildCategory } from '../../test/factories';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import { server } from '../../test/msw/server';
import {
  captureRequest,
  holdApiResponse,
  mockApiError,
  mockApiResponse,
  mockNetworkError,
} from '../../test/msw/utils';
import { act, fireEvent, screen, waitFor, within } from '../../test/test-utils';
import type { BottleImportPreviewResponse } from '../../types';
import '../../i18n/admin';
import BottlesPage from './BottlesPage';

const stock = '/api/bottles';
const preview = stock + '/import/preview';
const confirm = stock + '/import/confirm';
const categories = '/api/categories';
const rum = buildCategory({ id: 1, name: 'Rum' });
const gold = buildCategory({ id: 2, name: 'Gold' });
const file = new File(['mock'], 'stock.csv');
const record = {
  name: 'Reserve',
  categoryName: rum.name,
  capacityMl: 700,
  remainingPercent: 100,
  alcoholPercentage: null,
  purchasePrice: null,
  location: null,
  openedAt: null,
  isApero: false,
  isDigestif: false,
  quantity: 2,
};
const imported = [1, 2].map((id) => buildBottle({ ...record, id, category: gold }));
const done = { created: { bottles: 2 }, skippedNoCategory: 0, duplicatesCreated: 0 };

function rows(quantities = [2], existing = rum, duplicates = 0): BottleImportPreviewResponse {
  const bottles = quantities.map((quantity) => ({ ...record, quantity }));
  const potentialDuplicates = Array.from({ length: duplicates }, (_, index) => ({
    ...record,
    id: index + 1,
  }));
  return {
    payload: { version: 1, categories: [rum], bottles },
    categories: [{ ref: rum, status: 'matched', existingMatch: existing }],
    bottles: bottles.map((ref) => ({ ref, needsCategory: false, potentialDuplicates })),
    errors: [],
    warnings: [],
  };
}

afterEach(() => {
  onlineManager.setOnline(true);
  clearToasts();
});

const dialog = () => within(screen.getByRole('dialog'));
const button = (name: string) => dialog().getByRole('button', { name });
const destination = () => dialog().getByRole('combobox', { name: 'Category' });
async function focused(name: string | RegExp) {
  expect(await dialog().findByRole('region', { name })).toHaveFocus();
}

async function start(initial = rows()) {
  const client = createQueryClient();
  const user = userEvent.setup();
  mockApiResponse('get', stock, []);
  mockApiResponse('get', categories, [rum, gold]);
  mockApiResponse('get', '/api/category-types', []);
  mockApiResponse('post', preview, initial);
  const initialRead = captureRequest('get', stock);
  const previews = captureRequest('post', preview);
  renderWithFeedback(<BottlesPage />, { queryClient: client });
  const opener = screen.getByRole('button', { name: 'Import' });
  const open = () => user.click(opener);
  async function close(by: 'cross' | 'escape') {
    if (by === 'cross') await user.click(dialog().getAllByRole('button', { name: 'Close' })[0]!);
    else fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  }
  async function choose() {
    const input = screen.getByRole('dialog').querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error('Missing file input');
    await user.upload(input, file);
    await user.click(button('Next'));
    await focused('Check the rows');
  }
  async function submit() {
    await user.click(button('Next'));
    await focused('Import summary');
    await user.click(button('Confirm import'));
  }
  await open();
  await choose();
  expect(initialRead.count()).toBe(1);
  expect(previews.count()).toBe(1);
  return { user, client, open, close, choose, submit, previews, initialRead };
}

it('keeps a pending POST across the cross and Escape, then restores late success and the updated list', async () => {
  const { client, user, open, close, submit, previews } = await start();
  await user.selectOptions(destination(), 'Gold');
  const release = holdApiResponse('post', confirm, done, 201);
  const attempts = captureRequest('post', confirm);
  mockApiResponse('get', stock, imported);
  const reads = captureRequest('get', stock);
  await submit();
  await focused('Importing...');
  await close('cross');
  await open();
  await focused('Importing...');
  expect(dialog().queryByText('Confirm import')).toBeNull();
  expect(dialog().queryByText('Next')).toBeNull();
  expect(reads.count()).toBe(0);
  await close('escape');
  release();
  await waitFor(() => expect(client.getQueryData(qk.bottles)).toMatchObject({ bottles: imported }));
  await open();
  await focused('2 bottles imported');
  await close('cross');
  await open();
  await focused('Choose a file');
  expect([previews.count(), attempts.count(), reads.count()]).toEqual([1, 1, 1]);
});

it('restores a failed check even when both the POST and GET settle behind the closed dialog', async () => {
  const { user, client, open, close, submit, previews } = await start();
  const lose = holdApiResponse('post', confirm, { error: 'Timeout' }, 504);
  const attempts = captureRequest('post', confirm);
  const fail = holdApiResponse('get', stock, { error: 'Unavailable' }, 503);
  const reads = captureRequest('get', stock);
  await submit();
  await close('escape');
  lose();
  await waitFor(() => expect(reads.count()).toBe(1));
  await open();
  await focused('Checking stock…');
  await close('cross');
  fail();
  await waitFor(() => expect(client.getQueryState(qk.bottles)?.status).toBe('error'));
  await open();
  await focused(/Could not check stock/);
  await close('escape');
  await open();
  await focused(/Could not check stock/);
  expect(dialog().queryByText('Confirm import')).toBeNull();
  expect(dialog().queryByText('Preview again')).toBeNull();
  mockApiResponse('get', stock, imported);
  const retry = captureRequest('get', stock);
  await user.click(button('Check stock again'));
  await focused('Import outcome unknown');
  expect(client.getQueryData(qk.bottles)).toMatchObject({ bottles: imported });
  await user.click(button('Preview again'));
  await focused('Check the rows');
  await user.click(button('Next'));
  await close('cross');
  await open();
  await focused('Import outcome unknown');
  expect(dialog().queryByText('Confirm import')).toBeNull();
  expect([previews.count(), attempts.count(), reads.count(), retry.count()]).toEqual([2, 1, 1, 1]);
});

it('checks offline despite a fresh cache and a pending read, without queuing a POST for reconnect', async () => {
  const { user, client, submit, previews } = await start();
  const release = holdApiResponse('get', stock, [buildBottle({ name: 'Old' })]);
  const pending = captureRequest('get', stock);
  const earlier = client.refetchQueries({ queryKey: qk.bottles });
  await pending.url;
  mockNetworkError('post', confirm);
  const attempts = captureRequest('post', confirm);
  mockNetworkError('get', stock);
  const failed = captureRequest('get', stock);
  onlineManager.setOnline(false);
  await submit();
  await focused(/Could not check stock/);
  release();
  await earlier;
  expect(client.getQueryData(qk.bottles)).toMatchObject({ bottles: [] });
  expect([pending.count(), failed.count()]).toEqual([1, 1]);
  mockApiResponse('get', stock, imported);
  const reads = captureRequest('get', stock);
  await act(async () => onlineManager.setOnline(true));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  await focused(/Could not check stock/);
  // Reconnecting refreshes the page in the background, not the wizard's snapshot.
  expect(reads.count()).toBe(1);
  expect(client.getQueryData(qk.bottles)).toMatchObject({ bottles: imported });
  await user.click(button('Check stock again'));
  await focused('Import outcome unknown');
  expect(client.getQueryData(qk.bottles)).toMatchObject({ bottles: imported });
  expect([previews.count(), attempts.count(), reads.count()]).toEqual([1, 1, 2]);
});

it('clears the expired session without another authenticated read on a 401', async () => {
  localStorage.setItem('token', 'synthetic');
  const { submit, initialRead } = await start();
  mockApiError('post', confirm, 401, 'Session expired');
  const attempts = captureRequest('post', confirm);
  await submit();
  await focused('Import error');
  expect(localStorage.getItem('token')).toBeNull();
  expect([attempts.count(), initialRead.count()]).toEqual([1, 1]);
});

it('keeps the cross-category snapshot through reselection, fresh choices and a later refusal', async () => {
  const { user, choose, submit } = await start(rows([2, 1]));
  await user.selectOptions(dialog().getAllByRole('combobox', { name: 'Category' })[0]!, 'Gold');
  await user.click(dialog().getAllByRole('button', { name: 'Skip Reserve' })[1]!);
  mockApiResponse('get', stock, [
    ...imported,
    buildBottle({ ...record, id: 3, category: gold, remainingPercent: 0 }),
    buildBottle({ ...record, id: 4, category: rum, remainingPercent: 0 }),
    buildBottle({ ...record, id: 5, category: gold, capacityMl: 500 }),
  ]);
  mockNetworkError('post', confirm);
  const lost = captureRequest('post', confirm);
  await submit();
  await focused('Import outcome unknown');
  expect(await lost.body).toMatchObject({
    resolutions: {
      bottles: { 0: { action: 'import', categoryId: gold.id }, 1: { action: 'skip' } },
    },
  });
  const matches = dialog().getAllByRole('listitem');
  expect(matches).toHaveLength(2);
  expect(matches[0]).toHaveTextContent('Gold');
  expect(matches[0]).toHaveTextContent('Total recorded 3 · Available 2 · Empty in history 1');
  expect(matches[1]).toHaveTextContent('Rum');
  expect(matches[1]).toHaveTextContent('Total recorded 1 · Available 0 · Empty in history 1');
  mockApiResponse('post', preview, rows([2, 1], rum, 1));
  await user.click(button('Preview again'));
  await focused('Check the rows');
  await user.click(button('Back'));
  await choose();
  const choices = dialog().getAllByRole('combobox', { name: 'Category' });
  for (const choice of choices) expect(choice).toHaveDisplayValue('Rum');
  expect(dialog().getAllByText('1 existing duplicate')).toHaveLength(2);
  await user.selectOptions(choices[0]!, 'Gold');
  await user.click(button('Next'));
  await focused('Import summary');
  expect(dialog().getByRole('alert')).toHaveTextContent('Import outcome unknown');
  await user.click(dialog().getByText('Stock checked for “stock.csv”'));
  expect(dialog().getByText(/Total recorded 3/)).toBeVisible();
  mockApiError('post', confirm, 409, 'Conflict');
  const refused = captureRequest('post', confirm);
  await user.click(button('Confirm import'));
  await focused('Import error');
  expect(dialog().getByText(/The last attempt was rejected/)).toBeVisible();
  expect(dialog().getByText('Import outcome unknown')).toBeVisible();
  expect(dialog().getByText('Stock checked for “stock.csv”')).toBeVisible();
  expect([lost.count(), refused.count()]).toEqual([1, 1]);
});

it.each(['204', 'incomplete', 'invalid row'])(
  'retains the file and warning on a %s preview after a partial confirmation',
  async (failure) => {
    const { user, submit } = await start();
    mockApiResponse('post', confirm, { created: { bottles: 2 } }, 201);
    const attempts = captureRequest('post', confirm);
    await submit();
    await focused('Import outcome unknown');
    const invalid = failure === 'incomplete' ? { payload: {} } : { ...rows(), bottles: [{}] };
    server.use(
      http.post(preview, () =>
        failure === '204' ? new HttpResponse(null, { status: 204 }) : HttpResponse.json(invalid),
      ),
    );
    const fresh = captureRequest('post', preview);
    await user.click(button('Preview again'));
    await focused('Could not parse the file');
    expect(dialog().getByText('stock.csv')).toBeVisible();
    expect(dialog().getByText('Import outcome unknown')).toBeVisible();
    expect(button('Next')).toBeEnabled();
    expect(dialog().queryByText('Confirm import')).toBeNull();
    expect([fresh.count(), attempts.count()]).toEqual([1, 1]);
  },
);

it.each(['failed', 'stale', 'late'])(
  'blocks a destination missing from a %s category list until refreshed',
  async (mode) => {
    const { user, submit } = await start();
    const newRum = buildCategory({ id: 3, name: 'Rum' });
    const updated = [gold, newRum];
    const release = holdApiResponse(
      'get',
      categories,
      mode === 'late' ? updated : [rum, gold],
      mode === 'failed' ? 403 : 200,
    );
    const lists = captureRequest('get', categories);
    mockNetworkError('post', confirm);
    const attempts = captureRequest('post', confirm);
    await submit();
    await focused('Import outcome unknown');
    mockApiResponse('post', preview, rows([2], newRum));
    await user.click(button('Preview again'));
    await focused('Check the rows');
    expect(dialog().getByText('Updating categories…')).toBeVisible();
    expect(button('Next')).toBeDisabled();
    release();
    if (mode !== 'late') {
      await dialog().findByText(/The category list is incomplete/);
      expect(button('Next')).toBeDisabled();
      mockApiResponse('get', categories, updated);
      await user.click(button('Refresh categories'));
    }
    await waitFor(() => expect(button('Next')).toBeEnabled());
    await focused('Check the rows');
    expect(destination()).toHaveDisplayValue('Rum');
    expect([lists.count(), attempts.count()]).toEqual([1, 1]);
  },
);

it('keeps the snapshot distinct from an update received after the preview', async () => {
  const { user, client, submit, previews } = await start();
  mockNetworkError('post', confirm);
  const attempts = captureRequest('post', confirm);
  await submit();
  await focused('Import outcome unknown');
  await user.click(button('Preview again'));
  await focused('Check the rows');
  mockApiResponse('get', stock, imported);
  await act(async () => {
    await client.refetchQueries({ queryKey: qk.bottles });
  });
  expect(client.getQueryData(qk.bottles)).toMatchObject({ bottles: imported });
  await user.click(dialog().getByText('Stock checked for “stock.csv”'));
  expect(dialog().getByText(/No bottles with the same name/)).toBeVisible();
  expect(dialog().getByText('Import outcome unknown')).toBeVisible();
  expect([previews.count(), attempts.count()]).toEqual([2, 1]);
});

it('keeps the 50 + 10 batches distinct when a late write appears only on the next preview', async () => {
  const { user, submit, initialRead } = await start(rows([50, 10]));
  await user.click(dialog().getAllByRole('button', { name: 'Skip Reserve' })[1]!);
  mockNetworkError('post', confirm);
  const first = captureRequest('post', confirm);
  await submit();
  await focused('Import outcome unknown');
  expect(await first.body).toMatchObject({
    resolutions: { bottles: { 0: { action: 'import' }, 1: { action: 'skip' } } },
  });
  expect(dialog().getByText(/No bottles with the same name/)).toBeVisible();
  mockApiResponse('post', preview, rows([50, 10], rum, 50));
  await user.click(button('Preview again'));
  await focused('Check the rows');
  expect(dialog().getAllByText('50 existing duplicates')).toHaveLength(2);
  await user.click(dialog().getAllByRole('button', { name: 'Skip Reserve' })[0]!);
  await user.click(button('Next'));
  await focused('Import summary');
  expect(dialog().getByText('10')).toBeVisible();
  await user.click(dialog().getByText('Stock checked for “stock.csv”'));
  expect(dialog().getByText(/No bottles with the same name/)).toBeVisible();
  expect([first.count(), initialRead.count()]).toEqual([1, 2]);
  mockApiResponse('post', confirm, { ...done, created: { bottles: 10 } }, 201);
  const next = captureRequest('post', confirm);
  await user.click(button('Confirm import'));
  await focused('10 bottles imported');
  expect(await next.body).toMatchObject({
    resolutions: { bottles: { 0: { action: 'skip' }, 1: { action: 'import' } } },
  });
  expect(next.count()).toBe(1);
});
