import { onlineManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmProvider, useConfirm } from '../../contexts/ConfirmContext';
import i18n from '../../i18n';
import SettingsPage from '../../pages/admin/SettingsPage';
import { currentTokenSession } from '../../queries/apiTokens';
import { qk } from '../../queries/keys';
import { createQueryClient } from '../../queries/queryClient';
import { AppProviders } from '../../test/appProviders';
import { axe } from '../../test/axe';
import { buildApiToken } from '../../test/factories';
import {
  captureRequest,
  holdApiResponse,
  mockApiResponse,
  mockRateLimited,
} from '../../test/msw/utils';
import { act, fireEvent, render, screen, waitFor, within } from '../../test/test-utils';
import { toast } from '../ui/ToastStore';
import ApiTokenSettings from './ApiTokenSettings';

const path = '/api/api-tokens';
const previous = buildApiToken({ id: 7, name: 'Report' });
const next = buildApiToken({ id: 8, name: 'Current list' });

beforeEach(() => {
  localStorage.setItem('token', 'first');
  vi.spyOn(toast, 'success').mockReturnValue('success');
  vi.spyOn(toast, 'error').mockReturnValue('error');
});

afterEach(() => {
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

function open() {
  const queryClient = createQueryClient();
  render(
    <ConfirmProvider>
      <ApiTokenSettings />
    </ConfirmProvider>,
    { queryClient },
  );
  return queryClient;
}

function changeSession(remove: boolean) {
  if (remove) localStorage.removeItem('token');
  else localStorage.setItem('token', 'second');
}

function notifySessionChange(remove: boolean) {
  changeSession(remove);
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'token' }));
  });
}

async function openWithSiteDraft(
  user: ReturnType<typeof userEvent.setup>,
  queryClient?: ReturnType<typeof createQueryClient>,
) {
  render(
    <AppProviders>
      <ConfirmProvider>
        <SettingsPage />
      </ConfirmProvider>
    </AppProviders>,
    { queryClient },
  );
  const site = await screen.findByLabelText<HTMLInputElement>(/Site Name/);
  await user.clear(site);
  await user.type(site, 'Unsaved name');
  return site;
}

async function reopen(remove: boolean) {
  const user = userEvent.setup();
  const alert = await screen.findByRole('alert', { name: 'API tokens' });
  expect(alert).toHaveTextContent('Your session has changed');
  expect(screen.queryByText(previous.name)).not.toBeInTheDocument();
  expect(screen.queryByLabelText(/Token name/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText('New token') === null).toBe(true);
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
  mockApiResponse('get', path, [next]);
  const reads = captureRequest('get', path);
  const button = within(alert).getByRole('button', { name: 'Reopen API tokens' });
  if (remove) {
    await user.click(button);
    expect(alert).toHaveTextContent('Sign in');
    expect(reads.count()).toBe(0);
    changeSession(false);
  }
  await user.click(button);
  expect(await screen.findByText(next.name)).toBeVisible();
  expect(screen.getByLabelText(/Token name/)).toHaveValue('');
  expect(screen.queryByLabelText('New token') === null).toBe(true);
  expect(reads.count()).toBe(1);
}

describe.each([true, false])('storage changed while mounted (removed: %s)', (remove) => {
  it.each(['offline', '429'])('blocks a stale GET after %s', async (phase) => {
    const user = userEvent.setup();
    if (phase === 'offline') onlineManager.setOnline(false);
    else mockRateLimited('get', path, 5);
    const client = open();
    const key = qk.apiTokens(currentTokenSession());
    if (phase === 'offline') expect(client.getQueryState(key)?.fetchStatus).toBe('paused');
    else await screen.findByRole('button', { name: 'Retry' });
    changeSession(remove);
    mockApiResponse('get', path, [next]);
    const stale = captureRequest('get', path);
    if (phase === 'offline') await act(async () => onlineManager.setOnline(true));
    else await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect.soft(stale.count()).toBe(0);
    expect(client.getQueryData(key) === undefined).toBe(true);
    await reopen(remove);
  });

  it.each([200, 401])(
    'discards a late GET %i before it can populate the old key',
    async (status) => {
      const finish = holdApiResponse(
        'get',
        path,
        status === 200 ? [previous] : { error: 'Expired' },
        status,
      );
      const reads = captureRequest('get', path);
      const client = open();
      const key = qk.apiTokens(currentTokenSession());
      await reads.body;
      changeSession(remove);
      finish();
      await waitFor(() => expect(client.isFetching()).toBe(0));
      expect(client.getQueryData(key) === undefined).toBe(true);
      expect(Boolean(localStorage.getItem('token'))).toBe(!remove);
      expect(reads.count()).toBe(1);
      await reopen(remove);
    },
  );

  it.each(['post', 'delete'] as const)(
    'blocks a stale %s at submit or confirmation',
    async (method) => {
      const user = userEvent.setup();
      mockApiResponse('get', path, [previous]);
      const writes = captureRequest(method, method === 'post' ? path : path + '/7');
      open();
      await screen.findByText(previous.name);
      await user.type(screen.getByLabelText(/Token name/), 'Draft A');
      if (method === 'delete')
        await user.click(screen.getByRole('button', { name: 'Revoke Report' }));
      changeSession(remove);
      if (method === 'post') await user.click(screen.getByRole('button', { name: 'Create token' }));
      else
        await user.click(
          within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Revoke' }),
        );
      await reopen(remove);
      expect(writes.count()).toBe(0);
      if (method === 'post') {
        const fresh = buildApiToken({ name: 'New script' });
        mockApiResponse('get', path, [next, fresh]);
        await user.type(screen.getByLabelText(/Token name/), fresh.name);
        await user.click(screen.getByRole('button', { name: 'Create token' }));
        await screen.findByLabelText('New token');
        expect(await within(screen.getByRole('list')).findByText(fresh.name)).toBeVisible();
        expect(await writes.body).toMatchObject({ name: fresh.name });
        expect(writes.count()).toBe(1);
        return;
      }
      mockApiResponse('get', path, []);
      const fresh = captureRequest('delete', path + '/8');
      await user.click(screen.getByRole('button', { name: 'Revoke Current list' }));
      await user.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Revoke' }),
      );
      expect(await screen.findByText('No API token yet.')).toBeVisible();
      expect(fresh.count()).toBe(1);
      expect(toast.success).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['escape', 'confirm'])(
    'returns focus after a stale confirmation (%s)',
    async (answer) => {
      const user = userEvent.setup();
      mockApiResponse('get', path, [previous]);
      const writes = captureRequest('delete', path + '/7');
      const creates = captureRequest('post', path);
      const site = await openWithSiteDraft(user);
      await user.click(await screen.findByRole('button', { name: 'Revoke Report' }));
      notifySessionChange(remove);
      const dialog = screen.getByRole('alertdialog');
      const button = screen.getByRole('button', { name: 'Reopen API tokens' });
      expect(button).not.toHaveFocus();
      if (answer === 'escape') fireEvent(dialog, new Event('cancel', { cancelable: true }));
      else await user.click(within(dialog).getByRole('button', { name: 'Revoke' }));
      await waitFor(() => expect(button).toHaveFocus());
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      await reopen(remove);
      expect(writes.count()).toBe(0);
      expect(creates.count()).toBe(0);
      expect(site).toHaveValue('Unsaved name');
    },
  );

  it.each(['post', 'delete'] as const)(
    'discards the pending %s response without replay',
    async (method) => {
      const user = userEvent.setup();
      mockApiResponse('get', path, [previous]);
      const target = method === 'post' ? path : path + '/7';
      const finish = holdApiResponse(
        method,
        target,
        method === 'post' ? { ...previous, token: 'synthetic' } : {},
      );
      const writes = captureRequest(method, target);
      const reads = captureRequest('get', path);
      const client = open();
      await screen.findByText(previous.name);
      await user.type(screen.getByLabelText(/Token name/), 'Draft A');
      if (method === 'post') await user.click(screen.getByRole('button', { name: 'Create token' }));
      else {
        await user.click(screen.getByRole('button', { name: 'Revoke Report' }));
        await user.click(
          within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Revoke' }),
        );
      }
      await writes.body;
      changeSession(remove);
      finish();
      await waitFor(() => expect(client.isMutating()).toBe(0));
      expect(reads.count()).toBe(1);
      await reopen(remove);
      expect(writes.count()).toBe(1);
    },
  );
});

function OtherQuestion() {
  const confirm = useConfirm();
  return <button onClick={() => void confirm({ title: 'Other question' })}>Ask</button>;
}

describe('keyboard retry', () => {
  async function retryFromName(user: ReturnType<typeof userEvent.setup>, keys = '{Enter}') {
    const retry = screen.getByRole('button', { name: 'Retry', description: 'API tokens' });
    for (let i = 0; i < 4; i++) await user.tab();
    expect(retry).toHaveFocus();
    await user.keyboard(keys);
  }

  it.each(['first read', 'refresh'])(
    'ignores a distinct Enter before the retry settles (%s)',
    async (phase) => {
      const user = userEvent.setup();
      const client = createQueryClient();
      const key = qk.apiTokens(currentTokenSession());
      if (phase === 'refresh') mockApiResponse('get', path, [previous]);
      else mockRateLimited('get', path, 5);
      const site = await openWithSiteDraft(user, client);
      if (phase === 'refresh') {
        await screen.findByText(previous.name);
        mockRateLimited('get', path, 5);
        await act(() => client.invalidateQueries({ queryKey: key }));
      }
      await screen.findByRole('button', { name: 'Retry' });
      const name = screen.getByLabelText<HTMLInputElement>(/Token name/);
      await user.type(name, 'Draft');
      const finish = holdApiResponse('get', path, [next]);
      const reads = captureRequest('get', path);
      const creates = captureRequest('post', path);
      await retryFromName(user);
      await reads.body;
      expect(name).toHaveFocus();

      const snapshot = () => ({
        posts: creates.count(),
        reads: reads.count(),
        focused: document.activeElement === name,
        nameIntact: name.value === 'Draft',
        siteIntact: site.value === 'Unsaved name',
        created: screen.queryByLabelText('New token') !== null,
      });
      await user.keyboard('{Enter}');
      await waitFor(() => expect(client.isMutating()).toBe(0));
      const pending = snapshot();
      finish();
      await screen.findByText(next.name);
      await waitFor(() => expect(client.isFetching({ queryKey: key })).toBe(0));
      const intact = {
        posts: 0,
        reads: 1,
        focused: true,
        nameIntact: true,
        siteIntact: true,
        created: false,
      };
      expect({ pending, settled: snapshot() }).toEqual({ pending: intact, settled: intact });
    },
  );

  it.each(['edit and undo', 'leave and return', 'Create button', 'pointer retry', 'initial read'])(
    'allows creation during a pending read after %s',
    async (action) => {
      const user = userEvent.setup();
      const retrying = action !== 'initial read';
      if (retrying) {
        mockRateLimited('get', path, 5);
        open();
        await screen.findByRole('button', { name: 'Retry' });
      }
      const finish = holdApiResponse('get', path, []);
      const reads = captureRequest('get', path);
      if (!retrying) open();
      const name = screen.getByLabelText(/Token name/);
      await user.type(name, 'Draft');
      if (action === 'pointer retry') {
        await user.click(screen.getByRole('button', { name: 'Retry' }));
        await user.click(name);
      } else if (retrying) await retryFromName(user);
      await reads.body;
      if (action === 'edit and undo') await user.keyboard('x{Backspace}');
      if (action === 'leave and return') {
        await user.tab();
        expect(name).not.toHaveFocus();
        await user.tab({ shift: true });
      }
      expect(name).toHaveFocus();
      expect(name).toHaveValue('Draft');
      mockApiResponse('get', path, [next]);
      const refresh = captureRequest('get', path);
      const creates = captureRequest('post', path);
      try {
        if (action === 'Create button')
          await user.click(screen.getByRole('button', { name: 'Create token' }));
        else await user.keyboard('{Enter}');
        await screen.findByLabelText('New token');
        await screen.findByText(next.name);
        expect([reads.count(), creates.count(), refresh.count()]).toEqual([1, 1, 1]);
      } finally {
        finish();
      }
    },
  );

  it('does not create on held Enter but accepts a new press after the response', async () => {
    const user = userEvent.setup();
    mockRateLimited('get', path, 5);
    open();
    await screen.findByRole('button', { name: 'Retry' });
    const name = screen.getByLabelText(/Token name/);
    await user.type(name, 'Draft');
    const finish = holdApiResponse('get', path, []);
    const reads = captureRequest('get', path);
    const creates = captureRequest('post', path);
    await retryFromName(user, '{Enter>2/}');
    await reads.body;
    expect(fireEvent.keyDown(name, { key: 'Enter', isComposing: true })).toBe(true);
    finish();
    await screen.findByText('No API token yet.');
    expect(creates.count()).toBe(0);
    expect(reads.count()).toBe(1);
    expect(name).toHaveFocus();
    expect(name).toHaveValue('Draft');
    expect(screen.queryByLabelText('New token') === null).toBe(true);
    expect(fireEvent.keyDown(name, { key: 'Enter', repeat: true })).toBe(false);

    mockApiResponse('get', path, [next]);
    const refresh = captureRequest('get', path);
    await user.keyboard('{Enter}');
    await screen.findByLabelText('New token');
    await screen.findByText(next.name);
    expect(creates.count()).toBe(1);
    expect(refresh.count()).toBe(1);
  });

  it('leaves repeated edits and composition to the name field', async () => {
    open();
    const name = await screen.findByLabelText(/Token name/);
    expect(fireEvent.keyDown(name, { key: 'Backspace', repeat: true })).toBe(true);
    expect(fireEvent.keyDown(name, { key: 'Enter', repeat: true, isComposing: true })).toBe(true);
  });

  it('returns to the new draft on immediate success after reopening', async () => {
    const user = userEvent.setup();
    const settings = captureRequest('get', '/api/settings');
    const creates = captureRequest('post', path);
    const site = await openWithSiteDraft(user);
    await user.type(screen.getByLabelText(/Token name/), 'Draft A');
    notifySessionChange(false);
    mockRateLimited('get', path, 5);
    await user.click(screen.getByRole('button', { name: 'Reopen API tokens' }));
    await screen.findByRole('button', { name: 'Retry' });
    const name = screen.getByLabelText(/Token name/);
    expect(name).toHaveValue('');
    await user.type(name, 'Draft B');
    mockApiResponse('get', path, [next]);
    const reads = captureRequest('get', path);
    await retryFromName(user);
    await screen.findByText(next.name);
    expect(name).toHaveFocus();
    expect(name).toHaveValue('Draft B');
    expect(site).toHaveValue('Unsaved name');
    expect([reads.count(), settings.count(), creates.count()]).toEqual([1, 1, 0]);
  });

  it('keeps a second refusal reachable and retries only on request', async () => {
    const user = userEvent.setup();
    mockRateLimited('get', path, 5);
    open();
    const first = await screen.findByRole('button', { name: 'Retry' });
    const name = screen.getByLabelText(/Token name/);
    await user.type(name, 'Draft');
    const finish = holdApiResponse('get', path, { error: 'Limited' }, 429);
    const reads = captureRequest('get', path);
    await retryFromName(user);
    await waitFor(() => expect(first).not.toBeInTheDocument());
    finish();
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeEnabled();
    expect(name).toHaveFocus();
    expect(fireEvent.keyDown(name, { key: 'Enter' })).toBe(true);
    expect(reads.count()).toBe(1);
    mockApiResponse('get', path, []);
    const last = captureRequest('get', path);
    await retryFromName(user);
    await screen.findByText('No API token yet.');
    expect(name).toHaveFocus();
    expect(last.count()).toBe(1);
  });

  it.each(['pointer', 'unfocused button'])(
    'does not move focus to the draft on retry (%s)',
    async (source) => {
      mockRateLimited('get', path, 5);
      open();
      const retry = await screen.findByRole('button', { name: 'Retry' });
      const name = screen.getByLabelText(/Token name/);
      mockApiResponse('get', path, [next]);
      if (source === 'pointer') await userEvent.setup().click(retry);
      else fireEvent.click(retry);
      await screen.findByText(next.name);
      expect(name).not.toHaveFocus();
    },
  );

  it.each(['field', 'command', 'dialog', 'page', 'session'])(
    'leaves focus with another %s during a delayed retry',
    async (target) => {
      const user = userEvent.setup();
      mockRateLimited('get', path, 5);
      const queryClient = createQueryClient();
      const view = render(
        <ConfirmProvider>
          <OtherQuestion />
          <input aria-label="Other field" />
          <ApiTokenSettings />
        </ConfirmProvider>,
        { queryClient },
      );
      await screen.findByRole('button', { name: 'Retry' });
      const name = screen.getByLabelText(/Token name/);
      await user.type(name, 'Draft');
      const finish = holdApiResponse('get', path, [next]);
      const reads = captureRequest('get', path);
      await retryFromName(user);
      await reads.body;
      expect(name).toHaveFocus();
      const focus = vi.spyOn(name, 'focus');
      if (target === 'page') {
        view.rerender(<input aria-label="New page" />);
        screen.getByLabelText('New page').focus();
      } else if (target === 'session') {
        notifySessionChange(false);
        screen.getByRole('button', { name: 'Reopen API tokens' }).focus();
      } else if (target === 'dialog') {
        await user.click(screen.getByRole('button', { name: 'Ask' }));
        expect(screen.getByRole('alertdialog').contains(document.activeElement)).toBe(true);
      } else if (target === 'command') screen.getByRole('button', { name: 'Ask' }).focus();
      else screen.getByLabelText('Other field').focus();
      const active = document.activeElement;
      finish();
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      if (target === 'page' || target === 'session') expect(name).not.toBeInTheDocument();
      else await screen.findByText(next.name);
      expect(document.activeElement).toBe(active);
      expect(focus).not.toHaveBeenCalled();
      expect(reads.count()).toBe(1);
    },
  );

  it('keeps cached rows usable when retrying a failed refresh', async () => {
    const user = userEvent.setup();
    mockApiResponse('get', path, [previous]);
    const client = open();
    const revoke = await screen.findByRole('button', { name: 'Revoke Report' });
    mockRateLimited('get', path, 5);
    await act(() => client.invalidateQueries({ queryKey: qk.apiTokens(currentTokenSession()) }));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    const name = screen.getByLabelText(/Token name/);
    await user.type(name, 'Draft');
    const finish = holdApiResponse('get', path, [previous, next]);
    const reads = captureRequest('get', path);
    const writes = captureRequest('delete', path + '/7');
    await retryFromName(user);
    await reads.body;
    await waitFor(() => expect(retry).toBeDisabled());
    expect(name).toHaveFocus();
    expect(revoke).toBeEnabled();
    revoke.focus();
    finish();
    await screen.findByText(next.name);
    expect(revoke).toHaveFocus();
    expect(name).toHaveValue('Draft');
    expect([reads.count(), writes.count()]).toEqual([1, 0]);
  });
});

it.each(['field', 'dialog', 'page'])('does not steal focus from another %s', async (target) => {
  const user = userEvent.setup();
  mockApiResponse('get', path, [previous]);
  const view = render(
    <ConfirmProvider>
      <OtherQuestion />
      <input aria-label="Other field" />
      <ApiTokenSettings />
    </ConfirmProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'Revoke Report' }));
  notifySessionChange(false);
  const button = screen.getByRole('button', { name: 'Reopen API tokens' });
  const focus = vi.spyOn(button, 'focus');
  if (target === 'dialog') {
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Other question' });
    expect(dialog).toBeVisible();
    // The replacement still owns focus even while its controls are changing.
    within(dialog).getByRole('button', { name: 'Confirm' }).blur();
  } else {
    fireEvent(screen.getByRole('alertdialog'), new Event('cancel', { cancelable: true }));
    // Let the answer settle before moving away, but before the next frame.
    await Promise.resolve();
    if (target === 'field') screen.getByLabelText('Other field').focus();
    else view.unmount();
  }
  await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  expect(focus).not.toHaveBeenCalled();
  if (target === 'field') expect(screen.getByLabelText('Other field')).toHaveFocus();
});

it('drops an already visible secret on storage notification and preserves the other settings', async () => {
  const user = userEvent.setup();
  const settings = captureRequest('get', '/api/settings');
  const finish = holdApiResponse('post', path, { ...previous, token: 'synthetic' }, 201);
  const writes = captureRequest('post', path);
  const site = await openWithSiteDraft(user);
  const name = screen.getByLabelText(/Token name/);
  await user.type(name, previous.name);
  await user.click(screen.getByRole('button', { name: 'Create token' }));
  await writes.body;
  await user.clear(name);
  await user.type(name, 'Draft A');
  finish();
  await user.click(await screen.findByLabelText('New token'));
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'language' }));
  });
  expect(screen.queryByLabelText('New token') !== null).toBe(true);
  expect(name).toHaveValue('Draft A');
  notifySessionChange(false);
  await reopen(false);
  expect(site).toHaveValue('Unsaved name');
  expect(settings.count()).toBe(1);
  expect(writes.count()).toBe(1);
});

it.each([201, 401, 409])(
  'keeps the reopened section intact after a late POST %i',
  async (status) => {
    const user = userEvent.setup();
    const finish = holdApiResponse(
      'post',
      path,
      status === 201 ? { ...previous, token: 'synthetic' } : { error: 'Refused' },
      status,
    );
    const writes = captureRequest('post', path);
    const client = open();
    await screen.findByText('No API token yet.');
    await user.type(screen.getByLabelText(/Token name/), previous.name);
    await user.click(screen.getByRole('button', { name: 'Create token' }));
    await writes.body;
    notifySessionChange(false);
    await reopen(false);
    const extraReads = captureRequest('get', path);
    const name = screen.getByLabelText(/Token name/);
    await user.type(name, 'Draft B');
    finish();
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(screen.getByText(next.name)).toBeVisible();
    expect(screen.getByLabelText(/Token name/)).toHaveValue('Draft B');
    expect(screen.queryByLabelText('New token') === null).toBe(true);
    expect(Boolean(localStorage.getItem('token'))).toBe(true);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(extraReads.count()).toBe(0);
    expect(writes.count()).toBe(1);
  },
);

it('offers a translated keyboard action when another tab clears storage', async () => {
  await i18n.changeLanguage('fr');
  mockApiResponse('get', path, [previous]);
  open();
  await screen.findByText(previous.name);
  localStorage.clear();
  act(() => {
    window.dispatchEvent(new StorageEvent('storage'));
  });
  const alert = await screen.findByRole('alert', { name: "Jetons d'API" });
  expect(alert).toHaveTextContent('Votre session a changé');
  expect(await axe(alert)).toHaveNoViolations();
  changeSession(false);
  mockApiResponse('get', path, [next]);
  const user = userEvent.setup();
  await user.tab();
  expect(screen.getByRole('button', { name: "Rouvrir les jetons d'API" })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(await screen.findByText(next.name)).toBeVisible();
});
