import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import i18n from '../../i18n';
import { AppProviders } from '../../test/appProviders';
import { buildPublicMenu, buildPublicMenuBottle } from '../../test/factories';
import { ADMIN_USER } from '../../test/msw/handlers';
import { captureRequest, holdApiResponse, mockApiResponse } from '../../test/msw/utils';
import { render, screen, waitFor } from '../../test/test-utils';
import MenuPublicPage from './MenuPublicPage';

function renderBottleMenu(strengths: (number | null)[], isPublic = true) {
  const bottles = strengths.map((alcoholPercentage) =>
    buildPublicMenuBottle({ bottle: { name: 'Suze', alcoholPercentage } }),
  );
  const menu = buildPublicMenu({ slug: 'aperitifs', type: 'APEROS', bottles, isPublic });
  mockApiResponse('get', '/api/public/menus/aperitifs', menu);
  window.history.replaceState(null, '', '/menu/aperitifs');
  render(
    <AppProviders>
      <Routes>
        <Route path="/menu/:slug" element={<MenuPublicPage />} />
      </Routes>
    </AppProviders>,
  );
}

describe('bottle details on the public menu', () => {
  beforeEach(async () => {
    sessionStorage.clear();
    await i18n.changeLanguage('fr');
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it.each([
    [0, '0 % vol.'],
    [null, null],
    [12.5, '12,5 % vol.'],
  ] as const)(
    'separates capacity from strength %s only when both appear in preview',
    async (alcoholPercentage, label) => {
      localStorage.setItem('token', 'test-token');
      renderBottleMenu([alcoholPercentage], false);

      await screen.findByText(/^Aperçu/);
      const capacity = screen.getByText('700 ml');
      expect(capacity.parentElement?.textContent).toBe(label ? `${label}•700 ml` : '700 ml');
    },
  );

  it('shows zero and omits unknown strength and inventory details for guests', async () => {
    renderBottleMenu([0, null, 0]);

    expect(await screen.findByText('0 % vol.')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Suze' })).toHaveLength(2);
    expect(screen.getAllByText(/% vol\./)).toHaveLength(1);
    expect(screen.queryByText(/700 ml|×2|•/)).not.toBeInTheDocument();
  });

  it('waits for the stored session to be confirmed before showing inventory', async () => {
    localStorage.setItem('token', 'test-token');
    const confirmSession = holdApiResponse('get', '/api/auth/me', ADMIN_USER);
    const session = captureRequest('get', '/api/auth/me');

    try {
      renderBottleMenu([0, 0]);
      expect(await screen.findByText('0 % vol.')).toBeVisible();
      await waitFor(() => expect(session.count()).toBe(1));
      expect(screen.queryByText(/700 ml|×2|•/)).not.toBeInTheDocument();
    } finally {
      confirmSession();
    }

    expect(await screen.findByText('×2')).toBeVisible();
    expect(screen.getByText('700 ml')).toBeVisible();
    expect(screen.getByText('•')).toBeVisible();
    expect(screen.getByText('•')).toHaveAttribute('aria-hidden', 'true');
  });
});
