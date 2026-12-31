import { afterEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '../../test/test-utils';
import { axe } from '../../test/axe';
import { simulateFrame } from '../../test/frame';
import { AppProviders } from '../../test/appProviders';
import { buildSiteSettings } from '../../test/factories';
import { mockApiResponse } from '../../test/msw/utils';
import PublicLayout from './PublicLayout';

async function renderLayout(signedIn = false) {
  if (signedIn) localStorage.setItem('token', 'token');
  mockApiResponse(
    'get',
    '/api/public/settings',
    buildSiteSettings({ siteName: 'Chez Lulu', siteIcon: '🍹' }),
  );
  const view = render(
    <AppProviders>
      <PublicLayout />
    </AppProviders>,
  );
  const header = within(screen.getByRole('banner'));
  await header.findByRole('link', { name: 'Chez Lulu' });
  if (signedIn) await header.findByRole('link', { name: 'Dashboard' });
  return view;
}

describe('PublicLayout', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the sign-in link out of the header, in a discreet footer with the site name', async () => {
    await renderLayout();

    const header = screen.getByRole('banner');
    const footer = screen.getByRole('contentinfo');
    expect(within(header).queryByRole('link', { name: 'Login' })).not.toBeInTheDocument();
    expect(within(footer).getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login');
    expect(within(footer).getByText('Chez Lulu')).toBeInTheDocument();
  });

  it('gives a signed-in admin a dashboard link instead of the sign-in link', async () => {
    await renderLayout(true);

    expect(
      within(screen.getByRole('banner')).getByRole('link', { name: 'Dashboard' }),
    ).toHaveAttribute('href', '/admin');
    expect(screen.queryByRole('link', { name: 'Login' })).not.toBeInTheDocument();
  });

  it('shrinks the dashboard link to an icon on a phone, so the site name stays whole', async () => {
    await renderLayout(true);

    const dashboard = within(screen.getByRole('banner')).getByRole('link', { name: 'Dashboard' });
    expect(within(dashboard).getByText('Dashboard')).toHaveClass('max-sm:sr-only');
    expect(dashboard.querySelector('svg')).toHaveClass('sm:hidden');
    expect(dashboard).toHaveClass('max-sm:min-w-11', 'max-sm:min-h-11');
    // A smaller name on a phone, next to the extra button
    expect(within(screen.getByRole('banner')).getByRole('link', { name: /Chez Lulu/ })).toHaveClass(
      'text-lg',
    );
  });

  // The browser journey (e2e/tests/public-layout.spec.ts) measures the result
  it('leaves the site name room beside the enlarged labels of a signed-in admin only', async () => {
    const { unmount } = await renderLayout(true);
    const banner = within(screen.getByRole('banner'));
    // The exact name: the icon stays out of it
    expect(banner.getByRole('link', { name: 'Chez Lulu' })).toHaveClass(
      'sm:text-[min(1.5rem,6vw)]',
    );
    expect(banner.getByRole('link', { name: 'Dashboard' })).toHaveClass('sm:max-w-[30vw]');
    unmount();
    localStorage.removeItem('token');

    await renderLayout();
    expect(screen.getByRole('link', { name: 'Chez Lulu' })).toHaveClass('sm:text-2xl');
  });

  it('lets the router open the sign-in in a top-level window', async () => {
    await renderLayout();

    expect(screen.getByRole('link', { name: 'Login' })).not.toHaveAttribute('target');
  });

  // nginx only lets the menu be embedded: the sign-in and the admin open in the whole tab
  it('opens the sign-in and the dashboard in the whole tab when the menu is embedded', async () => {
    simulateFrame();
    const { unmount } = await renderLayout();
    expect(screen.getByRole('link', { name: 'Login' })).toHaveAttribute('target', '_top');
    unmount();

    await renderLayout(true);
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('target', '_top');
  });

  it('links the site name in the header to the home page', async () => {
    await renderLayout();

    expect(
      within(screen.getByRole('banner')).getByRole('link', { name: /Chez Lulu/ }),
    ).toHaveAttribute('href', '/');
  });

  it('starts with a skip link to the main content, and puts the header links in a navigation landmark', async () => {
    const user = userEvent.setup();
    await renderLayout();

    await user.tab();

    const skipLink = screen.getByRole('link', { name: 'Skip to content' });
    expect(skipLink).toHaveFocus();
    expect(skipLink).toHaveAttribute('href', `#${screen.getByRole('main').id}`);
    // The link moves the focus to the main content, and is never printed.
    expect(screen.getByRole('main')).toHaveAttribute('tabindex', '-1');
    expect(skipLink).toHaveClass('print:hidden');
    const nav = within(screen.getByRole('banner')).getByRole('navigation', {
      name: 'Main navigation',
    });
    expect(within(nav).getByRole('link', { name: /Chez Lulu/ })).toBeInTheDocument();
  });

  it.each([false, true])(
    'returns focus to the language button before tabbing on (signed in: %s)',
    async (signedIn) => {
      const user = userEvent.setup();
      await renderLayout(signedIn);
      const header = within(screen.getByRole('banner'));
      await user.tab();
      await user.tab();
      expect(header.getByRole('link', { name: 'Chez Lulu' })).toHaveFocus();
      await user.tab();
      expect(header.getByRole('button', { name: 'Light theme' })).toHaveFocus();
      await user.tab();
      const language = header.getByRole('button', { name: /Change language/ });
      expect(language).toHaveFocus();
      await user.keyboard('{Enter}{ArrowUp}');
      expect(header.getByRole('menuitemradio', { name: 'Français' })).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(header.getByRole('button', { name: /Changer de langue/ })).toHaveFocus();
      await user.keyboard('{Enter}{Escape}');
      expect(language).toHaveFocus();
      await user.tab();
      expect(
        screen.getByRole('link', { name: signedIn ? 'Tableau de bord' : 'Connexion' }),
      ).toHaveFocus();
    },
  );

  it('moves keyboard focus to the content without replacing the router state', async () => {
    const user = userEvent.setup();
    const state = { key: 'recipe', idx: 3, usr: { fromMenu: true } };
    window.history.replaceState(state, '', '/menu/summer/cocktail/1');
    await renderLayout();
    const main = screen.getByRole('main');
    main.scrollIntoView = vi.fn();
    const entries = history.length;
    await user.tab();
    await user.keyboard('{Enter}');

    expect(main).toHaveFocus();
    expect(main.scrollIntoView).toHaveBeenCalledOnce();
    expect(window.location.hash).toBe('#main-content');
    expect(window.history.state).toEqual(state);
    expect(window.history.length).toBe(entries);
    window.history.replaceState(null, '', '/');
  });

  it('wraps a long site name on two lines on a phone instead of cutting it', async () => {
    await renderLayout();

    const siteLink = within(screen.getByRole('banner')).getByRole('link', { name: /Chez Lulu/ });
    expect(siteLink).toHaveClass('line-clamp-2', 'font-serif', 'font-semibold');
    expect(siteLink).not.toHaveClass('truncate');
    // The language selector shrinks to its flag to leave the room to the name
    expect(screen.getByText('en')).toHaveClass('hidden', 'sm:inline');
  });

  it('hides the site icon from screen readers', async () => {
    await renderLayout();

    expect(within(screen.getByRole('banner')).getByText('🍹')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
  });

  it('has no serious accessibility violation', async () => {
    const { container } = await renderLayout();

    expect(await axe(container)).toHaveNoViolations();
  });
});
