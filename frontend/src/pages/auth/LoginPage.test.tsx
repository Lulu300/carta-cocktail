import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '../../test/test-utils';
import { render as renderWithoutRouter } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { axe } from '../../test/axe';
import LoginPage, { PASSWORD_RESET_GUIDE_URL } from './LoginPage';
import i18n from '../../i18n';
import '../../i18n/admin';
import { ApiError } from '../../services/api';
import { SiteSettingsProvider } from '../../contexts/SiteSettingsContext';
import { buildSiteSettings } from '../../test/factories';
import { mockApiResponse } from '../../test/msw/utils';

const mockLogin = vi.fn();
const mockNavigate = vi.fn();

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
  }),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('../../components/ui/LanguageSelector', () => ({
  default: () => <div data-testid="language-selector" />,
}));

beforeEach(() => {
  vi.clearAllMocks();
});

/** Renders the login page as if ProtectedRoute redirected there from `from`. */
function renderRedirectedFrom(from: { pathname: string; search?: string; hash?: string }) {
  return renderWithoutRouter(
    <MemoryRouter initialEntries={[{ pathname: '/login', state: { from } }]}>
      <LoginPage />
    </MemoryRouter>,
  );
}

/** Renders the login page opened at `url` by a full page load, without router state. */
function renderAtUrl(url: string) {
  return renderWithoutRouter(
    <MemoryRouter initialEntries={[url]}>
      <LoginPage />
    </MemoryRouter>,
  );
}

async function submitValidCredentials() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email'), 'admin@test.local');
  await user.type(screen.getByLabelText('Password'), 'password123');
  await user.click(screen.getByRole('button', { name: 'Sign In' }));
}

describe('LoginPage', () => {
  it("shows the bar's name and icon as the title, the app's name below it", async () => {
    mockApiResponse('get', '/api/public/settings', buildSiteSettings({ siteName: 'Chez Lulu' }));
    render(
      <SiteSettingsProvider>
        <LoginPage />
      </SiteSettingsProvider>,
    );

    const title = await screen.findByRole('heading', { level: 1, name: 'Chez Lulu' });
    expect(title).toHaveClass('font-serif', 'text-display', 'text-fg');
    expect(title).toHaveTextContent('🍸');
    expect(screen.getByText('Carta Cocktail')).toHaveClass('eyebrow');
  });

  it("falls back on the app's name until the site settings arrive", () => {
    render(<LoginPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Carta Cocktail' })).toBeInTheDocument();
  });

  it('should render login form', () => {
    render(<LoginPage />);
    expect(screen.getByText('Login')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('placeholder', 'admin@carta.local');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  });

  it('links the password reset procedure of the operations guide, in a new tab', () => {
    render(<LoginPage />);

    const link = screen.getByRole('link', { name: 'Forgot your password?' });
    expect(link).toHaveAttribute('href', PASSWORD_RESET_GUIDE_URL);
    expect(PASSWORD_RESET_GUIDE_URL).toBe(
      'https://github.com/Lulu300/carta-cocktail/blob/main/docs/operations.md#mot-de-passe-admin-perdu',
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');
  });

  it('links back to the public menu', () => {
    render(<LoginPage />);

    expect(screen.getByRole('link', { name: 'Back to the menu' })).toHaveAttribute('href', '/');
  });

  it('offers both links in French', async () => {
    await i18n.changeLanguage('fr');
    render(<LoginPage />);

    expect(screen.getByRole('link', { name: 'Mot de passe oublié ?' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Retour à la carte' })).toBeInTheDocument();
  });

  it('should submit form and navigate on success', async () => {
    mockLogin.mockResolvedValueOnce(undefined);
    const user = userEvent.setup();

    render(<LoginPage />);

    await user.type(screen.getByLabelText('Email'), 'admin@test.local');
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('admin@test.local', 'password123');
      expect(mockNavigate).toHaveBeenCalledWith('/admin', { replace: true });
    });
  });

  it('should return to the requested admin page after login', async () => {
    mockLogin.mockResolvedValueOnce(undefined);
    renderRedirectedFrom({ pathname: '/admin/bottles', search: '?type=SPIRIT', hash: '' });

    await submitValidCredentials();

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/admin/bottles?type=SPIRIT', { replace: true });
    });
  });

  it.each([
    ['an external URL', 'https://evil.example/admin'],
    ['a public page', '/menu/x'],
    ['a look-alike admin path', '/administrator'],
  ])('should ignore %s as redirect target', async (_label, pathname) => {
    mockLogin.mockResolvedValueOnce(undefined);
    renderRedirectedFrom({ pathname });

    await submitValidCredentials();

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/admin', { replace: true });
    });
  });

  it.each([
    [
      'wrong credentials (401)',
      new ApiError(401, 'Invalid credentials'),
      'Invalid email or password',
    ],
    [
      'the attempt limit (429)',
      new ApiError(429, 'Too many failed login attempts'),
      'Too many failed login attempts',
    ],
    ['a server error (500)', new ApiError(500, 'Internal server error'), 'Internal server error'],
    ['a network error', new TypeError('Failed to fetch'), 'An error occurred'],
    ['an API error without message', new ApiError(502, ''), 'An error occurred'],
  ])('should explain %s', async (_label, error, expectedMessage) => {
    mockLogin.mockRejectedValueOnce(error);
    render(<LoginPage />);

    await submitValidCredentials();

    expect(await screen.findByText(expectedMessage)).toBeInTheDocument();
  });

  it('shows the French fallback error message when a network error occurs on /login', async () => {
    await i18n.changeLanguage('fr');
    mockLogin.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    render(<LoginPage />);

    await user.type(screen.getByLabelText('Email'), 'admin@test.local');
    await user.type(screen.getByLabelText('Mot de passe'), 'password123');
    await user.click(screen.getByRole('button', { name: 'Se connecter' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Une erreur est survenue');
  });

  it('says which account to use when opened after a backup restore', async () => {
    const { container } = renderAtUrl('/login?reason=backup-restored');

    expect(
      screen.getByText(
        'Backup restored. Sign in with the email and password that were in use when the backup was made.',
      ),
    ).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('says that every session ended when opened after "Sign out everywhere"', async () => {
    const { container } = renderAtUrl('/login?reason=logged-out-everywhere');

    expect(
      screen.getByText('Signed out of every device. Sign in again to continue.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        'Backup restored. Sign in with the email and password that were in use when the backup was made.',
      ),
    ).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('does not say that every session ended without that reason', () => {
    renderAtUrl('/login?reason=backup-restored');

    expect(
      screen.queryByText('Signed out of every device. Sign in again to continue.'),
    ).not.toBeInTheDocument();
  });

  it.each([
    ['without a reason', '/login'],
    ['with another reason', '/login?reason=expired'],
  ])('says nothing about a restore when opened %s', (_label, url) => {
    renderAtUrl(url);

    expect(
      screen.queryByText(
        'Backup restored. Sign in with the email and password that were in use when the backup was made.',
      ),
    ).not.toBeInTheDocument();
  });

  it('opens the admin home after signing in from the restore notice', async () => {
    mockLogin.mockResolvedValueOnce(undefined);
    renderAtUrl('/login?reason=backup-restored');

    await submitValidCredentials();

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/admin', { replace: true });
    });
  });

  it('should show loading state during submission', async () => {
    let resolveLogin: () => void;
    mockLogin.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveLogin = resolve;
        }),
    );
    const user = userEvent.setup();

    render(<LoginPage />);

    await user.type(screen.getByLabelText('Email'), 'admin@test.local');
    await user.type(screen.getByLabelText('Password'), 'pass');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));

    expect(screen.getByRole('button')).toHaveTextContent('Loading...');

    resolveLogin!();
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalled();
    });
  });
});

describe('LoginPage accessibility', () => {
  it('has no serious accessibility violation, error shown', async () => {
    mockLogin.mockRejectedValueOnce(new Error('Network down'));
    const { container } = render(<LoginPage />);
    await submitValidCredentials();
    await screen.findByRole('alert');

    expect(await axe(container)).toHaveNoViolations();
  });
});
