import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '../../test/test-utils';
import { axe } from '../../test/axe';
import { simulateFrame } from '../../test/frame';
import PublicLayout from './PublicLayout';

const mockUseAuth = vi.fn();

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../../contexts/SiteSettingsContext', () => ({
  useSiteSettings: () => ({ siteSettings: { siteName: 'Chez Lulu', siteIcon: '🍹' } }),
}));

vi.mock('../ui/LanguageSelector', () => ({
  default: ({ compact }: { compact?: boolean }) => (
    <button type="button" data-compact={compact}>
      language
    </button>
  ),
}));

describe('PublicLayout', () => {
  beforeEach(() => {
    mockUseAuth.mockReturnValue({ user: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the sign-in link out of the header, in a discreet footer with the site name', () => {
    render(<PublicLayout />);

    const header = screen.getByRole('banner');
    const footer = screen.getByRole('contentinfo');
    expect(within(header).queryByRole('link', { name: 'Login' })).not.toBeInTheDocument();
    expect(within(footer).getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login');
    expect(within(footer).getByText('Chez Lulu')).toBeInTheDocument();
  });

  it('gives a signed-in admin a dashboard link instead of the sign-in link', () => {
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@carta.local' } });

    render(<PublicLayout />);

    expect(
      within(screen.getByRole('banner')).getByRole('link', { name: 'Dashboard' }),
    ).toHaveAttribute('href', '/admin');
    expect(screen.queryByRole('link', { name: 'Login' })).not.toBeInTheDocument();
  });

  it('shrinks the dashboard link to an icon on a phone, so the site name stays whole', () => {
    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@carta.local' } });

    render(<PublicLayout />);

    const dashboard = within(screen.getByRole('banner')).getByRole('link', { name: 'Dashboard' });
    expect(within(dashboard).getByText('Dashboard')).toHaveClass('max-sm:sr-only');
    expect(dashboard.querySelector('svg')).toHaveClass('sm:hidden');
    expect(dashboard).toHaveClass('max-sm:min-w-11', 'max-sm:min-h-11');
    // A smaller name on a phone, next to the extra button
    expect(within(screen.getByRole('banner')).getByRole('link', { name: /Chez Lulu/ })).toHaveClass(
      'text-lg',
      'sm:text-2xl',
    );
  });

  it('lets the router open the sign-in in a top-level window', () => {
    render(<PublicLayout />);

    expect(screen.getByRole('link', { name: 'Login' })).not.toHaveAttribute('target');
  });

  // nginx only lets the menu be embedded: the sign-in and the admin open in the whole tab
  it('opens the sign-in and the dashboard in the whole tab when the menu is embedded', () => {
    simulateFrame();
    const { unmount } = render(<PublicLayout />);
    expect(screen.getByRole('link', { name: 'Login' })).toHaveAttribute('target', '_top');
    unmount();

    mockUseAuth.mockReturnValue({ user: { id: 1, email: 'admin@carta.local' } });
    render(<PublicLayout />);
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('target', '_top');
  });

  it('links the site name in the header to the home page', () => {
    render(<PublicLayout />);

    expect(
      within(screen.getByRole('banner')).getByRole('link', { name: /Chez Lulu/ }),
    ).toHaveAttribute('href', '/');
  });

  it('starts with a skip link to the main content, and puts the header links in a navigation landmark', async () => {
    const user = userEvent.setup();
    render(<PublicLayout />);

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

  it('moves keyboard focus to the content without replacing the router state', async () => {
    const user = userEvent.setup();
    const state = { key: 'recipe', idx: 3, usr: { fromMenu: true } };
    window.history.replaceState(state, '', '/menu/summer/cocktail/1');
    render(<PublicLayout />);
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

  it('wraps a long site name on two lines on a phone instead of cutting it', () => {
    render(<PublicLayout />);

    const siteLink = within(screen.getByRole('banner')).getByRole('link', { name: /Chez Lulu/ });
    expect(siteLink).toHaveClass('line-clamp-2', 'font-serif', 'font-semibold');
    expect(siteLink).not.toHaveClass('truncate');
    // The language selector shrinks to its flag to leave the room to the name
    expect(screen.getByRole('button', { name: 'language' })).toHaveAttribute(
      'data-compact',
      'true',
    );
  });

  it('hides the site icon from screen readers', () => {
    render(<PublicLayout />);

    expect(within(screen.getByRole('banner')).getByText('🍹')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
  });

  it('has no serious accessibility violation', async () => {
    const { container } = render(<PublicLayout />);

    expect(await axe(container)).toHaveNoViolations();
  });
});
