import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '../../test/test-utils';
import { axe } from '../../test/axe';
import i18n from '../../i18n';
import { toast } from '../ui/ToastStore';
import McpConnectionSettings, { MCP_GUIDE_URL } from './McpConnectionSettings';

const SERVER_URL = `${window.location.origin}/api/mcp`;
const COMMAND = `claude mcp add --transport http carta ${SERVER_URL} --header "Authorization: Bearer <token>"`;

beforeEach(() => {
  vi.spyOn(toast, 'success').mockReturnValue('toast-1');
  vi.spyOn(toast, 'error').mockReturnValue('toast-2');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('McpConnectionSettings', () => {
  it('shows the address computed from the page, the command and the guide link', async () => {
    const { container } = render(<McpConnectionSettings />);

    expect(screen.getByRole('heading', { name: 'MCP server: connection' })).toBeInTheDocument();
    expect(screen.getByLabelText('Server address')).toHaveValue(SERVER_URL);
    expect(screen.getByText(/so there is no port to expose/)).toBeInTheDocument();
    expect(screen.getByLabelText('Claude Code command')).toHaveValue(COMMAND);
    expect(screen.getByRole('link', { name: 'the MCP server guide' })).toHaveAttribute(
      'href',
      MCP_GUIDE_URL,
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('copies the address and the command', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<McpConnectionSettings />);

    await user.click(screen.getByRole('button', { name: 'Copy the address' }));
    expect(writeText).toHaveBeenLastCalledWith(SERVER_URL);
    expect(toast.success).toHaveBeenLastCalledWith('Address copied');

    await user.click(screen.getByRole('button', { name: 'Copy the command' }));
    expect(writeText).toHaveBeenLastCalledWith(COMMAND);
    expect(toast.success).toHaveBeenLastCalledWith('Command copied');
  });

  describe('in French', () => {
    beforeEach(async () => {
      await i18n.changeLanguage('fr');
    });

    it('translates the texts and keeps the command as it is', () => {
      render(<McpConnectionSettings />);

      expect(screen.getByRole('heading', { name: 'Serveur MCP : connexion' })).toBeInTheDocument();
      expect(screen.getByLabelText('Adresse du serveur')).toHaveValue(SERVER_URL);
      expect(screen.getByText(/aucun port à exposer/)).toBeInTheDocument();
      expect(screen.getByLabelText('Commande Claude Code')).toHaveValue(COMMAND);
      expect(screen.getByRole('button', { name: "Copier l'adresse" })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'le guide du serveur MCP' })).toBeInTheDocument();
    });
  });
});
