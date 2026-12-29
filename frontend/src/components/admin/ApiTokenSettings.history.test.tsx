import { QueryClientProvider, type QueryKey } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter } from 'react-router-dom';
import { expect, it, onTestFinished } from 'vitest';
import App from '../../App';
import { useAuth } from '../../contexts/AuthContext';
import { qk } from '../../queries/keys';
import { createQueryClient } from '../../queries/queryClient';
import { sessionGeneration } from '../../services/sessionToken';
import { AppProviders } from '../../test/appProviders';
import { buildApiToken } from '../../test/factories';
import { ADMIN_USER } from '../../test/msw/handlers';
import { server } from '../../test/msw/server';
import { holdApiResponse, mockApiError, mockApiResponse } from '../../test/msw/utils';
import { act, fireEvent, screen, waitFor, within } from '../../test/test-utils';

const tokens = '/api/api-tokens';
const previous = buildApiToken({ name: 'Previous list' });
const fresh = buildApiToken({ name: 'Current list' });

const routes = new Set([
  tokens,
  '/api/auth/login',
  '/api/auth/me',
  '/api/menus',
  '/api/public/settings',
  '/api/settings',
  '/api/shortages',
  '/api/system/upgrade-notice',
  '/api/units',
]);

function routeLabel(url: string) {
  const { pathname } = new URL(url);
  if (routes.has(pathname)) return pathname;
  if (pathname.startsWith(tokens + '/')) return tokens + '/:id';
  return 'unexpected';
}

it('keeps dynamic paths and query parameters out of traffic reports', () => {
  expect(routeLabel('https://example.test/api/units?page=1')).toBe('/api/units');
  expect(routeLabel('https://example.test/api/api-tokens/7?force=true')).toBe(
    '/api/api-tokens/:id',
  );
  expect(routeLabel('https://example.test/api/other/item')).toBe('unexpected');
});

function sessionLabel(value: string | null) {
  if (value === null) return 'guest';
  if (value === 'first') return 'original';
  if (value === 'second') return 'replacement';
  if (value === 'test-token') return 'login';
  return 'unexpected';
}

// Keep only route, credential category and outcome. A scheduled reply to an
// aborted request does not count as a response.
function observeTraffic() {
  const calls = new Map<string, { label: string; outcome: string | number }>();
  function start({ requestId, request }: { requestId: string; request: Request }) {
    const auth = request.headers.get('authorization');
    const session =
      auth && !auth.startsWith('Bearer ') ? 'unexpected' : sessionLabel(auth?.slice(7) ?? null);
    const label = `${request.method} ${routeLabel(request.url)} ${session}`;
    const call = { label, outcome: request.signal.aborted ? 'aborted' : 'pending' };
    calls.set(requestId, call);
    request.signal.addEventListener('abort', () => {
      if (call.outcome === 'pending') call.outcome = 'aborted';
    });
  }
  function finish({ requestId, response }: { requestId: string; response: Response }) {
    const call = calls.get(requestId);
    if (call?.outcome === 'pending') call.outcome = response.status;
  }
  server.events.on('request:start', start);
  server.events.on('response:mocked', finish);
  onTestFinished(() => {
    server.events.removeListener('request:start', start);
    server.events.removeListener('response:mocked', finish);
  });
  const snapshot = () =>
    [...calls.values()].map(({ label, outcome }) => `${label} ${outcome}`).sort();
  function traffic(...expected: string[]) {
    expect(snapshot()).toEqual(expected.sort());
    calls.clear();
  }
  return { snapshot, traffic };
}

async function openSettings(createToken = false) {
  const { snapshot, traffic } = observeTraffic();
  const client = createQueryClient();
  const user = userEvent.setup();
  localStorage.setItem('token', 'first');
  history.pushState({ idx: 1 }, '', '/admin/settings');
  mockApiResponse('get', tokens, [previous]);
  const { result } = renderHook(useAuth, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <BrowserRouter>
          <AppProviders>
            {children}
            <App />
          </AppProviders>
        </BrowserRouter>
      </QueryClientProvider>
    ),
  });
  function provider(expected = 'original') {
    expect(result.current.user?.id === ADMIN_USER.id).toBe(true);
    expect(sessionLabel(result.current.token)).toBe(expected);
    expect(result.current.sessionError).toBeNull();
  }
  const observers = (queryKey: QueryKey) =>
    client.getQueryCache().find({ queryKey })?.getObserversCount() ?? 0;
  const idle = () => waitFor(() => expect(client.isFetching()).toBe(0));
  // The first visit also loads the lazy admin layout and page.
  const site = await screen.findByLabelText(/Site Name/, {}, { timeout: 5000 });
  await screen.findByText(previous.name);
  await idle();
  provider();
  const generation = sessionGeneration;
  const original = qk.apiTokens(generation);
  expect(observers(original)).toBe(1);
  expect(observers(qk.initialSettings)).toBe(1);
  traffic(
    'GET /api/public/settings original 200',
    'GET /api/auth/me original 200',
    'GET /api/system/upgrade-notice original 204',
    'GET /api/shortages original 200',
    'GET /api/settings original 200',
    'GET /api/menus original 200',
    'GET /api/api-tokens original 200',
  );
  if (createToken) {
    await user.type(screen.getByLabelText(/Token name/), 'Once');
    await user.click(screen.getByRole('button', { name: 'Create token' }));
    await screen.findByLabelText('New token');
    await idle();
    traffic('POST /api/api-tokens original 201', 'GET /api/api-tokens original 200');
  }
  mockApiResponse('get', tokens, [fresh]);

  async function changeSession(remove: boolean) {
    if (remove) localStorage.removeItem('token');
    else localStorage.setItem('token', 'second');
    fireEvent(window, new StorageEvent('storage', { key: 'token' }));
    const alert = await screen.findByRole('alert', { name: 'API tokens' });
    expect(alert).toHaveTextContent('Your session has changed');
    expect(sessionGeneration).not.toBe(generation);
    expect(screen.queryByLabelText('New token') === null).toBe(true);
    expect(screen.queryByText(previous.name)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Token name/)).not.toBeInTheDocument();
    expect(observers(original)).toBe(0);
    expect(observers(qk.initialSettings)).toBe(1);
    provider();
    const reopen = within(alert).getByRole('button', { name: 'Reopen API tokens' });
    if (remove) {
      await user.click(reopen);
      expect(alert).toHaveTextContent('Sign in');
      expect(observers(qk.apiTokens(sessionGeneration))).toBe(0);
    }
    traffic();
    return reopen;
  }

  async function visitUnits(guest: boolean) {
    if (guest) mockApiError('get', '/api/units', 401, 'Refused');
    await user.click(screen.getByRole('link', { name: 'Units' }));
    const main = within(screen.getByRole('main'));
    await main.findByRole('heading', { name: 'Units' }, { timeout: 5000 });
    expect(main.getByRole('button', { name: 'Add Unit' })).toBeVisible();
    if (guest) await main.findByRole('button', { name: 'Retry' });
    await idle();
    expect(location.pathname).toBe('/admin/units');
    expect(site.isConnected).toBe(false);
    expect(screen.queryByRole('heading', { name: 'API tokens' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reopen API tokens' })).not.toBeInTheDocument();
    expect(observers(qk.initialSettings)).toBe(0);
    expect(observers(original)).toBe(0);
    expect(observers(qk.units)).toBe(1);
    provider();
  }
  const login = () => act(() => result.current.login(ADMIN_USER.email, 'synthetic'));
  return {
    client,
    site,
    user,
    snapshot,
    traffic,
    provider,
    observers,
    idle,
    changeSession,
    visitUnits,
    login,
  };
}

it('reopens only the token list with the replacement after a stale confirmation', async () => {
  const { site, user, changeSession, provider, observers, traffic } = await openSettings();
  await user.click(screen.getByRole('button', { name: 'Revoke Previous list' }));
  const reopen = await changeSession(false);
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Revoke' }));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  traffic();
  await user.click(reopen);
  expect(await screen.findByText(fresh.name)).toBeVisible();
  expect(screen.queryByText(previous.name)).not.toBeInTheDocument();
  expect(screen.getByLabelText(/Token name/)).toHaveValue('');
  expect(site.isConnected).toBe(true);
  expect(observers(qk.apiTokens(sessionGeneration))).toBe(1);
  provider();
  traffic('GET /api/api-tokens replacement 200');
});

it('keeps the signed-out section when Back precedes the Units commit', async () => {
  const { client, site, changeSession, traffic, provider } = await openSettings();
  const reopen = await changeSession(true);
  const changes: string[] = [];
  const unsubscribe = client.getQueryCache().subscribe(({ type }) => {
    if (type === 'observerRemoved' || type === 'observerAdded') changes.push(type);
  });
  onTestFinished(unsubscribe);
  // Batch both history events so this ordering does not depend on lazy chunk speed.
  await act(async () => {
    fireEvent.click(screen.getByRole('link', { name: 'Units' }));
    expect(location.pathname).toBe('/admin/units');
    const popped = new Promise((resolve) =>
      window.addEventListener('popstate', resolve, { once: true }),
    );
    history.back();
    await popped;
  });
  expect(location.pathname).toBe('/admin/settings');
  expect(site.isConnected).toBe(true);
  expect(reopen.isConnected).toBe(true);
  expect(screen.getByRole('alert', { name: 'API tokens' })).toHaveTextContent('Sign in');
  expect(changes).toEqual([]);
  provider();
  traffic();
});

it.each([
  ['unchanged', 'original', 'original'],
  ['removed', 'guest', 'guest'],
  ['replaced', 'replacement', 'replacement'],
  ['login', 'guest', 'login'],
] as const)(
  'returns through the protected route after Units mounted (%s)',
  async (scenario, session, current) => {
    const { changeSession, visitUnits, traffic, provider, login, observers, idle } =
      await openSettings(scenario === 'login');
    const removed = session === 'guest';
    if (scenario !== 'unchanged') await changeSession(removed);
    await visitUnits(removed);
    traffic(`GET /api/units ${session} ${removed ? 401 : 200}`);
    if (scenario === 'login') {
      const signedOut = sessionGeneration;
      await login();
      expect(sessionGeneration).not.toBe(signedOut);
      traffic('POST /api/auth/login guest 200');
    }
    if (scenario === 'removed') {
      mockApiError('get', '/api/settings', 401, 'Refused');
      mockApiError('get', tokens, 401, 'Refused');
    }
    history.back();
    await screen.findByRole('heading', { name: 'Settings' });
    const main = within(screen.getByRole('main'));
    if (scenario === 'removed') {
      const alert = await main.findByRole('alert', { name: 'API tokens' });
      expect(within(alert).getByRole('button', { name: 'Retry' })).toBeVisible();
      expect(main.queryByRole('button', { name: 'Reopen API tokens' })).not.toBeInTheDocument();
      await waitFor(() => expect(main.getAllByRole('button', { name: 'Retry' })).toHaveLength(2));
      expect(main.queryByText('No API token yet.')).not.toBeInTheDocument();
      expect(main.queryByText(fresh.name)).not.toBeInTheDocument();
      traffic('GET /api/settings guest 401', 'GET /api/api-tokens guest 401');
    } else {
      expect(await main.findByText(fresh.name)).toBeVisible();
      await main.findByLabelText(/Site Name/);
      expect(main.queryByRole('alert', { name: 'API tokens' })).not.toBeInTheDocument();
      traffic(`GET /api/settings ${current} 200`, `GET /api/api-tokens ${current} 200`);
    }
    await idle();
    expect(location.pathname).toBe('/admin/settings');
    expect(main.queryByText(previous.name)).not.toBeInTheDocument();
    expect(main.queryByLabelText('New token') === null).toBe(true);
    expect(observers(qk.units)).toBe(0);
    expect(observers(qk.initialSettings)).toBe(1);
    expect(observers(qk.apiTokens(sessionGeneration))).toBe(1);
    provider(scenario === 'login' ? 'login' : 'original');
    traffic();
  },
);

it('observes a pending replacement GET at the Units click and an abort before releasing the 401', async () => {
  const { changeSession, user, visitUnits, observers, snapshot, traffic } = await openSettings();
  const reopen = await changeSession(false);
  const release = holdApiResponse('get', tokens, { error: 'Refused' }, 401);
  try {
    await user.click(reopen);
    const key = qk.apiTokens(sessionGeneration);
    expect(observers(key)).toBe(1);
    const pending = ['GET /api/api-tokens replacement pending'];
    await waitFor(() => expect(snapshot()).toEqual(pending));
    // userEvent can yield between initiating the gesture and dispatching the click.
    const atClick: string[][] = [];
    screen
      .getByRole('link', { name: 'Units' })
      .addEventListener('click', () => atClick.push(snapshot()), { capture: true, once: true });
    await visitUnits(false);
    expect(atClick).toEqual([pending]);
    expect(observers(key)).toBe(0);
    traffic('GET /api/api-tokens replacement aborted', 'GET /api/units replacement 200');
  } finally {
    release();
  }
});
