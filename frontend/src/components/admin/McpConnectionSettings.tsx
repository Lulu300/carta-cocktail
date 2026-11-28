import { useTranslation } from 'react-i18next';
import { buildClaudeCodeCommand, mcpServerUrl, TOKEN_PLACEHOLDER } from '../../utils/mcpConnection';
import CopyButton from '../ui/CopyButton';
import Field from '../ui/Field';
import Input from '../ui/Input';
import ClaudeCodeCommand from './ClaudeCodeCommand';

/** The guide for the other MCP clients (Claude Desktop…), kept with the operations guide. */
export const MCP_GUIDE_URL =
  'https://github.com/Lulu300/carta-cocktail/blob/main/docs/operations.md#serveur-mcp-agents-ia';

/** Where the MCP server answers and how to plug a client in. Same address as the site: nothing to expose. */
export default function McpConnectionSettings() {
  const { t } = useTranslation();
  const serverUrl = mcpServerUrl();

  return (
    <section className="bg-surface border border-line rounded-card p-6 mb-8">
      <h2 className="text-lg font-semibold text-fg mb-2">{t('settings.mcp.title')}</h2>
      <p className="text-sm text-fg-muted mb-4">{t('settings.mcp.description')}</p>

      <div className="space-y-4">
        <Field label={t('settings.mcp.addressLabel')}>
          <Input
            readOnly
            value={serverUrl}
            onFocus={(e) => e.target.select()}
            className="font-mono text-xs"
          />
        </Field>
        <CopyButton
          text={serverUrl}
          copiedMessage={t('settings.mcp.addressCopied')}
          failedMessage={t('settings.mcp.addressCopyFailed')}
        >
          {t('settings.mcp.copyAddress')}
        </CopyButton>

        <p className="text-sm text-fg-muted">{t('settings.mcp.noPortNeeded')}</p>

        <p className="text-sm text-fg-muted">{t('settings.mcp.commandIntro')}</p>
        <ClaudeCodeCommand command={buildClaudeCodeCommand(serverUrl, TOKEN_PLACEHOLDER)} />

        <p className="text-sm text-fg-muted">
          {t('settings.mcp.otherClients')}{' '}
          <a
            href={MCP_GUIDE_URL}
            target="_blank"
            rel="noreferrer"
            className="text-accent underline hover:text-accent-hover"
          >
            {t('settings.mcp.guideLink')}
          </a>
        </p>
      </div>
    </section>
  );
}
