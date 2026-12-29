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
      render(
        <AppProviders>
          <ConfirmProvider>
            <SettingsPage />
          </ConfirmProvider>
        </AppProviders>,
      );
      const site = await screen.findByLabelText(/Site Name/);
      await user.clear(site);
      await user.type(site, 'Unsaved name');
      await user.click(await screen.findByRole('button', { name: 'Revoke Report' }));
      changeSession(remove);
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: 'token' }));
      });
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
  changeSession(false);
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'token' }));
  });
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
  render(
    <AppProviders>
      <ConfirmProvider>
        <SettingsPage />
      </ConfirmProvider>
    </AppProviders>,
  );
  const site = await screen.findByLabelText(/Site Name/);
  await user.clear(site);
  await user.type(site, 'Unsaved name');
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
  changeSession(false);
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'token' }));
  });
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
    changeSession(false);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'token' }));
    });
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
