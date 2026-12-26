import { afterEach, describe, expect, it } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import MenuEditPage from '../../../pages/admin/MenuEditPage';
import MenuBottleEditPage from '../../../pages/admin/MenuBottleEditPage';
import { qk } from '../../../queries/keys';
import { createQueryClient } from '../../../queries/queryClient';
import {
  buildMenu,
  buildMenuBottle,
  buildMenuCocktail,
  buildMenuSection,
} from '../../../test/factories';
import { ConfirmProvider } from '../../../contexts/ConfirmContext';
import { server } from '../../../test/msw/server';
import {
  captureRequest,
  errorResponse,
  holdApiResponse,
  mockApiError,
  mockApiResponse,
  mockRateLimited,
  rateLimitedResponse,
} from '../../../test/msw/utils';
import { act, render, screen, waitFor, within } from '../../../test/test-utils';
import { menuEditorPath } from './bottleMenuType';

const editors = [
  {
    name: 'cocktails',
    Page: MenuEditPage,
    menu: buildMenu({ id: 1, cocktails: [buildMenuCocktail({ cocktail: { name: 'Spritz' } })] }),
  },
  {
    name: 'bottles',
    Page: MenuBottleEditPage,
    menu: buildMenu({
      id: 1,
      type: 'APEROS',
      slug: 'summer',
      bottles: [buildMenuBottle({ id: 8, bottle: { name: 'Spritz' } })],
    }),
  },
];

const failures = [
  { reason: 'a 429', attempts: 1, fail: () => rateLimitedResponse(10) },
  { reason: 'three 500s', attempts: 3, fail: () => errorResponse(500, 'Unavailable') },
  { reason: 'three dropped connections', attempts: 3, fail: () => HttpResponse.error() },
];

const path = '/api/menus/1';
const removePath = '/api/menu-bottles/menu/1/entries/remove';
const remove = { name: 'Remove Spritz from the menu' };
const description = { name: 'Description' };
const firstPath = '/api/menu-sections/menu/1/sections';
const nextPath = '/api/menu-sections/menu/2/sections';
const add = { name: 'Add a section' };

afterEach(() => {
  onlineManager.setOnline(true);
});

describe.each(editors)('Menu editor: $name', ({ Page, menu }) => {
  const other = buildMenu({ id: 2, type: menu.type, slug: 'winter', description: 'Another menu' });

  function openEditor() {
    const user = userEvent.setup();
    const queryClient = createQueryClient();
    // Keep the production retry policy, without waiting for its backoff.
    queryClient.setQueryDefaults(qk.menu(1), { retryDelay: 0 });
    queryClient.setQueryData(qk.menu(2), other);
    const put = captureRequest('put', path);
    const post = captureRequest('post', removePath);
    const checkRemoval = async () => {
      if (menu.type === 'COCKTAILS') {
        expect(put.count()).toBe(1);
        expect(await put.body).toEqual({ cocktails: [], compositionVersion: 'version-1' });
        expect(post.count()).toBe(0);
      } else {
        expect(post.count()).toBe(1);
        expect(await post.body).toEqual({ ids: [8] });
        expect(put.count()).toBe(0);
      }
    };
    window.history.pushState({ idx: 0 }, '', menuEditorPath(other));
    window.history.pushState({ idx: 1 }, '', menuEditorPath(menu));
    render(
      <ConfirmProvider>
        <Routes>
          <Route path="/admin/menus/:id/bottles?" element={<Page />} />
        </Routes>
      </ConfirmProvider>,
      { queryClient },
    );
    return { user, queryClient, checkRemoval };
  }

  async function removeWithDraft(failures: (() => Response)[]) {
    let reads = 0;
    server.use(
      http.get(path, () => {
        reads++;
        if (reads === 1) return HttpResponse.json({ ...menu, description: 'Saved' });
        return (
          failures.shift()?.() ??
          HttpResponse.json({ ...menu, description: 'Saved', cocktails: [], bottles: [] })
        );
      }),
    );
    const editor = openEditor();
    const field = await screen.findByRole('textbox', description);
    await editor.user.clear(field);
    await editor.user.type(field, 'Draft');
    await editor.user.click(screen.getByRole('button', remove));
    return { ...editor, field, reads: () => reads };
  }

  it.each(failures)(
    'keeps the draft through $reason and a manual retry',
    async ({ fail, attempts }) => {
      const { user, field, reads, checkRemoval } = await removeWithDraft(
        Array(attempts).fill(fail),
      );
      const alert = await screen.findByRole('alert');
      expect(reads()).toBe(1 + attempts);
      expect(field).toBeInTheDocument();
      expect(field).toHaveValue('Draft');
      expect(alert).toHaveTextContent(
        'This menu could not be refreshed. Your edits are still here.',
      );
      await user.click(within(alert).getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      expect(await screen.findByRole('textbox', description)).toHaveValue('Draft');
      expect(screen.getByRole('textbox', description)).toBe(field);
      expect(screen.queryByRole('button', remove)).not.toBeInTheDocument();
      expect(reads()).toBe(2 + attempts);
      await checkRemoval();
    },
  );

  it('keeps the draft when the first automatic retry succeeds', async () => {
    const { field, reads, queryClient, checkRemoval } = await removeWithDraft([
      () => errorResponse(500, 'Unavailable'),
    ]);
    await waitFor(() => expect(reads()).toBe(3));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', description)).toBe(field);
    expect(field).toHaveValue('Draft');
    await checkRemoval();
  });

  it('pauses the refresh offline and resumes without another removal', async () => {
    const goOffline = () => {
      onlineManager.setOnline(false);
      return undefined;
    };
    server.use(http.put(path, goOffline), http.post(removePath, goOffline));
    const { field, reads, queryClient, checkRemoval } = await removeWithDraft([]);
    await waitFor(() => expect(queryClient.getQueryState(qk.menu(1))?.fetchStatus).toBe('paused'));
    expect(reads()).toBe(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', description)).toBe(field);
    onlineManager.setOnline(true);
    await waitFor(() => expect(reads()).toBe(2));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.getByRole('textbox', description)).toHaveValue('Draft');
    await checkRemoval();
  });

  it('retries an initial failure without offering a blank form', async () => {
    let reads = 0;
    server.use(
      http.get(path, () => (++reads === 1 ? rateLimitedResponse(10) : HttpResponse.json(menu))),
    );
    const { user } = openEditor();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This menu could not be loaded.');
    expect(screen.queryByRole('textbox', description)).not.toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', remove)).toBeInTheDocument();
    expect(reads).toBe(2);
  });

  it('does not carry the draft or error to a different cached menu', async () => {
    await removeWithDraft([() => rateLimitedResponse(10)]);
    await screen.findByRole('alert');
    window.history.back();
    expect(await screen.findByDisplayValue('Another menu')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('leaves a refused section draft behind when going back to a cached menu', async () => {
    const section = buildMenuSection({ menuId: 2, name: 'Winter drinks' });
    mockApiResponse('get', path, menu);
    mockApiError('post', firstPath, 409, 'Section already exists');
    mockApiResponse('post', nextPath, section, 201);
    mockApiResponse('get', '/api/menus/2', { ...other, sections: [section] });
    const first = captureRequest('post', firstPath);
    const next = captureRequest('post', nextPath);
    const nextRead = captureRequest('get', '/api/menus/2');
    const { user } = openEditor();
    await user.click(await screen.findByRole('button', add));
    const dialog = within(screen.getByRole('dialog'));
    mockRateLimited('get', path, 10);
    const refresh = captureRequest('get', path);
    await user.type(dialog.getByRole('textbox'), 'Summer drinks{Enter}');
    await dialog.findByText('Section already exists');
    expect(dialog.getByRole('textbox')).toHaveValue('Summer drinks');
    expect(dialog.getByRole('button', { name: 'Dismiss error' })).toHaveFocus();
    expect(screen.getByText(/This menu could not be refreshed/)).toBeInTheDocument();
    expect(await first.body).toEqual({ name: 'Summer drinks' });
    expect(refresh.count()).toBe(1);

    // History navigation can leave a native modal open without clicking the page behind it.
    window.history.back();
    await screen.findByDisplayValue('Another menu');
    expect(nextRead.count()).toBe(0);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue('Summer drinks')).not.toBeInTheDocument();
    expect(screen.queryByText('Section already exists')).not.toBeInTheDocument();
    expect(screen.queryByText(/This menu could not be refreshed/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', add));
    const fresh = within(screen.getByRole('dialog'));
    expect(fresh.getByRole('textbox')).toHaveValue('');
    expect(fresh.getByRole('alert')).toBeEmptyDOMElement();
    await user.click(fresh.getByRole('button', { name: 'Create' }));
    expect(next.count()).toBe(0);
    await user.type(fresh.getByRole('textbox'), 'Winter drinks{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Winter drinks')).toBeInTheDocument();
    expect(await next.body).toEqual({ name: 'Winter drinks' });
    expect(first.count()).toBe(1);
    expect(next.count()).toBe(1);
    expect(nextRead.count()).toBe(1);
  });

  it.each([201, 409])(
    'keeps the next menu independent of a late section response (%i)',
    async (status) => {
      mockApiResponse('get', path, menu);
      const release = holdApiResponse(
        'post',
        firstPath,
        status === 201
          ? buildMenuSection({ menuId: 1, name: 'Summer drinks' })
          : { error: 'Old refusal' },
        status,
      );
      const first = captureRequest('post', firstPath);
      const next = captureRequest('post', nextPath);
      const { user, queryClient } = openEditor();
      await user.click(await screen.findByRole('button', add));
      await user.type(
        within(screen.getByRole('dialog')).getByRole('textbox'),
        'Summer drinks{Enter}',
      );
      expect(await first.body).toEqual({ name: 'Summer drinks' });
      window.history.back();
      await screen.findByDisplayValue('Another menu');
      await user.click(screen.getByRole('button', add));
      const fresh = within(screen.getByRole('dialog'));
      await user.type(fresh.getByRole('textbox'), 'Winter drinks');
      release();
      await waitFor(() => expect(queryClient.isMutating()).toBe(0));
      expect(queryClient.getQueryState(qk.menu(1))?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(qk.menu(2))?.isInvalidated).toBe(false);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(fresh.getByRole('textbox')).toHaveValue('Winter drinks');
      expect(fresh.getByRole('alert')).toBeEmptyDOMElement();
      expect(next.count()).toBe(0);
    },
  );

  it('stops editing a menu that no longer exists', async () => {
    const { reads, queryClient, checkRemoval } = await removeWithDraft([
      () => errorResponse(404, 'Not found'),
      () => rateLimitedResponse(10),
    ]);
    expect(await screen.findByRole('alert')).toHaveTextContent('This menu does not exist.');
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', description)).not.toBeInTheDocument();
    expect(reads()).toBe(2);
    // A later failure must not bring the deleted menu back from the cache.
    await act(() => queryClient.refetchQueries({ queryKey: qk.menu(1) }));
    expect(reads()).toBe(3);
    expect(screen.queryByRole('textbox', description)).not.toBeInTheDocument();
    await checkRemoval();
  });
});
