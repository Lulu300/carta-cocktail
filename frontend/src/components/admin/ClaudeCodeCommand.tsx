import { useTranslation } from 'react-i18next';
import CopyButton from '../ui/CopyButton';
import Field from '../ui/Field';
import Textarea from '../ui/Textarea';

interface ClaudeCodeCommandProps {
  command: string;
}

/** The Claude Code command in a read-only field with a copy button. The command is not translated. */
export default function ClaudeCodeCommand({ command }: ClaudeCodeCommandProps) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <Field label={t('settings.mcp.commandLabel')}>
        <Textarea
          readOnly
          rows={3}
          value={command}
          onFocus={(e) => e.target.select()}
          className="font-mono text-xs"
        />
      </Field>
      <CopyButton
        text={command}
        copiedMessage={t('settings.mcp.commandCopied')}
        failedMessage={t('settings.mcp.commandCopyFailed')}
      >
        {t('settings.mcp.copyCommand')}
      </CopyButton>
    </div>
  );
}
