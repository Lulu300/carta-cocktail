import { useTranslation } from 'react-i18next';
import type { ImportMatchStatus } from '../../types';
import Badge from '../ui/Badge';
import { cx } from '../ui/classNames';

export type MatchTone = 'success' | 'warning' | 'danger' | 'info';

type MatchTarget =
  { tone: MatchTone; status?: never } | { status: ImportMatchStatus; tone?: never };

const STATUS_TONES: Record<ImportMatchStatus, MatchTone> = {
  matched: 'success',
  missing: 'warning',
  ambiguous: 'danger',
};

const DOT_CLASSES: Record<MatchTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
};

function resolveTone(target: MatchTarget): MatchTone {
  return target.tone ?? STATUS_TONES[target.status];
}

/** Coloured dot in front of an imported entity: matched, to create, choice required or settled. */
export function MatchDot(target: MatchTarget) {
  return (
    <span
      aria-hidden="true"
      className={cx('w-2.5 h-2.5 rounded-full flex-shrink-0', DOT_CLASSES[resolveTone(target)])}
    />
  );
}

/** Status pill after the entity's name, sharing its tone with `MatchDot`. */
export function MatchBadge({ label, ...target }: MatchTarget & { label: string }) {
  return <Badge tone={resolveTone(target)}>{label}</Badge>;
}

/**
 * Names the existing rows an ambiguous entity could mean: they differ only by case, and the
 * backend refuses to create another one. Drops the red alert tone once the row is settled.
 */
export function AmbiguousMatches({
  matches,
  resolved = false,
}: {
  matches: { name: string }[];
  resolved?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <p className={cx('text-xs wrap-anywhere', resolved ? 'text-fg-muted' : 'text-danger')}>
      {t('importMatches.pickOne', { names: matches.map((match) => match.name).join(', ') })}
    </p>
  );
}
