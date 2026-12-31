import { StrictMode } from 'react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { createTestQueryClient, render } from '../../test/test-utils';
import { clearToasts, renderWithFeedback } from '../../test/feedback';
import {
  buildBottle,
  buildCocktail,
  buildPublicCocktail,
  buildPublicMenu,
  buildPublicMenuCocktail,
  buildSiteSettings,
} from '../../test/factories';
import { ADMIN_USER } from '../../test/msw/handlers';
import { server } from '../../test/msw/server';
import {
  captureRequest,
  holdApiResponse,
  mockApiResponse,
  mockItemInUse,
} from '../../test/msw/utils';
import { bottles } from '../../services/api';
import { storeSessionToken } from '../../services/sessionToken';
import { bottleDeletions } from '../../queries/bottles';
import i18n from '../../i18n';
import { AuthProvider } from '../../contexts/AuthContext';
import { SiteSettingsProvider } from '../../contexts/SiteSettingsContext';
import { useConfirm } from '../../contexts/ConfirmContext';
import Toaster from '../ui/Toaster';
import { toastStore } from '../ui/ToastStore';
import App from '../../App';
import mainSource from '../../main.tsx?raw';
import AdminFeedback from './AdminFeedback';

const SESSION_EXPIRED = 'Your session has expired or is no longer valid: sign in again';

function FeedbackProbe() {
  const confirm = useConfirm();
  return (
    <button type="button" onClick={() => void confirm({ title: 'Delete item?' })}>
      Ask confirm
    </button>
  );
}

function renderRealApp(initialPath: string, queryClient = createTestQueryClient()) {
  return rtlRender(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[initialPath]}>
          <SiteSettingsProvider>
            <AuthProvider>
              <App />
              <Toaster />
            </AuthProvider>
          </SiteSettingsProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}

beforeEach(() => {
  localStorage.clear();
  mockApiResponse('get', '/api/public/settings', buildSiteSettings({ siteName: 'Chez Lulu' }));
});

afterEach(() => {
  vi.restoreAllMocks();
  clearToasts();
});

describe('AdminFeedback', () => {
  it('mounts ConfirmProvider when none is present above it', async () => {
    const user = userEvent.setup();
    render(
      <AdminFeedback>
        <FeedbackProbe />
      </AdminFeedback>,
    );

    await user.click(screen.getByRole('button', { name: 'Ask confirm' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete item?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('reuses the ancestor ConfirmProvider without nesting a second dialog', async () => {
    const user = userEvent.setup();
    const { container } = renderWithFeedback(
      <AdminFeedback>
        <FeedbackProbe />
      </AdminFeedback>,
    );

    expect(container.querySelectorAll('dialog')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Ask confirm' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete item?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('keeps Toaster mounted once at the root in main.tsx alongside App', () => {
    expect(mainSource).toContain('<App />');
    expect(mainSource).toContain('<Toaster />');
    expect(mainSource).not.toContain('ConfirmProvider');
  });
});

function externalLogout() {
  localStorage.removeItem('token');
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'token' }));
  });
}

async function askToDeleteBottle(forced: boolean) {
  const label = i18n.t('common.delete');
  const user = userEvent.setup();
  const client = createTestQueryClient();
  const changed = vi.fn();
  const stop = bottleDeletions(client).subscribe(changed);
  const remove = vi.spyOn(bottles, 'delete');
  localStorage.setItem('token', 'admin-token');
  const item = '/api/bottles/7';
  const impact = {
    cocktails: [{ id: 42, name: 'Negroni', removedLines: 1 }],
    bottles: [],
    menus: [],
  };
  mockApiResponse('get', '/api/bottles', [buildBottle({ id: 7, name: 'Beefeater' })]);
  mockApiResponse('get', item + '/deletion-impact', impact);
  renderRealApp('/admin/bottles', client);
  const row = (await screen.findByText('Beefeater')).closest('tr')!;
  await user.click(within(row).getByRole('button', { name: label }));
  let dialog = within(await screen.findByRole('alertdialog'));
  if (forced) {
    const attempts = mockItemInUse(item, impact);
    await user.click(dialog.getByRole('button', { name: label }));
    dialog = within(await screen.findByRole('alertdialog', { name: /anyway|quand même/ }));
    await user.click(dialog.getByRole('checkbox'));
    expect(attempts.map((url) => url.search)).toEqual(['']);
  }
  return { user, item, dialog, label, changed, stop, remove };
}

const expiredFr = 'Votre session a expiré ou n’est plus valide : reconnectez-vous';

function changeSessionBeforeResponse(mode: string) {
  if (mode === 'replacement' || mode === 'login after anonymous dispatch')
    localStorage.setItem('token', 'replacement');
  if (mode === 'rotation') storeSessionToken('rotation');
  if (mode === 'logout after dispatch') externalLogout();
}

function expectBottlePage(mode: string, message: string) {
  const signedOut = mode === 'no token' || mode === 'logout after dispatch';
  expect(localStorage.getItem('token') === null).toBe(signedOut);
  expect(screen.getByText('Beefeater')).toBeVisible();
  expect(screen.queryByRole('heading', { name: i18n.t('auth.login') })).toBeNull();
  const count = mode === 'no token' ? 1 : 0;
  expect.soft(screen.queryAllByText(message)).toHaveLength(count);
  expect(toastStore.getSnapshot()).toHaveLength(count);
}

describe.each([false, true])('Bottle deletion refusal (forced: %s)', (forced) => {
  it.each([
    { mode: 'current', message: SESSION_EXPIRED },
    { mode: 'current', message: expiredFr },
    { mode: 'replacement', message: SESSION_EXPIRED },
    { mode: 'rotation', message: SESSION_EXPIRED },
    { mode: 'logout after dispatch', message: SESSION_EXPIRED },
    { mode: 'no token', message: 'Unauthorized' },
    { mode: 'no token', message: 'Non autorisé' },
    { mode: 'login after anonymous dispatch', message: 'Unauthorized' },
  ])('handles 401 ($mode, $message)', async ({ mode, message }) => {
    if (message === expiredFr || message === 'Non autorisé') await i18n.changeLanguage('fr');
    const { user, item, dialog, label, changed, stop, remove } = await askToDeleteBottle(forced);
    const anonymous = mode === 'no token' || mode === 'login after anonymous dispatch';
    if (anonymous) externalLogout();
    const release = holdApiResponse('delete', item, { error: message }, 401);
    const request = captureRequest('delete', item);
    const stock = captureRequest('get', '/api/bottles');
    const authenticated: boolean[] = [];
    server.use(
      http.delete(item, ({ request }) => {
        authenticated.push(request.headers.has('Authorization'));
      }),
    );
    await user.click(
      dialog.getByRole('button', { name: forced ? i18n.t('deletion.forced.confirm') : label }),
    );
    expect((await request.url).search).toBe(forced ? '?force=true' : '');
    expect(authenticated).toEqual([!anonymous]);
    changeSessionBeforeResponse(mode);
    await act(async () => {
      release();
      await expect(remove.mock.results.at(-1)?.value).rejects.toMatchObject({
        status: 401,
        message,
      });
    });
    expect(request.count()).toBe(1);
    expect(stock.count()).toBe(0);
    expect(changed).not.toHaveBeenCalled();
    stop();
    expect(screen.queryByText(/Bottle deleted|Bouteille supprimée/)).toBeNull();
    if (mode !== 'current') {
      expectBottlePage(mode, message);
      return;
    }
    await screen.findByRole('heading', { name: i18n.t('auth.login') });
    expect(localStorage.getItem('token')).toBeNull();
    expect(screen.getAllByText(message)).toHaveLength(1);
    mockApiResponse('post', '/api/auth/login', { token: 'fresh-token', user: ADMIN_USER });
    await user.type(screen.getByLabelText('Email'), ADMIN_USER.email);
    await user.type(screen.getByLabelText(i18n.t('auth.password')), 'password123');
    await user.click(screen.getByRole('button', { name: i18n.t('auth.loginButton') }));
    await screen.findByText('Beefeater');
    expect(screen.queryByText(message)).toBeNull();
  });
});

describe('Export feedback with real providers and deferred rejections', () => {
  const missingSources = {
    cocktails: [
      {
        id: 42,
        name: 'Negroni',
        lines: [{ line: 0, sourceType: 'CATEGORY' as const, quantity: 30, unitAbbreviation: 'ml' }],
      },
    ],
  };

  it('shows the 401 session-expired toast on /login after an admin export 401 and does not reshow it after re-login', async () => {
    const user = userEvent.setup();
    localStorage.setItem('token', 'expired-token');
    mockApiResponse('get', '/api/auth/me', ADMIN_USER);
    mockApiResponse('get', '/api/cocktails', [buildCocktail({ id: 7, name: 'Daiquiri' })]);
    const releaseExport = holdApiResponse(
      'get',
      '/api/cocktails/:id/export',
      { error: SESSION_EXPIRED },
      401,
    );

    renderRealApp('/admin/cocktails');

    expect(await screen.findByText('Daiquiri')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Export' }));
    releaseExport();

    // Real 401 redirects to /login, clears private data/token, and keeps the toast visible on /login.
    expect(await screen.findByRole('heading', { level: 2, name: 'Login' })).toBeInTheDocument();
    expect(screen.queryByText('Daiquiri')).not.toBeInTheDocument();
    expect(localStorage.getItem('token')).toBeNull();
    expect(await screen.findByText(SESSION_EXPIRED)).toBeInTheDocument();

    // Re-login within the 8 s toast window must not carry the expired-session toast into /admin.
    mockApiResponse('post', '/api/auth/login', { token: 'fresh-token', user: ADMIN_USER });
    await user.type(screen.getByLabelText('Email'), ADMIN_USER.email);
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));

    expect(await screen.findByText('Daiquiri')).toBeInTheDocument();
    expect(screen.queryByText(SESSION_EXPIRED)).not.toBeInTheDocument();
  });

  it('shows a late 500 error toast on the public menu after leaving the recipe page (E-26)', async () => {
    const user = userEvent.setup();
    localStorage.setItem('token', 'admin-token');
    mockApiResponse('get', '/api/auth/me', ADMIN_USER);
    mockApiResponse(
      'get',
      '/api/public/cocktails/:id',
      buildPublicCocktail({ id: 42, name: 'Negroni', notes: 'Admin tasting note' }),
    );
    mockApiResponse(
      'get',
      '/api/public/menus/:slug',
      buildPublicMenu({
        slug: 'summer',
        name: 'Summer Menu',
        cocktails: [buildPublicMenuCocktail({ cocktailId: 42, cocktail: { name: 'Negroni' } })],
      }),
    );
    const releaseExport = holdApiResponse(
      'get',
      '/api/public/cocktails/:id/export',
      { error: 'Export failed on server' },
      500,
    );

    renderRealApp('/menu/summer/cocktail/42');

    await user.click(await screen.findByTitle('Export'));
    await user.click(screen.getByRole('link', { name: /Back to menu/ }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Summer Menu' }),
    ).toBeInTheDocument();
    releaseExport();

    expect(await screen.findByText('Export failed on server')).toBeInTheDocument();
  });

  it('settles a late 409 without opening a dialog or navigating after leaving the recipe page', async () => {
    const user = userEvent.setup();
    localStorage.setItem('token', 'admin-token');
    mockApiResponse('get', '/api/auth/me', ADMIN_USER);
    mockApiResponse(
      'get',
      '/api/public/cocktails/:id',
      buildPublicCocktail({ id: 42, name: 'Negroni' }),
    );
    mockApiResponse(
      'get',
      '/api/public/menus/:slug',
      buildPublicMenu({
        slug: 'summer',
        name: 'Summer Menu',
        cocktails: [buildPublicMenuCocktail({ cocktailId: 42, cocktail: { name: 'Negroni' } })],
      }),
    );
    const releaseExport = holdApiResponse(
      'get',
      '/api/public/cocktails/:id/export',
      { error: 'Not possible', details: missingSources },
      409,
    );

    renderRealApp('/menu/summer/cocktail/42');

    await user.click(await screen.findByTitle('Export'));
    await user.click(screen.getByRole('link', { name: /Back to menu/ }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Summer Menu' }),
    ).toBeInTheDocument();
    releaseExport();

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Summer Menu' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('clears private recipe data and shows the 401 toast on a public recipe export 401', async () => {
    const user = userEvent.setup();
    localStorage.setItem('token', 'expired-token');
    mockApiResponse('get', '/api/auth/me', ADMIN_USER);
    mockApiResponse(
      'get',
      '/api/public/cocktails/:id',
      buildPublicCocktail({ id: 42, name: 'Negroni', notes: 'Secret bar note' }),
    );
    const releaseExport = holdApiResponse(
      'get',
      '/api/public/cocktails/:id/export',
      { error: SESSION_EXPIRED },
      401,
    );

    renderRealApp('/menu/summer/cocktail/42');

    expect(await screen.findByText('Secret bar note')).toBeInTheDocument();
    await user.click(await screen.findByTitle('Export'));
    // Once logged out, the guest fetch returns the recipe without private notes.
    mockApiResponse(
      'get',
      '/api/public/cocktails/:id',
      buildPublicCocktail({ id: 42, name: 'Negroni', notes: null }),
    );
    releaseExport();

    expect(await screen.findByText(SESSION_EXPIRED)).toBeInTheDocument();
    expect(localStorage.getItem('token')).toBeNull();
    await waitFor(() => {
      expect(screen.queryByText('Secret bar note')).not.toBeInTheDocument();
      expect(screen.queryByTitle('Export')).not.toBeInTheDocument();
    });
  });
});
