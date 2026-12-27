import { useState, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ApiError,
  auth as authApi,
  settings as settingsApi,
  backup as backupApi,
} from '../../services/api';
import type { AdminSiteSettings, BackupRestoreResult } from '../../types';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { readSessionToken } from '../../services/sessionToken';
import { useAuth } from '../../contexts/AuthContext';
import { useSiteSettings } from '../../contexts/SiteSettingsContext';
import { useConfirm } from '../../contexts/ConfirmContext';
import { toast } from '../../components/ui/ToastStore';
import Button from '../../components/ui/Button';
import Field from '../../components/ui/Field';
import Icon from '../../components/ui/Icon';
import Input from '../../components/ui/Input';
import { cx } from '../../components/ui/classNames';
import { exceedsUploadLimit, MAX_BACKUP_UPLOAD_BYTES } from '../../utils/uploadLimits';
import {
  openSignInAfterLogoutEverywhere,
  openSignInAfterRestore,
} from '../../utils/signInAfterRestore';
import Alert from '../../components/ui/Alert';
import LoadError from '../../components/admin/LoadError';
import { useInitialSettings } from '../../queries/settings';
import EmbedMenuSettings from '../../components/admin/EmbedMenuSettings';
import PageContainer from '../../components/admin/PageContainer';
import ApiTokenSettings from '../../components/admin/ApiTokenSettings';
import McpConnectionSettings from '../../components/admin/McpConnectionSettings';
import CodeModeSettings from '../../components/admin/CodeModeSettings';
import PageTitle from '../../components/admin/PageTitle';

const ICON_OPTIONS = [
  '',
  '🍸',
  '🍹',
  '🥃',
  '🍷',
  '🥂',
  '🍺',
  '🧉',
  '🫗',
  '🍾',
  '🥤',
  '🧊',
  '🔥',
  '🌿',
  '🍋',
  '🫒',
  '🍒',
];

/**
 * Status of the proxy's answer when the backend takes longer than its read timeout
 * (frontend/nginx.conf.template: 60 s for the export, 300 s for the restore). The
 * backend never sends it, and keeps working after the proxy has given up.
 */
const GATEWAY_TIMEOUT = 504;

function isGatewayTimeout(err: unknown): boolean {
  return err instanceof ApiError && err.status === GATEWAY_TIMEOUT;
}

/** What orNoAnswer resolves to when the connection was lost. */
const NO_ANSWER = Symbol('no answer');

/**
 * Runs a backup API call, and resolves to NO_ANSWER when the connection is lost: fetch rejects
 * with a TypeError when no HTTP answer arrives, and so does reading a body cut mid-download.
 * send() passes both on unchanged. Only the call is checked: a TypeError while handling what
 * it returned is a bug, not a lost connection.
 */
async function orNoAnswer<T>(call: () => Promise<T>): Promise<T | typeof NO_ANSWER> {
  try {
    return await call();
  } catch (err: unknown) {
    if (err instanceof TypeError) return NO_ANSWER;
    throw err;
  }
}

/** A restore result the admin must read before the sign-in page opens. */
function needsAdminAttention(result: BackupRestoreResult): boolean {
  return result.restartRecommended || result.skippedFiles > 0;
}

function RestoreReport({
  result,
  onSignIn,
}: {
  result: BackupRestoreResult;
  onSignIn: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="mt-4 space-y-3">
      {result.restartRecommended && (
        <Alert tone="warning" size="md" role="alert" title={t('settings.backup.restartTitle')}>
          <p>{t('settings.backup.restartRequired')}</p>
          <p>{t('settings.backup.restartHow')}</p>
          <p>{t('settings.backup.restartMayFail')}</p>
        </Alert>
      )}
      {result.skippedFiles > 0 && (
        <p className="text-sm text-fg-muted">
          {t('settings.backup.skippedFiles', { count: result.skippedFiles })}
        </p>
      )}
      <Button variant="secondary" size="sm" onClick={onSignIn}>
        {result.restartRecommended
          ? t('settings.backup.signInAfterRestart')
          : t('auth.signInAgain')}
      </Button>
    </div>
  );
}

function SiteSettingsForm({ initial }: { initial: AdminSiteSettings }) {
  const { t } = useTranslation();
  const { refresh: refreshSiteSettings } = useSiteSettings();
  const [siteName, setSiteName] = useState(initial.siteName);
  const [siteIcon, setSiteIcon] = useState(initial.siteIcon);
  const [savedSite, setSavedSite] = useState(initial);
  const [saving, setSaving] = useState(false);
  useUnsavedChanges(siteName !== savedSite.siteName, siteName);
  useUnsavedChanges(siteIcon !== savedSite.siteIcon, siteIcon);
  const [siteMessage, setSiteMessage] = useState('');
  const [siteError, setSiteError] = useState('');
  const siteIconHintId = useId();

  const handleSiteSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setSiteMessage('');
    setSiteError('');
    try {
      const saved = await settingsApi.update({ siteName, siteIcon });
      setSavedSite(saved);
      setSiteName((current) => (current === siteName ? saved.siteName : current));
      setSiteIcon((current) => (current === siteIcon ? saved.siteIcon : current));
      setSiteMessage(t('settings.siteUpdated'));
      await refreshSiteSettings();
    } catch (err: unknown) {
      setSiteError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSiteSave} className="bg-surface border border-line rounded-card p-6 mb-8">
      <h2 className="text-lg font-semibold text-fg mb-4">{t('settings.siteConfig')}</h2>

      <div className="space-y-4">
        <Field label={t('settings.siteName')} required>
          <Input type="text" value={siteName} onChange={(e) => setSiteName(e.target.value)} />
        </Field>

        <fieldset aria-describedby={siteIconHintId}>
          <legend className="block text-sm text-fg-muted mb-2">{t('settings.siteIcon')}</legend>
          <div className="flex flex-wrap gap-2">
            {ICON_OPTIONS.map((icon) => (
              <button
                key={icon || '__none__'}
                type="button"
                onClick={() => setSiteIcon(icon)}
                aria-pressed={siteIcon === icon}
                aria-label={icon || t('settings.noIcon')}
                className={cx(
                  'w-10 h-10 rounded-control border-2 flex items-center justify-center text-xl transition-colors',
                  siteIcon === icon
                    ? 'border-accent bg-surface-2'
                    : 'border-line-strong hover:border-fg-muted bg-surface',
                )}
              >
                {icon || (
                  <span aria-hidden="true" className="text-xs text-fg-muted">
                    -
                  </span>
                )}
              </button>
            ))}
          </div>
          <p id={siteIconHintId} className="text-xs text-fg-muted mt-2">
            {t('settings.siteIconHint')}
          </p>
        </fieldset>
      </div>

      {siteMessage && <p className="mt-4 text-sm text-success">{siteMessage}</p>}
      {siteError && <p className="mt-4 text-sm text-danger">{siteError}</p>}

      <Button type="submit" disabled={saving} className="mt-6">
        {t('common.save')}
      </Button>
    </form>
  );
}

function profileValidationError(
  sessionToken: string | null,
  password: string,
  confirmation: string,
) {
  // HTTP reads storage at dispatch. Never send these credentials with a different session.
  if (!sessionToken || readSessionToken() !== sessionToken) return 'settings.sessionChanged';
  if (password && password !== confirmation) return 'settings.passwordMismatch';
}

export default function SettingsPage() {
  const { t } = useTranslation();
  const { user, updateSession, logout, token: sessionToken } = useAuth();
  const confirm = useConfirm();

  const siteQuery = useInitialSettings();
  // A previous visit's cache can predate a save. Once open, keep the editors mounted
  // even if a subsequent refresh fails, so a draft cannot be lost.
  const [site, setSite] = useState<AdminSiteSettings>();
  if (!site && siteQuery.isFetchedAfterMount && siteQuery.isSuccess) setSite(siteQuery.data);

  // Profile settings
  // What the admin typed; null while the field shows the email of the session.
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const sessionEmail = user?.email ?? '';
  const email = typedEmail ?? sessionEmail;
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [profileMessage, setProfileMessage] = useState('');
  const [profileError, setProfileError] = useState('');
  const [loggingOutEverywhere, setLoggingOutEverywhere] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  // The server asks for the current password before changing the login email or the password
  const isEmailChanged = email !== sessionEmail;
  const guard = useUnsavedChanges(
    [isEmailChanged, currentPassword, newPassword, confirmPassword].some(Boolean),
  );
  const isCurrentPasswordRequired = isEmailChanged || newPassword !== '';

  // Backup settings
  const [backupFile, setBackupFile] = useState<File | null>(null);
  const [backupFileTooLarge, setBackupFileTooLarge] = useState(false);
  const [backupExporting, setBackupExporting] = useState(false);
  const [backupImporting, setBackupImporting] = useState(false);
  const [backupMessage, setBackupMessage] = useState('');
  const [backupError, setBackupError] = useState('');
  const [restoreResult, setRestoreResult] = useState<BackupRestoreResult | null>(null);
  // The server refuses an export during a restore and a restore during an export (409). Each
  // action is blocked while the other runs, so a restore does not upload a whole archive only
  // to be refused. The export runs until its archive has been read in full (exportBackup).
  const backupBusy = backupExporting || backupImporting;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;
    setProfileMessage('');
    setProfileError('');

    const validationError = profileValidationError(sessionToken, newPassword, confirmPassword);
    if (validationError) {
      setProfileError(t(validationError));
      return;
    }

    try {
      setSavingProfile(true);
      const data: { email?: string; currentPassword?: string; newPassword?: string } = {};
      if (isEmailChanged) data.email = email;
      if (newPassword) data.newPassword = newPassword;
      if (isCurrentPasswordRequired) data.currentPassword = currentPassword;

      const { token, ...updatedUser } = await settingsApi.updateProfile(data);
      // A late password change must not sign a logged-out admin back in.
      if (readSessionToken() !== sessionToken) return;
      updateSession(updatedUser, token);
      setProfileMessage(t('settings.profileUpdated'));
      setTypedEmail((current) => (current === typedEmail ? null : current));
      setCurrentPassword((current) => (current === currentPassword ? '' : current));
      setNewPassword((current) => (current === newPassword ? '' : current));
      setConfirmPassword((current) => (current === confirmPassword ? '' : current));
    } catch (err: unknown) {
      setProfileError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLogoutEverywhere = async () => {
    const confirmed = await confirm({
      title: t('settings.logoutEverywhere'),
      message: t('settings.confirmLogoutEverywhere'),
      // Set apart, so that the loss of the API tokens does not come as a surprise
      details: <Alert tone="warning">{t('settings.logoutEverywhereApiTokens')}</Alert>,
      confirmLabel: t('settings.logoutEverywhere'),
      tone: 'danger',
    });
    if (!confirmed) return;

    setProfileMessage('');
    setProfileError('');
    setLoggingOutEverywhere(true);
    try {
      await authApi.logoutAll();
    } catch (err: unknown) {
      setProfileError(err instanceof Error ? err.message : t('common.error'));
      setLoggingOutEverywhere(false);
      return;
    }
    // The token of this session is revoked too: clear it, then reload on the sign-in page.
    guard?.endSession();
    logout();
    openSignInAfterLogoutEverywhere();
  };

  /**
   * Shows why a backup action failed. After a 504, "try again in a moment" would be wrong:
   * an export would hit the same timeout, and a restore may still be running on the server.
   */
  const showBackupError = (err: unknown, timeoutMessage: string) => {
    if (isGatewayTimeout(err)) setBackupError(timeoutMessage);
    else setBackupError(err instanceof Error ? err.message : t('common.error'));
  };

  /** Why a restore ended without its result, followed by the advice shared by both causes. */
  const restoreMayStillRun = (
    cause: 'settings.backup.restoreTimeout' | 'settings.backup.restoreNoAnswer',
  ) => `${t(cause)} ${t('settings.backup.restoreMayStillRun')}`;

  /**
   * Keeps the chosen archive only when the backend can accept it. Refused here rather than when
   * the restore starts: the admin learns it before the confirmation, and the message stays apart
   * from the outcome of the last backup action, such as a restore that may still be running.
   */
  const handleBackupFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    const tooLarge = file !== null && exceedsUploadLimit(file, MAX_BACKUP_UPLOAD_BYTES);
    setBackupFileTooLarge(tooLarge);
    setBackupFile(tooLarge ? null : file);
  };

  const handleBackupExport = async () => {
    setBackupMessage('');
    setBackupError('');
    setBackupExporting(true);
    try {
      const result = await orNoAnswer(() => backupApi.exportBackup());
      if (result === NO_ANSWER) {
        // The browser's own text ("Failed to fetch", "network error") does not say that
        // nothing changed on the server and that trying again is safe.
        setBackupError(t('settings.backup.exportNoAnswer'));
        return;
      }
      setBackupMessage(t('settings.backup.exportSuccess'));
      // The report of an earlier restore no longer matches the latest message.
      // A failed export keeps it: the restart warning is often why it failed.
      setRestoreResult(null);
    } catch (err: unknown) {
      showBackupError(err, t('settings.backup.exportTimeout'));
    } finally {
      setBackupExporting(false);
    }
  };

  const signInAfterRestore = () => {
    guard?.endSession();
    openSignInAfterRestore();
  };

  const handleBackupImport = async () => {
    if (!backupFile) return;
    const confirmed = await confirm({
      title: t('settings.backup.import'),
      message: t('settings.backup.confirmRestore'),
      confirmLabel: t('settings.backup.import'),
      tone: 'danger',
    });
    if (!confirmed) return;

    setBackupMessage('');
    setBackupError('');
    setRestoreResult(null);
    setBackupImporting(true);
    try {
      const result = await orNoAnswer(() => backupApi.importBackup(backupFile));
      if (result === NO_ANSWER) {
        // On a long restore, the browser may give up before nginx answers 504 (Firefox also
        // waits 300 s), or a proxy in front may cut the connection instead of answering.
        // The restore may then be running as after a 504: the browser's own text
        // ("Failed to fetch") would not stop the admin from starting a second one.
        setBackupError(restoreMayStillRun('settings.backup.restoreNoAnswer'));
        return;
      }
      setBackupFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      // Every restore signs the admin out (the session is revoked, at once or when the backend
      // next starts), so both outcomes end on the sign-in page.
      if (needsAdminAttention(result)) {
        // Not opened by itself: it would hide the report before the admin reads it.
        setBackupMessage(t('settings.backup.importDone'));
        // Not a plain success while the backend still has to update the database
        if (result.restartRecommended) toast.info(t('settings.backup.importDone'));
        else toast.success(t('settings.backup.importDone'));
        setRestoreResult(result);
      } else {
        // Nothing to read here: the sign-in page says that the backup was restored.
        signInAfterRestore();
      }
    } catch (err: unknown) {
      showBackupError(err, restoreMayStillRun('settings.backup.restoreTimeout'));
    } finally {
      setBackupImporting(false);
    }
  };

  return (
    <PageContainer width="form">
      <PageTitle className="mb-8">{t('settings.title')}</PageTitle>

      {site ? (
        <>
          <SiteSettingsForm initial={site} />
          <EmbedMenuSettings initialOrigins={site.embedOrigins} />
        </>
      ) : siteQuery.isError && !siteQuery.isFetching ? (
        <div role="alert">
          <LoadError onRetry={() => void siteQuery.refetch()} />
        </div>
      ) : (
        <div role="status" className="text-fg-muted">
          {t('common.loading')}
        </div>
      )}

      {/* Profile Settings */}
      <form
        onChangeCapture={() => guard?.edit()}
        onSubmit={handleProfileSave}
        className="bg-surface border border-line rounded-card p-6 mb-8"
      >
        <h2 className="text-lg font-semibold text-fg mb-4">{t('settings.profileConfig')}</h2>

        <div className="space-y-4">
          <Field label={t('settings.email')} required>
            <Input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setTypedEmail(e.target.value)}
            />
          </Field>

          <hr className="border-line" />

          <Field label={t('settings.currentPassword')}>
            <Input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required={isCurrentPasswordRequired}
              placeholder={t('settings.currentPasswordPlaceholder')}
            />
          </Field>

          <Field label={t('settings.newPassword')}>
            <Input
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={t('settings.newPasswordPlaceholder')}
            />
          </Field>

          <Field label={t('settings.confirmPassword')}>
            <Input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder={t('settings.confirmPasswordPlaceholder')}
            />
          </Field>
        </div>

        {profileMessage && <p className="mt-4 text-sm text-success">{profileMessage}</p>}
        {profileError && <p className="mt-4 text-sm text-danger">{profileError}</p>}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={savingProfile}>
            {t('common.save')}
          </Button>
          <Button
            variant="secondary"
            onClick={handleLogoutEverywhere}
            disabled={loggingOutEverywhere}
          >
            {t('settings.logoutEverywhere')}
          </Button>
        </div>
      </form>

      <ApiTokenSettings />

      <McpConnectionSettings />

      {site && <CodeModeSettings initialEnabled={site.codeModeEnabled} />}

      {/* Backup & Restore */}
      <div className="bg-surface border border-line rounded-card p-6">
        <h2 className="text-lg font-semibold text-fg mb-2">{t('settings.backup.title')}</h2>
        <p className="text-sm text-fg-muted mb-2">{t('settings.backup.description')}</p>
        <p className="text-sm text-fg-muted mb-6">{t('settings.backup.limits')}</p>

        <div className="space-y-4">
          {/* Export */}
          <div>
            <Button onClick={handleBackupExport} disabled={backupBusy}>
              <Icon name="download" />
              {backupExporting ? t('settings.backup.exporting') : t('settings.backup.export')}
            </Button>
          </div>

          <hr className="border-line" />

          {/* Import */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                onClick={() => fileInputRef.current?.click()}
                disabled={backupImporting}
                className="border border-line-strong"
              >
                <svg
                  aria-hidden="true"
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                  />
                </svg>
                {t('settings.backup.selectFile')}
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip"
                onChange={handleBackupFileChange}
                className="hidden"
              />
              {backupFile && (
                <span className="text-sm text-fg-muted">
                  {t('settings.backup.fileSelected', { name: backupFile.name })}
                </span>
              )}
            </div>

            <p className="text-sm text-fg-muted">{t('settings.backup.fileHint')}</p>

            {backupFileTooLarge && (
              <p role="alert" className="text-sm text-danger">
                {t('settings.backup.zipTooLarge')}
              </p>
            )}

            {backupFile && (
              <Button variant="danger" onClick={handleBackupImport} disabled={backupBusy}>
                {backupImporting ? t('settings.backup.importing') : t('settings.backup.import')}
              </Button>
            )}
          </div>
        </div>

        {backupMessage && <p className="mt-4 text-sm text-success">{backupMessage}</p>}
        {restoreResult && <RestoreReport result={restoreResult} onSignIn={signInAfterRestore} />}
        {backupError && (
          <p role="alert" className="mt-4 text-sm text-danger">
            {backupError}
          </p>
        )}
      </div>
    </PageContainer>
  );
}
